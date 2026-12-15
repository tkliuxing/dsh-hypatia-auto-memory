/**
 * Background consolidation: turns logged conversation spans into durable
 * knowledge — a span summary plus structured work-unit memories — using a
 * DEDICATED model route (never the main session's loop). Runs as a queue
 * executor, so it inherits durability, per-session ordering, and retry.
 *
 * Its own LLM calls go through ctx.llm.stream directly and never touch the
 * session log, so consolidation cannot trigger itself.
 *
 * dsh-llm is imported lazily inside the executor so this module's pure
 * helpers (transcript building, output parsing, trigger thresholds) stay
 * importable without the DSH package graph.
 *
 * @module dsh-hypatia-auto-memory/consolidator
 */

import { absolutizeDates, blocksToText, eventDate, redactSecrets } from './content-policy.js'
import { countModeLoggableMessages, isCompactionReplacement, isLoggableMessage, withdrawnSeqs } from './collector.js'
import { eventsInRanges, loggableRanges } from './memory-mode.js'
import { messageName, summaryName } from './writer.js'
import { EMPTY_PROGRESS, advanceProgress } from './progress.js'
import { TaskDeferredError } from './queue.js'
import { NULL_MODEL_LOG } from './model-log.js'
import { THINKING_OFF_EFFORT, createReasoningResolver } from './reasoning.js'

export const PLUGIN_NAME = 'dsh-hypatia-auto-memory'

/**
 * Output budget for one adjudication, before any thinking allowance.
 *
 * It is not 200 — the value it carried for as long as the call existed — because
 * a thinking-enabled route spends the SAME cap on its reasoning and its answer.
 * `deepseek-*` resolves an omitted `reasoningEffort` to `high` (the
 * `llm-deepseek` profile default) and puts roughly half its output tokens into
 * reasoning, so a 200-token adjudication ended with `max-tokens` before the
 * verdict was ever emitted: every other work unit was silently stored with no
 * relationship at all. The purpose policy usually removes the need for the
 * headroom by asking for `off`, but a route that cannot honour `off`, a provider
 * that ignores the control, or a user who configured a real effort still has to
 * fit thinking plus a verdict — `budgetForEffort` adds the allowance for all
 * three.
 */
export const ADJUDICATION_MAX_TOKENS = 1024

/**
 * Answer-side headroom added when a route may think.
 *
 * An extraction call asks for a summary plus a bounded number of work units —
 * measured on a live shelf, ~93 tokens for a summary and ~600–1200 for three
 * units — so the default `maxOutputTokens: 2000` has little slack once reasoning
 * shares the cap. A `deepseek-flash` route resolving to `high` spent roughly
 * 800–1400 tokens thinking before writing anything, then hit `max-tokens` with
 * the JSON half emitted (9.3 s, against 25 s for a completed run of the same
 * kind on that route). Asking for `off` is the fix; this allowance is what keeps
 * a route that cannot honour it — or a provider that ignores the control, or a
 * user who configured a higher level on purpose — from truncating the answer
 * instead of the reasoning.
 */
export const THINKING_OUTPUT_ALLOWANCE = 4000

/**
 * Output cap for one extraction call.
 *
 * @param {number} configuredTokens - the configured `maxOutputTokens`.
 * @param {boolean} thinkingOff - whether the call asked the route for no reasoning.
 * @returns {number} the cap to send.
 */
export function outputBudget(configuredTokens, thinkingOff) {
  return thinkingOff ? configuredTokens : configuredTokens + THINKING_OUTPUT_ALLOWANCE
}

/**
 * Output cap for one call, from the effort it will actually send.
 *
 * Only `off` frees the whole cap for the answer. Every other outcome shares it
 * with reasoning — a `low`/`high`/`max` the user configured, and equally an
 * omitted effort, which the adapter may resolve to a thinking level of its own
 * (`llm-deepseek` resolves it to `high`).
 *
 * @param {number} baseTokens - cap for the answer alone.
 * @param {string | undefined} effort - the value the call will send, if any.
 * @returns {number} the cap to send.
 */
export function budgetForEffort(baseTokens, effort) {
  return outputBudget(baseTokens, effort === THINKING_OFF_EFFORT)
}

/** The one queue kind explicit requests and the automatic triggers both use. */
const CONSOLIDATE_KIND = 'consolidate'

/**
 * Why an explicit "summarise this session now" request queued nothing.
 *
 * The three faces (slash command, Memory tab button, agent tool) all report
 * from this vocabulary rather than inventing their own wording, because they
 * all call the same host action and must tell the user the same truth.
 */
export const SUMMARIZE_REASON = Object.freeze({
  /** The plugin or its consolidation half is switched off in the config. */
  Disabled: 'disabled',
  /** Everything logged is already consolidated: there is no span to cut. */
  Empty: 'empty',
  /** A queued or running task already covers the whole requested span. */
  Busy: 'busy',
  /** No session with that id is live or reachable through persistence. */
  Unknown: 'unknown-session',
  /** No consolidation half is mounted, so nothing can run (no model route). */
  Unavailable: 'unavailable',
  /** Memory is switched off for this session (/memory off). */
  MemoryOff: 'memory-off',
})

/** Distinguishes permanent failures (no retry value) from transient ones. */
export class PermanentConsolidationError extends Error {
  constructor(message) {
    super(message)
    this.name = 'PermanentConsolidationError'
    this.permanent = true
  }
}

/**
 * Choose the route for ONE model attempt. `routes` is a priority order, not a
 * rotation: the head is the preferred route, and the tail is what a failure
 * degrades to.
 *
 * The attempt index is what carries the degradation. A task's first attempt is
 * `attempts === 0` and therefore always takes the head; a queue retry
 * re-enters with `attempts` incremented and steps one route further down.
 * Nothing else is needed to make degradation work — no cursor, no success
 * feedback — because a task that succeeded is never retried, so the next task
 * starts at the head again by construction.
 *
 * Past the end of the list the LAST route is reused rather than wrapping to the
 * head: a wrapped choice would send the retry back to the route that just
 * failed, and reusing the deepest fallback is the only reading of the list that
 * stays a priority order. The consequence is a real coupling — the usable chain
 * is `min(queue.maxAttempts, routes.length)` long, since a task cannot outlive
 * its attempts — and the README states it.
 *
 * Empty (or absent) lists answer `undefined`, which is the no-route path every
 * caller already handles.
 *
 * @param {readonly {provider: string, model: string}[] | undefined} routes
 *   Priority-ordered routes, highest priority first.
 * @param {number} [attempt] - Zero-based attempt index within one task; the
 *   value of `task.attempts` on the queue record. Unusable values (absent, NaN,
 *   negative) read as the first attempt.
 * @returns {{provider: string, model: string} | undefined}
 */
export function selectConsolidationRoute(routes, attempt = 0) {
  if (!Array.isArray(routes) || routes.length === 0) return undefined
  const index = Number.isFinite(attempt) ? Math.trunc(attempt) : 0
  return routes[Math.min(Math.max(0, index), routes.length - 1)]
}

/**
 * What a `turn/end` reason means for the consolidation trigger.
 *
 * `TurnEndReason` is merge-extensible — plugins can declare their own variants —
 * so unknown kinds must fall through to the conservative reading rather than
 * being treated as a boundary.
 *
 * @param {any} reason - the `reason` field of a `turn/end` event, if present.
 * @returns {'boundary'|'normal'|'skip'} `boundary` = a task ended, consolidate
 * eagerly; `normal` = ordinary turn, apply both thresholds; `skip` = the turn
 * ended in a state whose span is not worth cutting a memory at.
 */
export function classifyTurnEnd(reason) {
  switch (reason?.kind) {
    case 'aborted':
      // Only a human interrupt marks a task boundary. A parent-, hook- or
      // dispose-driven cancellation says nothing about the conversation.
      return reason.reason?.kind === 'user' ? 'boundary' : 'skip'
    case 'blocked':
    case 'error':
    case 'max-tokens':
    case 'interrupted':
      return 'skip'
    case 'completed':
    default:
      return 'normal'
  }
}

/**
 * Where the next consolidation span begins: the watermark, but never inside a
 * fork's inherited prefix.
 *
 * A forked session's log opens with its parent's events (`inheritedEventCount`
 * of them). The logger has always skipped that prefix; consolidation did not,
 * because a fresh fork's watermark starts at 0. The result was the parent's
 * conversation summarised a second time under the child's id, and — since
 * message ordinals are counted from the end of the prefix — the summary's edges
 * pointed at the child's own `msg-*-N` entries, marking messages summarised
 * whose content the summary never saw.
 *
 * @param {{lastConsolidatedSeq?: number} | undefined} progressRow
 * @param {{inheritedEventCount?: number} | undefined} session
 * @returns {number}
 */
export function consolidationStart(progressRow, session) {
  return Math.max(progressRow?.lastConsolidatedSeq ?? 0, session?.inheritedEventCount ?? 0)
}

/** System directive: span summary + work-unit extraction as strict JSON. */
function consolidationInstruction(maxWorkUnits) {
  return [
    'You are the memory consolidation engine of an AI coding assistant.',
    'Read the conversation transcript below and output EXACTLY one JSON object — no prose,',
    'no markdown fences — with this shape:',
    '',
    '{',
    '  "summary": "<markdown: 3-8 terse bullets covering the request, what was done, key',
    '              decisions with rationale, and pending items>",',
    '  "workUnits": [',
    '    {',
    '      "title": "<short descriptive slug-like title>",',
    '      "classification": "one-shot | correction-chain | bug-fix | design-decision | exploration",',
    '      "content": "<markdown following the protocol: ## Context / ## Solution (or ## Initial',
    '                  Attempt / ## Why It Was Wrong / ## Correct Approach / ## Lesson for',
    '                  correction-chain) / ## Key Detail>",',
    '      "tags": ["<topic>", "<topic>"]',
    '    }',
    '  ]',
    '}',
    '',
    `Rules: capture lessons, not logs. Be specific — "use Arc<Mutex<T>>", not "use proper`,
    'synchronization". Include non-obvious details and exact identifiers. Skip trivial chat',
    `(workUnits may be []). At most ${maxWorkUnits} work units — only the most valuable ones.`,
    'Write in the same language the conversation primarily uses.',
  ].join('\n')
}

/**
 * Compact transcript for the consolidation call: one line per actor turn, tool
 * outcomes folded into a ledger tail.
 *
 * Two properties this function owes the rest of the pipeline:
 *
 * - **Every line is redacted and date-absolutized**, exactly as the logging
 *   path does before writing to hypatia. Consolidation ships this text to a
 *   remote model, so raw secrets must never reach it — and a model that sees a
 *   secret will happily copy it into the summary it returns.
 * - **Over-budget spans drop whole entries from the TAIL, keeping the OLDEST**,
 *   and report how far they actually reached. The protocol batches oldest-first
 *   (`docs/memory.md`, "Batch order is FIFO"), and a single monotonic watermark
 *   cannot express "the tail is consolidated but the head is not" — so the
 *   caller advances only to `lastSeq` and the next trigger resumes from there.
 *   Character-level truncation would silently strip content the watermark then
 *   marked as done.
 *
 * @param {readonly any[]} events
 * @param {{maxInputTokens: number}} config
 * @param {Date} now - base for relative dates in an event that carries no
 *   timestamp; otherwise each line is resolved against its own event's time.
 * @param {{before?: any, withdrawn?: Set<number>}} [context] - the event just
 *   ahead of the span, so a leading compaction replacement is recognised (it
 *   restates an old result); and the seqs a withdrawal marker took out of the
 *   model's view, which must not reach the summariser at all.
 * @returns {{text: string, lastSeq: number, complete: boolean}} `lastSeq` is the
 * seq of the last event included; `complete` is false when the budget forced
 * later events out of this run.
 */
export function buildTranscript(events, config, now = new Date(), { before, withdrawn } = {}) {
  const bySeq = new Map(events.map((event) => [event.seq, event]))
  // Tool results cite their call by id; the readable name lives on the call.
  const toolNames = new Map()
  for (const event of events) {
    if (event.type === 'tool/call' && event.data?.callId !== undefined) {
      toolNames.set(event.data.callId, event.data.name ?? 'tool')
    }
  }

  const clean = (raw, event) => absolutizeDates(redactSecrets(String(raw)), eventDate(event, now)).trim()

  /** @type {Array<{seq: number, line: string}>} */
  const entries = []
  for (const event of events) {
    // A withdrawn message never reaches the summariser. Retracting it is only
    // half the job: a summary written from it would carry the branch the user
    // took back into the summary layer, where no later delete can reach it,
    // because summaries are immutable and named by span
    // (docs/rewind-memory-consistency.md §4.4).
    if (withdrawn?.has(event.seq) === true) continue
    if (event.type === 'user/message') {
      if (event.data?.source?.kind !== 'user') continue
      const text = clean(blocksToText(event.data?.content ?? []), event)
      if (text !== '') entries.push({ seq: event.seq, line: `U: ${text}` })
    } else if (event.type === 'assistant/message') {
      const text = clean(blocksToText(event.data?.message?.content ?? []), event)
      if (text !== '') entries.push({ seq: event.seq, line: `A: ${text}` })
    } else if (event.type === 'tool/result') {
      if (isCompactionReplacement(event, bySeq, before)) continue
      const callId = event.data?.message?.source?.callId
      const name = toolNames.get(callId) ?? 'tool'
      const ok = event.data?.error === undefined
      // Tool outputs are intentionally kept out of the consolidation transcript.
      // The model only sees that a tool was called and whether it succeeded;
      // the actual result text never reaches the remote model or the summaries
      // and work units derived from it.
      entries.push({ seq: event.seq, line: `T: ${name} ${ok ? '✅' : '❌'}` })
    }
  }

  const budget = Math.max(1, config.maxInputTokens * 4)
  if (entries.length === 0) {
    return { text: '', lastSeq: -1, complete: true }
  }

  const kept = []
  let used = 0
  for (const entry of entries) {
    const cost = entry.line.length + 1 // the joining newline
    if (kept.length > 0 && used + cost > budget) break
    // A single entry larger than the whole budget would otherwise wedge the
    // watermark forever: admit it alone, truncated, so the run still advances.
    kept.push(kept.length === 0 && cost > budget
      ? { ...entry, line: `${entry.line.slice(0, budget)}\n[...truncated ${entry.line.length - budget} chars]` }
      : entry)
    used += cost
    if (used >= budget) break
  }

  const complete = kept.length === entries.length
  const text = kept.map((entry) => entry.line).join('\n')
    + (complete ? '' : `\n[later content deferred to the next consolidation run: ${entries.length - kept.length} entries]`)
  return { text, lastSeq: kept[kept.length - 1].seq, complete }
}

/**
 * Parse and validate the model's JSON output. Throws PermanentError on any
 * shape problem — a malformed answer will not heal by retrying.
 */
export function parseConsolidationOutput(raw, maxWorkUnits) {
  let text = String(raw).trim()
  // Tolerate an accidental markdown fence without accepting prose around it.
  const fence = /^```(?:json)?\s*([\s\S]*?)```\s*$/.exec(text)
  if (fence) text = fence[1].trim()
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new PermanentConsolidationError(`consolidation output is not valid JSON: ${text.slice(0, 200)}`)
  }
  if (typeof parsed !== 'object' || parsed === null) {
    throw new PermanentConsolidationError('consolidation output is not a JSON object')
  }
  const summary = typeof parsed.summary === 'string' ? parsed.summary.trim() : ''
  if (summary === '') {
    throw new PermanentConsolidationError('consolidation output has an empty summary')
  }
  // `maxWorkUnits` is a soft instruction to the model, not a contract. Rejecting
  // the whole answer for an extra unit threw away a usable summary AND left
  // `lastConsolidatedSeq` in place, so every later trigger re-ran the same span
  // — growing, never converging, burning a model call each time. Trim instead.
  const rawUnits = (Array.isArray(parsed.workUnits) ? parsed.workUnits : []).slice(0, maxWorkUnits)
  const workUnits = rawUnits.map((unit, index) => {
    const title = typeof unit?.title === 'string' ? unit.title.trim() : ''
    const content = typeof unit?.content === 'string' ? unit.content.trim() : ''
    if (title === '' || content === '') {
      throw new PermanentConsolidationError(`work unit #${index + 1} has an empty title or content`)
    }
    const tags = Array.isArray(unit.tags)
      ? unit.tags.filter((t) => typeof t === 'string').slice(0, 5)
      : []
    const classification = typeof unit.classification === 'string' ? unit.classification : ''
    return { title, content, tags, classification }
  })
  return { summary, workUnits }
}

/**
 * @param {{
 *   queue: ReturnType<import('./queue.js').createQueue>,
 *   progress: any,
 *   sessions: any,
 *   llm: any,
 *   cli: ReturnType<import('./hypatia-client.js').createHypatiaClient>,
 *   writer: ReturnType<import('./writer.js').createWriter>,
 *   getConfig: () => any,
 *   status: import('./status.js').StatusLog,
 *   modelLog?: ReturnType<import('./model-log.js').createModelLog>,
 *   reasoning?: ReturnType<import('./reasoning.js').createReasoningResolver>,
 *   projectFor: (session: any) => Promise<string>,
 * }} deps - `reasoning` is shared with the cascade (index.js) so both executors
 * read one capability cache and warn once; absent, this instance builds its own.
 */
export function createConsolidator({ queue, progress, sessions, llm, cli, writer, getConfig, status, modelLog = NULL_MODEL_LOG, reasoning, projectFor, modeOf = () => true }) {
  let warnedNoRoute = false
  // The capability cache is per instance and lives as long as it does; a profile
  // reload rebuilds both. See reasoning.js for why an unverifiable or undeclared
  // effort is dropped rather than sent.
  const effortFor = reasoning ?? createReasoningResolver({ llm, status })

  /**
   * Turn-end trigger check. The turn threshold is a minimum interval between
   * accepted consolidation tasks, not a polling cadence: once the interval
   * has elapsed, every later turn re-evaluates the token/log gates until work
   * is successfully enqueued.
   *
   * @returns {{resetTokens: boolean, advanceCheckpoint: boolean}} whether to
   * zero the token counter and move the turn checkpoint to this turn. Both are
   * true only after the queue has durably accepted consolidation work.
   */
  async function onTurnEnd(sessionId, turn, state) {
    const config = getConfig()
    if (config.enabled === false || config.consolidation.enabled === false) {
      return { resetTokens: false, advanceCheckpoint: false }
    }
    const outcome = classifyTurnEnd(state.reason)
    if (outcome === 'skip') {
      // A blocked, failed, truncated or crash-closed turn is not a place to cut
      // a memory: its span is mid-thought, and `max-tokens`/`error` in
      // particular tend to repeat, which would consolidate the same broken
      // stretch again and again. Retain the checkpoint so the next healthy turn
      // can trigger immediately rather than waiting out the interval.
      return { resetTokens: false, advanceCheckpoint: false }
    }
    // A user interrupt IS a task boundary — the strongest cheap signal DSH
    // offers. `docs/memory-nolinear.md` puts task boundaries second only to
    // topic switches, so honour it without waiting out the turn interval; the
    // reduced token floor still filters out interrupts on trivial exchanges.
    const boundary = outcome === 'boundary'
    const elapsed = turn - (state.lastCheckTurn ?? 0)
    if (!boundary && elapsed < config.consolidation.checkEveryTurns) {
      return { resetTokens: false, advanceCheckpoint: false }
    }
    const tokenFloor = boundary
      ? Math.ceil(config.consolidation.minNewTokens / 4)
      : config.consolidation.minNewTokens
    if ((state.pendingTokens ?? 0) < tokenFloor) {
      return { resetTokens: false, advanceCheckpoint: false }
    }
    // Awaited: the resolver falls back to persistence for a session the store
    // will never publish again (see persisted-session.js).
    const session = await sessions.get(sessionId)
    if (session === undefined) {
      status.warn(`consolidation deferred for ${sessionId}: session not live`)
      return { resetTokens: false, advanceCheckpoint: false }
    }
    if (!modeOf(session)) return { resetTokens: false, advanceCheckpoint: false }
    const span = await enqueueSpan(sessionId, session)
    if (span === undefined) {
      return { resetTokens: false, advanceCheckpoint: false }
    }
    status.info(`consolidation scheduled: ${sessionId} [${span.fromSeq}, ${span.toSeq})`)
    return { resetTokens: true, advanceCheckpoint: true }
  }

  /**
   * Decide how one new work unit relates to the memories nearest it.
   *
   * A separate, small call rather than part of the extraction prompt: the
   * candidates depend on the unit's own text, which does not exist until
   * extraction has answered. It is bounded by `maxWorkUnitsPerRun` (default 3)
   * and sees only titles and opening lines, so it costs a fraction of the
   * extraction call it follows.
   *
   * The judgement is the whole point of the pass. The previous implementation
   * had no model in the loop and simply asserted `extends` toward whatever came
   * back first — which wrote the relationship BACKWARDS whenever the new unit
   * actually contradicted the old one.
   *
   * @param {any} unit
   * @param {readonly any[]} candidates
   * @param {number} [attempt] - The attempt index of the run that produced this
   * unit, so adjudication degrades with the run that triggered it. A route that
   * could not summarise is not asked to adjudicate either.
   * @returns {Promise<{verdict: string, target: string} | undefined>}
   */
  async function adjudicate(unit, candidates, attempt = 0) {
    const config = getConfig()
    const consolidation = config.consolidation
    if (consolidation.adjudicate === false) return undefined
    const route = selectConsolidationRoute(consolidation.models, attempt)
    if (route === undefined) return undefined

    const listed = candidates.map((row, i) => {
      const body = typeof row?.content?.data === 'string' ? row.content.data : ''
      return `${i + 1}. ${row.name}\n${body.replace(/\s+/g, ' ').slice(0, 300)}`
    }).join('\n\n')

    const instruction = [
      'Decide how a NEW memory relates to EXISTING memories from the same knowledge base.',
      'Output EXACTLY one JSON object, no prose and no markdown fences:',
      '{"verdict": "duplicate|refines|extends|supersedes|contradicts|unrelated", "target": "<existing entry name>"}',
      '',
      '- duplicate: the new memory says the same thing; it will be discarded.',
      '- refines: the new memory is a more precise form of the target.',
      '- extends: the new memory adds to the target without changing it.',
      '- supersedes: the new memory deliberately replaces the target.',
      '- contradicts: the two cannot both be true. BOTH are kept and the conflict recorded.',
      '- unrelated: no meaningful relationship. Prefer this when unsure — a wrong',
      '  edge is worse than a missing one.',
      '',
      `## New memory: ${unit.title}`,
      unit.content.slice(0, 1000),
      '',
      '## Existing memories',
      listed,
    ].join('\n')

    // Order matters: the controller exists first (the capability lookup carries
    // its signal), then the effort is resolved, and only then is the attempt
    // recorded — because what the record must name is the effort actually SENT,
    // which is not the configured one when the route refuses it.
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), consolidation.timeoutMs)
    const effort = await effortFor.effort(route, 'memory-adjudication', controller.signal)
    const record = modelLog.begin('memory-adjudication', route, effort)
    let outcome = 'incomplete'
    let detail = ''
    let assembler
    try {
      const { createUserMessage, BlockAssembler } = await import('@deepseek-ai/dsh-llm')
      assembler = new BlockAssembler()
      for await (const chunk of llm.stream({
        provider: route.provider,
        model: route.model,
        system: 'You produce strict JSON only. You never add prose around it.',
        messages: [createUserMessage({
          content: [{ type: 'text', text: instruction }],
          source: { kind: `plugin:${PLUGIN_NAME}`, plugin: PLUGIN_NAME },
        })],
        maxTokens: budgetForEffort(ADJUDICATION_MAX_TOKENS, effort),
        ...effort === undefined ? {} : { reasoningEffort: effort },
        purpose: 'memory-adjudication',
        signal: controller.signal,
      })) {
        assembler.push(chunk)
      }
      if (assembler.finish.kind !== 'stop') {
        detail = String(assembler.finish.kind)
        return undefined
      }
      const text = assembler.blocks().filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim()
      const fence = /^```(?:json)?\s*([\s\S]*?)```\s*$/.exec(text)
      // Its own catch: a parse failure is an unusable reply, not a failed call,
      // and Node's parse error quotes the reply's opening characters.
      let parsed
      try {
        parsed = JSON.parse(fence ? fence[1].trim() : text)
      } catch {
        detail = 'unparseable reply'
        return undefined
      }
      if (typeof parsed?.verdict !== 'string') {
        detail = 'no verdict'
        return undefined
      }
      outcome = 'ok'
      return { verdict: parsed.verdict, target: typeof parsed.target === 'string' ? parsed.target : '' }
    } catch (error) {
      outcome = 'error'
      detail = error instanceof Error ? error.message : String(error)
      throw error
    } finally {
      clearTimeout(timer)
      // Usage is read here, not on the happy path: an attempt that ended in
      // `max-tokens` is exactly the one whose reasoning/output split is worth
      // recording, and it leaves through the throw above.
      void record.finish(outcome, detail, assembler?.usage)
    }
  }

  /**
   * The one place a consolidation span is cut and queued.
   *
   * Every automatic trigger and every explicit user request goes through this,
   * so the range arithmetic (`fromSeq` never inside a fork's inherited prefix,
   * `toSeq` never past what has been logged) and the task shape exist once.
   *
   * @param {string} sessionId
   * @param {any} session
   * @returns {Promise<{fromSeq: number, toSeq: number} | undefined>} the span,
   *   or undefined when there is nothing to cut.
   */
  async function enqueueSpan(sessionId, session) {
    if (!modeOf(session)) return undefined
    const current = progress.get(sessionId) ?? EMPTY_PROGRESS
    const fromSeq = consolidationStart(current, session)
    const toSeq = Math.min(session?.seq ?? 0, current.lastLoggedSeq)
    if (toSeq <= fromSeq) return undefined
    const project = await projectFor(session)
    // Immediate: the caller already decided this span is ready — the thresholds
    // were met, the session is ending, or a human asked. Riding the flush window
    // only delayed it by `flushWindowMs` (two minutes by default), and a restart
    // inside that window left the task persisted but unscheduled.
    await queue.enqueue({
      kind: CONSOLIDATE_KIND,
      sessionId,
      fromSeq,
      toSeq,
      project,
      immediate: true,
    })
    return { fromSeq, toSeq }
  }

  /**
   * Final consolidation for a session that is ending.
   *
   * Thresholds are deliberately not applied. They exist to pace an ongoing
   * conversation, but at the end of one there is no later turn to wait for: a
   * task shorter than `checkEveryTurns` turns or lighter than `minNewTokens`
   * would otherwise be logged and never turned into knowledge at all — which is
   * exactly the shape of a quick, self-contained fix worth remembering.
   *
   * @param {string} sessionId
   * @param {any} session - still usable after disposal; the store has released
   * it but its event log is intact.
   */
  async function onSessionEnd(sessionId, session) {
    const config = getConfig()
    if (config.enabled === false || config.consolidation.enabled === false) return false
    if (!modeOf(session)) return false
    const span = await enqueueSpan(sessionId, session)
    if (span === undefined) return false
    status.info(`consolidation scheduled at session end: ${sessionId} [${span.fromSeq}, ${span.toSeq})`)
    return true
  }

  /**
   * Consolidate a session because a HUMAN asked for it right now.
   *
   * Same path as {@link onSessionEnd} — same span arithmetic, same task, same
   * executor — with one difference: the session is not ending, so the cut is
   * only a cut. The span is `[watermark, min(seq, lastLoggedSeq))` at the
   * moment of the request, and everything appended afterwards waits for the
   * next trigger exactly as it would have. Nothing is frozen.
   *
   * The thresholds are deliberately bypassed. They pace an ongoing
   * conversation; an explicit request IS the reason to cut now, and the
   * measured gap this exists for is 151 logged events against a token floor
   * that had only accumulated 645 — a request cannot wait for a gate that may
   * never open. The config switches are NOT bypassed: an explicit request is
   * not a reason to write while the user has the plugin or its consolidation
   * half turned off.
   *
   * @param {string} sessionId
   * @returns {Promise<{sessionId: string, queued: boolean, reason: string,
   *   fromSeq: number, toSeq: number}>} `reason` is '' when queued, otherwise
   *   one of {@link SUMMARIZE_REASON}.
   */
  async function consolidateNow(sessionId) {
    const config = getConfig()
    if (config.enabled === false || config.consolidation.enabled === false) {
      return { sessionId, queued: false, reason: SUMMARIZE_REASON.Disabled, fromSeq: 0, toSeq: 0 }
    }
    const session = await sessions.get(sessionId)
    if (session === undefined) {
      status.warn(`consolidation requested for ${sessionId}, but the session is not available`)
      return { sessionId, queued: false, reason: SUMMARIZE_REASON.Unknown, fromSeq: 0, toSeq: 0 }
    }
    if (!modeOf(session)) {
      return { sessionId, queued: false, reason: SUMMARIZE_REASON.MemoryOff, fromSeq: 0, toSeq: 0 }
    }
    const current = progress.get(sessionId) ?? EMPTY_PROGRESS
    const fromSeq = consolidationStart(current, session)
    const toSeq = Math.min(session?.seq ?? 0, current.lastLoggedSeq)
    if (toSeq <= fromSeq) {
      return { sessionId, queued: false, reason: SUMMARIZE_REASON.Empty, fromSeq, toSeq }
    }
    // A task already accepted for this range makes the request redundant: it is
    // the same work. Only work that is actually scheduled counts — a `deferred`
    // record is waiting for a session that is, by construction, available here
    // (the lookup above just answered), so this request is re-enqueueing it,
    // which is what schedules it. Nothing that falls through loses events:
    // `enqueue` widens the record and the queue re-runs the uncovered tail.
    const existing = queue.peek?.(CONSOLIDATE_KIND, sessionId)
    const scheduled = existing !== undefined && (existing.status === 'pending' || existing.status === 'running')
    if (scheduled && toSeq <= existing.toSeq) {
      return { sessionId, queued: false, reason: SUMMARIZE_REASON.Busy, fromSeq, toSeq }
    }
    await enqueueSpan(sessionId, session)
    status.info(`consolidation scheduled on request: ${sessionId} [${fromSeq}, ${toSeq})`)
    return { sessionId, queued: true, reason: '', fromSeq, toSeq }
  }

  /** Queue executor for one consolidate task. */
  async function execute(task) {
    const config = getConfig()
    const consolidation = config.consolidation
    // `task.attempts` IS the degradation: the first attempt takes the head of
    // the priority list, and each queue retry steps one route further down (see
    // `selectConsolidationRoute`). The attempt is also threaded into the
    // adjudication below, so the whole run — summary and relationships alike —
    // stays on the same priority level.
    const route = selectConsolidationRoute(consolidation.models, task.attempts)
    if (route === undefined) {
      if (!warnedNoRoute) {
        warnedNoRoute = true
        status.warn('consolidation enabled but no model route is selected; choose one or more models in hypatia-auto-memory.consolidation.models')
      }
      return
    }
    warnedNoRoute = false
    const session = await sessions.get(task.sessionId)
    if (session === undefined) {
      throw new TaskDeferredError(`session ${task.sessionId} is not loaded; deferred until it is`)
    }
    // A queued consolidation for a session switched off before it ran is
    // dropped at dequeue time; an already-running one is allowed to finish.
    if (!modeOf(session)) return
    // Clamped here as well as at scheduling time: a task persisted by an older
    // build may still carry a range reaching into a fork's inherited prefix.
    const inherited = session.inheritedEventCount ?? 0
    const fromSeq = Math.max(task.fromSeq, inherited)
    if (task.toSeq <= fromSeq) {
      await advanceProgress(progress, task.sessionId, (current) => ({
        lastConsolidatedSeq: Math.max(current.lastConsolidatedSeq, fromSeq),
      }))
      return
    }
    const fullLog = session.snapshotEvents()
    const modeRanges = loggableRanges(fullLog, fromSeq, task.toSeq)
    const events = eventsInRanges(session.snapshotEvents(fromSeq, task.toSeq), modeRanges)
    const now = new Date()
    const before = fromSeq > 0 ? session.snapshotEvents(fromSeq - 1, fromSeq)[0] : undefined
    // Read the markers to `session.seq` rather than to `task.toSeq`: a marker's
    // seq is greater than every seq it shadows, so this span's upper bound — and
    // here that is `min(session.seq, lastLoggedSeq)` — can cut one off. Same
    // visibility problem as the log executor (docs/rewind-memory-consistency.md
    // §3 fact 5).
    const withdrawn = withdrawnSeqs(session.snapshotEvents(fromSeq, session.seq ?? 0))
    const { text: transcript, lastSeq, complete } = buildTranscript(events, consolidation, now, { before, withdrawn })
    if (transcript.trim() === '') {
      await advanceProgress(progress, task.sessionId, () => ({ lastConsolidatedSeq: task.toSeq }))
      return
    }
    // Only the span the transcript actually carried is consolidated. An
    // over-budget run stops at `lastSeq`; the remainder keeps its place in the
    // watermark and the next trigger resumes from exactly there.
    const coveredToSeq = complete ? task.toSeq : lastSeq + 1

    // Same order as the adjudication call: controller, then the effort, then the
    // attempt record — the record names what was actually SENT, and a route that
    // refuses the configured value is sent nothing.
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), consolidation.timeoutMs)
    const effort = await effortFor.effort(route, 'memory-consolidation', controller.signal)
    const attempt = modelLog.begin('memory-consolidation', route, effort)
    // A retry is normally recovering from a truncated reply, and the work units
    // are what make the reply long: one summary is ~93 tokens while three
    // structured units are several hundred. Asking for a single unit from the
    // second attempt on keeps the part that matters — the span summary — inside
    // any budget, and costs at most the units a failed run never stored anyway.
    const maxUnits = task.attempts > 0 ? 1 : consolidation.maxWorkUnitsPerRun
    let outcome = 'incomplete'
    let detail = ''
    let usage
    let parsedOutput
    try {
      let assembled
      let assembler
      try {
        const { createUserMessage, BlockAssembler } = await import('@deepseek-ai/dsh-llm')
        assembler = new BlockAssembler()
        const request = createUserMessage({
          content: [{ type: 'text', text: `${consolidationInstruction(maxUnits)}\n\n<transcript>\n${transcript}\n</transcript>` }],
          source: { kind: `plugin:${PLUGIN_NAME}`, plugin: PLUGIN_NAME },
        })
        // The purpose policy asks for no reasoning here and the adjudication
        // call above does the same: extraction is a mechanical transform into a
        // fixed JSON shape, and a thinking route spends the SAME
        // `maxOutputTokens` cap on its reasoning as on the JSON it is asked to
        // emit. With the cap left to the route's default (`high`), a long span
        // hits `max-tokens` with the JSON half-written — observed live: 9s to
        // `max-tokens` where a completed run of the same kind took 25s, i.e. the
        // budget went to reasoning, not to content. A configured
        // `reasoningEffort` overrides that policy on purpose, and
        // `budgetForEffort` pays for it out of the allowance.
        for await (const chunk of llm.stream({
          provider: route.provider,
          model: route.model,
          system: 'You produce strict JSON only. You never add prose around it.',
          messages: [request],
          maxTokens: budgetForEffort(consolidation.maxOutputTokens, effort),
          ...effort === undefined ? {} : { reasoningEffort: effort },
          purpose: 'memory-consolidation',
          signal: controller.signal,
        })) {
          assembler.push(chunk)
        }
        assembled = assembler
      } finally {
        // Read even when the stream threw: `max-tokens` is the outcome whose
        // reasoning/output split the record exists to explain.
        usage = assembler?.usage
        clearTimeout(timer)
      }
      // The attempt stays open through parsing: a stream that ended with `stop`
      // but yields no usable summary is `incomplete`, not `ok` — the attempt was
      // spent, nothing was stored, and a table that said otherwise would
      // send a reader looking for a summary that does not exist. The throws are
      // re-issued unchanged, so recording never changes which error the queue
      // sees.
      const finish = assembled.finish
      if (finish.kind !== 'stop') {
        // The thrown message is computed exactly as it was before this attempt
        // was recorded: `error` AND `aborted` carry the provider's reason, and
        // losing it for `aborted` would replace a timeout with a bare
        // 'aborted' in the task row. `detail` uses the same message; `finish`
        // caps it.
        const message = finish.kind === 'error' || finish.kind === 'aborted'
          ? finish.failure?.message ?? finish.kind
          : finish.kind
        if (finish.kind === 'error') outcome = 'error'
        detail = String(message)
        // A truncation is RETRYABLE, unlike an unparseable reply. It says the
        // route could not fit thinking plus the answer into the cap, and the
        // retry is a different ask: fewer work units (above) and, when the route
        // honours it, no reasoning at all. Classifying it permanent is how a
        // single bad ask used to strand a whole session's logged range — the
        // queue refused every retry, and the range below the token floor had no
        // other path back in.
        throw finish.kind === 'max-tokens'
          ? new Error('consolidation hit the output token cap (truncated JSON)')
          : new Error(`consolidation model call failed: ${message}`)
      }
      const text = assembled.blocks()
        .filter((block) => block.type === 'text')
        .map((block) => block.text)
        .join('\n')
      try {
        parsedOutput = parseConsolidationOutput(text, consolidation.maxWorkUnitsPerRun)
      } catch (parseError) {
        // A parse failure is an unusable reply, not a failed call, and its
        // message quotes the reply — so it never becomes `detail`. See the
        // `detail` contract in model-log.js.
        detail = 'unusable output'
        throw parseError
      }
      outcome = 'ok'
    } catch (error) {
      // Only a throw that arrived with nothing classified is a failed call
      // rather than an unusable reply.
      if (outcome === 'incomplete' && detail === '') {
        outcome = 'error'
        detail = error instanceof Error ? error.message : String(error)
      }
      throw error
    } finally {
      void attempt.finish(outcome, detail, usage)
    }
    const { summary, workUnits } = parsedOutput

    const span = summaryName(task.sessionId, fromSeq, coveredToSeq)
    // The entries the log executor actually wrote for this span. Both sides
    // derive names the same way — same predicate, same dense ordinal counted
    // from the end of the inherited prefix — so the links resolve without
    // probing hypatia for each one. That only holds because `fromSeq` never
    // precedes the prefix: counting from inside it would restart the ordinals
    // at 0 and name the parent's messages after the child's.
    let itemIndex = countModeLoggableMessages(fullLog, inherited, fromSeq)
    const items = []
    for (const event of events) {
      if (!isLoggableMessage(event)) continue
      // A withdrawn message has no entry to cite, and `items` is by contract the
      // list of entries the span actually produced (writer.js `writeSummary`), so
      // the ordinal is still counted but the name is not asserted. Counting it
      // keeps the remaining ordinals aligned with the log.
      if (event.seq < coveredToSeq && withdrawn.has(event.seq) === false) {
        items.push(messageName(task.sessionId, itemIndex))
      }
      itemIndex += 1
    }
    await writer.writeSummary({
      sessionId: task.sessionId,
      fromSeq: fromSeq,
      toSeq: coveredToSeq,
      markdown: summary,
      project: task.project,
      items,
    })
    const date = now.toISOString().slice(0, 10)
    for (const unit of workUnits) {
      const result = await writer.writeWorkUnit({
        maxDistance: consolidation.dedupMaxDistance,
        candidateLimit: consolidation.dedupCandidates,
        title: unit.title,
        content: unit.classification === ''
          ? unit.content
          : `${unit.content}\n\n_Classification: ${unit.classification}_`,
        tags: unit.tags,
        project: task.project,
        derivedFrom: span,
        date,
      }, { attempt: task.attempts })
      if (result.written) {
        status.info(`work unit stored: ${result.name}`)
      }
    }
    await advanceProgress(progress, task.sessionId, () => ({ lastConsolidatedSeq: coveredToSeq }))
    // A fresh tier-1 summary may complete a batch of sixteen, so give the
    // cascade a chance to run. It is its own task so a cascade failure can never
    // roll back a consolidation that already succeeded.
    if (consolidation.cascade?.enabled !== false) {
      await queue.enqueue({
        kind: 'cascade',
        sessionId: task.sessionId,
        fromSeq: fromSeq,
        toSeq: coveredToSeq,
        project: task.project,
        immediate: true,
      })
    }
    if (!complete) {
      status.info(`consolidation covered [${fromSeq}, ${coveredToSeq}) of [${fromSeq}, ${task.toSeq}); remainder deferred`)
    }
    status.markConsolidated()
    status.count('consolidations')
  }

  return {
    onTurnEnd,
    onSessionEnd,
    consolidateNow,
    adjudicate,
    // The pure priority selector, shared with the cascade: both executors hold
    // their own `task.attempts`, so neither needs a place of its own in a
    // rotation and there is no cross-executor state left to keep in step.
    selectRoute: selectConsolidationRoute,
    execute,
    buildTranscript,
    parseConsolidationOutput,
  }
}

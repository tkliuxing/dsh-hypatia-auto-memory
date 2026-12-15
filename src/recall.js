/**
 * Recall: seed each session with the project's standing rules and taboos, and
 * leave everything else to the agent.
 *
 * Why only a seed. `docs/memory-nolinear.md` sorts agents into three kinds and
 * puts harness explicitly in the second: *"对于拥有持续上下文、能自主调用工具的
 * Agent（harness、openclaw 这一类），更自然的方式是让回忆保持在技能层——Agent
 * 在判断需要时自己发起检索，甚至在任务中途发现线索后中途补查。"* Deterministic
 * injection is prescribed for the first kind (agents that rebuild their prompt
 * every turn) and, as a last resort, the third (agents with no initiative).
 *
 * The seed is injected on the first `agent/pre-step` of the session, lazily and
 * according to the session's memory mode at that moment. This replaced the
 * `agent/created` + `agent.inject()` path:
 *
 * - Injection at `agent/created` happens before the user can press the memory
 *   chip on a blank session, and before the session log has its first
 *   memory-mode check; a session switched off before its first message must not
 *   receive a seed at all.
 * - The pre-step listener follows the waterfall contract: it calls `await
 *   next()` first and only appends the seed message to the decision's
 *   `messages`. An earlier version returned a `PreStepDecision` without calling
 *   `next()`, which vetoed the rest of the chain — including the loop's own
 *   runtime-context section. That bug must not come back.
 * - The seeded message enters the log as a plugin-sourced user message with
 *   `source: {kind: 'plugin:<name>', plugin, form: 'recall'}`, so the collector
 *   skips it (recall output must never be re-logged into memory) and a plugin
 *   reload can tell an already-seeded session from a fresh one by scanning the
 *   log.
 *
 * The seed also names the shelf when it is not hypatia's `default`: the agent's
 * own `hypatia` calls would otherwise search one shelf while this plugin writes
 * to another. That line is sent even with the preload switched off or nothing
 * to preload, because it is not a preference — without it retrieval is wrong.
 * It is still part of the seed, so a session whose memory mode is off receives
 * nothing.
 *
 * @module dsh-hypatia-auto-memory/recall
 */

import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { PLUGIN_NAME } from './consolidator.js'
import { DEFAULT_SHELF } from './shelf.js'

/**
 * JSE from the hypatia-memory protocol: entries tagged `tag` whose scopes carry
 * this project or the global marker.
 *
 * `$contains` on `scopes` routes to exact array membership, not a substring
 * match, so the `''` arm matches only entries deliberately written global (a
 * trailing comma in `--scopes`) rather than every entry in the shelf.
 */
function scopedTagQuery(tag, project) {
  return JSON.stringify([
    '$knowledge',
    ['$contains', 'tags', tag],
    ['$or', ['$contains', 'scopes', project], ['$contains', 'scopes', '']],
  ])
}

/** Best-effort name extraction from a hypatia row (shape owned by hypatia;
 * search/similar rows carry `key`, JSE query rows carry `name`). */
function rowName(row) {
  return typeof row?.key === 'string' ? row.key
    : typeof row?.name === 'string' ? row.name : ''
}

/** Best-effort text extraction from a row's content field. */
function rowText(row, cap) {
  const content = row?.content
  const raw = typeof content === 'string' ? content
    : typeof content?.data === 'string' ? content.data
      : typeof content?.text === 'string' ? content.text
        : JSON.stringify(content ?? '')
  const flat = raw.replace(/\s+/g, ' ').trim()
  return flat.length > cap ? `${flat.slice(0, cap)}…` : flat
}

/** Render one tag's rows as a markdown bullet list, dropping empty entries. */
function renderRows(rows, cap) {
  return rows
    .map((row) => {
      const name = rowName(row)
      const text = rowText(row, cap)
      if (name === '' && text === '') return ''
      return name === '' ? `- ${text}` : `- **${name}**: ${text}`
    })
    .filter((line) => line !== '')
    .join('\n')
}

/**
 * Whether this session's log already contains a recall seed (a fork inherited
 * one, or a previous plugin instance seeded it before a hot reload).
 *
 * @param {any} session
 * @returns {boolean}
 */
export function hasRecallSeed(session) {
  let events = []
  try {
    events = typeof session?.snapshotEvents === 'function' ? session.snapshotEvents() : []
  } catch {
    return false
  }
  return events.some((event) =>
    event?.type === 'user/message'
    && event.data?.source?.kind === `plugin:${PLUGIN_NAME}`
    && event.data?.source?.form === 'recall')
}

/**
 * @param {{
 *   ctx: import('@deepseek-ai/cordis').Context,
 *   cli: ReturnType<import('./hypatia-client.js').createHypatiaClient>,
 *   shelf?: string,
 *   getConfig: () => any,
 *   status: import('./status.js').StatusLog,
 *   projectFor: (session: any) => Promise<string>,
 *   modeOf?: (session: any) => boolean,
 * }} deps
 */
export function createRecall({ ctx, cli, shelf = DEFAULT_SHELF, getConfig, status, projectFor, modeOf = () => true }) {
  async function queryRulesAndTaboos(agent) {
    const project = await projectFor(agent.session)
    return Promise.all([
      cli.query(scopedTagQuery('rule', project)).catch((error) => {
        status.warn(`rules preload query failed: ${String(error)}`)
        return []
      }),
      cli.query(scopedTagQuery('taboo', project)).catch((error) => {
        status.warn(`taboos preload query failed: ${String(error)}`)
        return []
      }),
    ])
  }

  /**
   * Build the seed message for this agent, or `undefined` when there is
   * nothing to inject (fake off, disabled, no preload, empty rows, or the
   * session's memory mode is off). Does not mutate the agent.
   *
   * @param {any} agent
   * @returns {Promise<any | undefined>}
   */
  async function preloadRulesAndTaboos(agent) {
    const config = getConfig()
    if (config.enabled === false || config.recall?.enabled === false) return undefined
    if (modeOf(agent?.session) === false) return undefined
    const preload = config.recall?.preloadRulesTaboos !== false
    const namesShelf = shelf !== DEFAULT_SHELF
    if (!preload && !namesShelf) return undefined
    const [rules, taboos] = preload ? await queryRulesAndTaboos(agent) : [[], []]
    const rulesText = renderRows(rules, 400)
    const taboosText = renderRows(taboos, 400)
    if (rulesText === '' && taboosText === '' && !namesShelf) return undefined

    const sections = ['## Long-term memory (auto-loaded from hypatia)', '']
    if (namesShelf) {
      sections.push(`Memory lives on the hypatia shelf \`${shelf}\`: add \`--shelf ${shelf}\` to every \`hypatia\` command you run.`, '')
    }
    if (rulesText !== '') sections.push('### Rules', rulesText, '')
    if (taboosText !== '') sections.push('### Taboos', taboosText, '')
    return createUserMessage({
      content: [{ type: 'text', text: sections.join('\n') }],
      source: { kind: `plugin:${PLUGIN_NAME}`, plugin: PLUGIN_NAME, form: 'recall' },
    })
  }

  /** Sessions whose first pre-step has already been decided. */
  const attempted = new WeakSet()

  /**
   * The lazy seed: once per session, on its first model step, by the mode at
   * that moment. Always awaits `next()` first so the rest of the waterfall
   * (including the loop's own runtime-context section) still runs.
   */
  ctx.on('agent/pre-step', async (payload, next) => {
    const decision = await next()
    if (decision?.kind === 'reject' || payload?.signal?.aborted) return decision
    const session = payload?.agent?.session
    if (session === undefined || attempted.has(session)) return decision
    attempted.add(session)
    if (hasRecallSeed(session)) return decision
    try {
      const message = await preloadRulesAndTaboos(payload.agent)
      if (message === undefined) return decision
      return { ...decision, messages: [...(decision.messages ?? []), message] }
    } catch (error) {
      status.warn(`rules preload failed: ${String(error)}`)
      return decision
    }
  })

  return { preloadRulesAndTaboos }
}

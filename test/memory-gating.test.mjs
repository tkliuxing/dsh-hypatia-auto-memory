/**
 * Session memory-mode gating: collector off/on boundaries and watermarks,
 * consolidation refusal (`memory-off`), dequeue-time dropping, and filtering
 * off intervals out of transcripts and message ordinals.
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { createCollector, countModeLoggableMessages } from '../src/collector.js'
import { createMemoryMode, MEMORY_MODE_RECORD } from '../src/memory-mode.js'
import { createConsolidator, SUMMARIZE_REASON } from '../src/consolidator.js'
import { createWriter, summaryName } from '../src/writer.js'
import { outcomeText } from '../src/on-demand.js'
import { EMPTY_PROGRESS } from '../src/progress.js'

const flush = () => new Promise((resolve) => setTimeout(resolve, 100))
const mode = (seq, enabled) => ({ type: MEMORY_MODE_RECORD, seq, data: { enabled } })
const userMsg = (seq, text) => ({
  type: 'user/message', seq, time: 1725800000000,
  data: { source: { kind: 'user' }, content: [{ type: 'text', text }] },
})
const assistantMsg = (seq, text) => ({
  type: 'assistant/message', seq, time: 1725800000000,
  data: { turn: 1, message: { content: [{ type: 'text', text }] } },
})

function makeCollectorHarness(initialEvents = [], { progressRow } = {}) {
  const events = [...initialEvents]
  const session = {
    header: { id: 's1', cwd: '/tmp/demo' },
    inheritedEventCount: 0,
    snapshotEvents(from = 0, to) {
      const hi = to ?? Infinity
      return events.filter((event) => event.seq >= from && event.seq < hi)
    },
    get seq() { return events.length === 0 ? 0 : Math.max(...events.map((event) => event.seq)) + 1 },
    append(event) { events.push(event); return event },
  }
  const rows = new Map()
  if (progressRow !== undefined) rows.set('s1', { ...EMPTY_PROGRESS, ...progressRow })
  const progress = {
    rows,
    get: (id) => rows.get(id),
    put: async (id, row) => { rows.set(id, row) },
  }
  const specs = []
  const queue = {
    enqueue: async (spec) => { specs.push(spec) },
    whenTaskSettled: async () => true,
    whenIdle: async () => true,
    resumeSession: () => 0,
  }
  const listeners = new Map()
  const ctx = {
    on: (event, fn) => listeners.set(event, fn),
    sessions: {
      get: (id) => (id === 's1' ? session : undefined),
      list: () => [session],
    },
  }
  const tracker = createMemoryMode()
  const calls = { turnEnds: [], sessionEnds: [] }
  const status = { info: () => {}, warn: () => {}, error: () => {}, count: () => {} }
  const collector = createCollector({
    ctx,
    queue,
    progress,
    getConfig: () => ({ collector: { enabled: true }, queue: { flushWindowMs: 0 } }),
    status,
    modeOf: tracker.modeOf,
    onTurnEnd: async (sessionId, turn) => {
      calls.turnEnds.push({ sessionId, turn })
      return { resetTokens: true, advanceCheckpoint: true }
    },
    onSessionEnd: async (sessionId) => {
      calls.sessionEnds.push(sessionId)
      return false
    },
  })
  const emit = (event) => {
    session.append(event)
    tracker.observe(session, event)
    listeners.get('session/event')?.(session, event)
  }
  return { collector, session, progress, specs, calls, emit, tracker }
}

test('off session stops logging, token accrual and turn-end triggers', async () => {
  const h = makeCollectorHarness()
  h.emit(userMsg(0, 'hello before off'))
  const tokensBefore = h.collector.takePendingTokens('s1')
  assert.ok(tokensBefore > 0)

  h.emit(mode(1, false))
  await flush()
  assert.equal(h.specs.length, 1, 'the boundary flushes the not-yet-logged on tail')
  assert.equal(h.specs[0].kind, 'log-message')
  assert.equal(h.specs[0].fromSeq, 0)
  assert.equal(h.specs[0].toSeq, 1)
  h.specs.length = 0

  h.emit(userMsg(2, 'secret during off'))
  h.emit(assistantMsg(3, 'secret reply'))
  h.emit({ type: 'step/end', seq: 4, data: {} })
  h.emit({ type: 'turn/end', seq: 5, data: { turn: 1, reason: { kind: 'completed' } } })
  h.emit({ type: 'session/title', seq: 6, data: { title: 'Secret title' } })
  await flush()

  assert.deepEqual(h.specs, [], 'no log, consolidate or session-node task is enqueued while off')
  assert.deepEqual(h.calls.turnEnds, [], 'turn-end consolidation is not triggered while off')
  assert.deepEqual(h.calls.sessionEnds, [], 'session-node/title is skipped while off')
  assert.equal(h.collector.takePendingTokens('s1'), 0, 'off messages add no pending tokens')
})

test('off boundary then on boundary skips the off interval and resumes from the on record', async () => {
  const h = makeCollectorHarness()
  h.emit(mode(0, false))
  h.emit(userMsg(1, 'secret'))
  h.emit(assistantMsg(2, 'secret reply'))
  h.emit(mode(3, true))
  await flush()

  assert.deepEqual(h.specs, [], 'nothing is enqueued for a wholly off interval')
  assert.equal(h.progress.get('s1').lastLoggedSeq, 3, 'the watermark advances past the off interval to the on record')

  h.emit(userMsg(4, 'after on'))
  h.emit({ type: 'turn/end', seq: 5, data: { turn: 1, reason: { kind: 'completed' } } })
  await flush()

  const logs = h.specs.filter((spec) => spec.kind === 'log-message')
  assert.equal(logs.length, 1)
  assert.equal(logs[0].fromSeq, 3, 'the new baseline starts at the on record, never inside the off interval')
  assert.equal(logs[0].toSeq, 6)
  assert.equal(h.calls.turnEnds.length, 1, 'consolidation resumes after on')
})

test('a queued log range spanning an off gap is still filtered by the executor helpers', () => {
  const log = [
    userMsg(0, 'on before'),
    assistantMsg(1, 'on before reply'),
    mode(2, false),
    userMsg(3, 'secret during off'),
    mode(4, true),
    userMsg(5, 'on after'),
  ]
  // Dense ordinal: only the three on messages count, never the off one.
  assert.equal(countModeLoggableMessages(log, 0, 6), 3)
  assert.equal(countModeLoggableMessages(log, 0, 2), 2)
  assert.equal(countModeLoggableMessages(log, 2, 4), 0)
  assert.equal(countModeLoggableMessages(log, 4, 6), 1)
})

test('backfill over an off tail enqueues only the on part and does not touch off messages', async () => {
  const h = makeCollectorHarness([
    userMsg(0, 'on before'),
    assistantMsg(1, 'on before reply'),
    mode(2, false),
    userMsg(3, 'secret'),
    assistantMsg(4, 'secret reply'),
  ])
  await h.collector.backfillLiveSessions()
  assert.equal(h.specs.length, 1)
  assert.equal(h.specs[0].kind, 'log-message')
  assert.equal(h.specs[0].fromSeq, 0)
  assert.equal(h.specs[0].toSeq, 2, 'the queued range ends where the off interval begins')
})

test('a wholly off backfill only advances the watermark', async () => {
  const h = makeCollectorHarness([
    mode(0, false),
    userMsg(1, 'secret'),
    assistantMsg(2, 'secret reply'),
  ])
  await h.collector.backfillLiveSessions()
  await flush()
  assert.deepEqual(h.specs, [])
  assert.equal(h.progress.get('s1').lastLoggedSeq, 3)
})

test('finalize over an off tail persists nothing and leaves no log task', async () => {
  const h = makeCollectorHarness([
    mode(0, false),
    userMsg(1, 'secret'),
    assistantMsg(2, 'secret reply'),
  ])
  await h.collector.finalizeLiveSessions()
  await flush()
  assert.deepEqual(h.specs, [])
  assert.equal(h.progress.get('s1').lastLoggedSeq, 3)
})

/* ----------------------------------------------------------- consolidator -- */

const silentStatus = {
  info: () => {}, warn: () => {}, error: () => {}, count: () => {}, markConsolidated: () => {},
}

function makeConsolidatorHarness({ events, enabled = true, modeOf } = {}) {
  const progressMap = new Map()
  const progress = {
    get: (key) => progressMap.get(key),
    put: async (key, value) => { progressMap.set(key, value) },
  }
  const written = { knowledge: [], statements: [] }
  const cli = {
    async knowledgeGet() { return { found: false } },
    async knowledgeCreate(name, entry) { written.knowledge.push({ name, entry }) },
    async statementCreate(head, relation, tail) { written.statements.push([head, relation, tail]) },
    async search() { return [] },
  }
  const prompts = []
  const llm = {
    async *stream(request) {
      prompts.push(request.messages[0].content[0].text)
      const payload = JSON.stringify({ summary: '- did things', workUnits: [] })
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text: payload }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: payload } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  const session = {
    header: { id: 's1', cwd: '/tmp/demo' },
    seq: events.length,
    inheritedEventCount: 0,
    snapshotEvents: (from = 0, to = Infinity) => events.filter((event) => event.seq >= from && event.seq < to),
  }
  const enqueued = []
  const consolidator = createConsolidator({
    queue: { async enqueue(task) { enqueued.push(task) } },
    progress,
    sessions: { get: async () => session },
    llm,
    cli,
    writer: createWriter(cli, { status: silentStatus }),
    getConfig: () => ({
      enabled: true,
      consolidation: {
        enabled: true,
        models: [{ provider: 'p', model: 'm' }],
        maxInputTokens: 10_000,
        maxOutputTokens: 2000,
        timeoutMs: 30_000,
        checkEveryTurns: 1,
        minNewTokens: 1,
        maxWorkUnitsPerRun: 3,
      },
    }),
    status: silentStatus,
    projectFor: async () => 'demo',
    modeOf: modeOf ?? (() => enabled),
  })
  return { consolidator, progressMap, written, prompts, enqueued }
}

test('off session refuses consolidateNow with reason memory-off and enqueues nothing', async () => {
  const h = makeConsolidatorHarness({
    events: [userMsg(0, 'secret'), assistantMsg(1, 'secret reply')],
    enabled: false,
  })
  const result = await h.consolidator.consolidateNow('s1')
  assert.equal(result.queued, false)
  assert.equal(result.reason, SUMMARIZE_REASON.MemoryOff)
  assert.equal(result.reason, 'memory-off')
  assert.match(outcomeText(result), /memory is turned off/i)
  assert.equal(h.enqueued.length, 0)
  assert.equal(h.prompts.length, 0)
})

test('off session skips onTurnEnd, onSessionEnd and drops a queued execute at dequeue', async () => {
  const h = makeConsolidatorHarness({
    events: [userMsg(0, 'secret'), assistantMsg(1, 'secret reply')],
    enabled: false,
  })
  const turn = await h.consolidator.onTurnEnd('s1', 9, { lastCheckTurn: 0, pendingTokens: 9999 })
  assert.deepEqual(turn, { resetTokens: false, advanceCheckpoint: false })
  assert.equal(await h.consolidator.onSessionEnd('s1', { seq: 2, inheritedEventCount: 0, snapshotEvents: () => [] }), false)
  await h.consolidator.execute({ sessionId: 's1', fromSeq: 0, toSeq: 2, project: 'demo', attempts: 0 })
  assert.equal(h.enqueued.length, 0)
  assert.equal(h.prompts.length, 0, 'a dropped task makes no model call')
  assert.equal(h.written.knowledge.length, 0, 'a dropped task writes nothing')
})

test('execute filters off intervals out of the transcript and keeps item ordinals dense', async () => {
  const events = [
    userMsg(0, 'before off'),
    assistantMsg(1, 'before off reply'),
    mode(2, false),
    userMsg(3, 'secret during off'),
    assistantMsg(4, 'secret reply'),
    mode(5, true),
    userMsg(6, 'after on'),
    assistantMsg(7, 'after on reply'),
  ]
  const h = makeConsolidatorHarness({ events })
  await h.consolidator.execute({ sessionId: 's1', fromSeq: 0, toSeq: 8, project: 'demo', attempts: 0 })

  assert.equal(h.prompts.length, 1)
  const prompt = h.prompts[0]
  assert.ok(prompt.includes('before off'))
  assert.ok(prompt.includes('after on'))
  assert.equal(prompt.includes('secret during off'), false, 'off message never reaches the model')
  assert.equal(prompt.includes('secret reply'), false, 'off reply never reaches the model')

  // Summary links name the dense on-only msg ordinals 0..3; the off messages
  // never received an ordinal and cannot create dangling links.
  const links = h.written.statements
    .filter(([, relation]) => relation === 'summary')
    .map(([, , tail]) => tail)
  const expected = summaryName('s1', 0, 8)
  assert.ok(h.written.knowledge.some((entry) => entry.name === expected))
  assert.deepEqual(links, ['msg-s1-0', 'msg-s1-1', 'msg-s1-2', 'msg-s1-3'])
  assert.equal(h.progressMap.get('s1').lastConsolidatedSeq, 8)
})

test('a wholly off consolidation range writes nothing and advances the watermark', async () => {
  const events = [mode(0, false), userMsg(1, 'secret'), assistantMsg(2, 'secret reply'), mode(3, true)]
  // The log's last mode record is on, so the task is allowed to execute; its
  // range [0,3) contains no on interval and must produce no summary.
  const h = makeConsolidatorHarness({ events })
  await h.consolidator.execute({ sessionId: 's1', fromSeq: 0, toSeq: 3, project: 'demo', attempts: 0 })
  assert.equal(h.prompts.length, 0)
  assert.equal(h.written.knowledge.length, 0)
  assert.equal(h.progressMap.get('s1').lastConsolidatedSeq, 3)
})

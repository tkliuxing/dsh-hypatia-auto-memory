/**
 * Recall seed: source kind, content rendering, lazy once-per-session pre-step
 * injection, and enablement / memory-mode guards.
 *
 * The seed is the only persistent user message this plugin injects, so its
 * `source.kind` must be a producer-owned value (`plugin:<name>`) rather than
 * the retired bare `plugin` kind that dsh v4 session format rejects.
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { createRecall, hasRecallSeed } from '../src/recall.js'
import { PLUGIN_NAME } from '../src/consolidator.js'
import { DEFAULT_SHELF } from '../src/shelf.js'

function makeStatus() {
  const lines = []
  return {
    lines,
    info: (m) => lines.push(['info', m]),
    warn: (m) => lines.push(['warn', m]),
    error: (m) => lines.push(['error', m]),
    count: () => {},
  }
}

function makeConfig(overrides = {}) {
  return {
    enabled: true,
    recall: { enabled: true, preloadRulesTaboos: true, ...overrides.recall },
    ...overrides,
  }
}

function makeAgent(events = []) {
  const log = [...events]
  return {
    session: {
      header: { id: 'session-test', cwd: '/w' },
      snapshotEvents: () => [...log],
      push(event) { log.push(event) },
    },
  }
}

function makeCli(answers = { knowledge: [] }) {
  const queries = []
  return {
    queries,
    async query(jse) {
      queries.push(jse)
      const doc = JSON.parse(jse)
      const key = doc[0] === '$knowledge' ? 'knowledge' : 'statement'
      const queue = answers[key]
      return queue === undefined || queue.length === 0 ? [] : queue.shift()
    },
  }
}

function makeCtx(overrides = {}) {
  const listeners = []
  return {
    listeners,
    on: (event, handler) => listeners.push([event, handler]),
    agents: { list: () => [] },
    ...overrides,
  }
}

function makeDeps(overrides = {}) {
  return {
    ctx: makeCtx(overrides.ctx),
    cli: makeCli(overrides.answers),
    shelf: overrides.shelf ?? DEFAULT_SHELF,
    getConfig: () => makeConfig(overrides.config),
    status: makeStatus(),
    projectFor: async () => 'proj',
    modeOf: overrides.modeOf ?? (() => true),
    ...overrides.deps,
  }
}

function preStepHandler(deps) {
  createRecall(deps)
  const entry = deps.ctx.listeners.find(([event]) => event === 'agent/pre-step')
  assert.ok(entry !== undefined, 'agent/pre-step listener registered')
  return entry[1]
}

async function runPreStep(handler, agent, {
  signal = { aborted: false },
  decision = { kind: 'enter', messages: [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }] },
} = {}) {
  let nextCalls = 0
  const result = await handler({ agent, signal }, async () => {
    nextCalls += 1
    return decision
  })
  return { result, nextCalls }
}

test('recall appends a producer-owned seed on the first pre-step after next()', async () => {
  const deps = makeDeps({
    answers: {
      knowledge: [
        [{ key: 'rule-1', content: { data: 'Always write tests.' } }],
      ],
    },
  })
  const handler = preStepHandler(deps)
  const agent = makeAgent()
  const { result, nextCalls } = await runPreStep(handler, agent)

  assert.equal(nextCalls, 1, 'next() must be called exactly once')
  assert.equal(result.kind, 'enter')
  assert.equal(result.messages.length, 2, 'the upstream decision messages are preserved and the seed appended')
  const message = result.messages[1]
  assert.equal(message.role, 'user')
  assert.equal(message.source.kind, `plugin:${PLUGIN_NAME}`, 'must use producer-owned kind')
  assert.equal(message.source.plugin, PLUGIN_NAME)
  assert.equal(message.source.form, 'recall')
  assert.ok(message.content[0].text.includes('### Rules'))
  assert.ok(message.content[0].text.includes('Always write tests.'))
  assert.equal(deps.status.lines.length, 0, 'no warnings on happy path')
})

test('recall seed is skipped by the collector', async () => {
  const deps = makeDeps({
    answers: {
      knowledge: [
        [{ key: 'rule-1', content: { data: 'No secrets in logs.' } }],
      ],
    },
  })
  const handler = preStepHandler(deps)
  const { result } = await runPreStep(handler, makeAgent())
  const message = result.messages[1]

  const { isLoggableMessage } = await import('../src/collector.js')
  assert.equal(isLoggableMessage({
    type: 'user/message',
    data: { source: message.source, content: message.content },
  }), false)
})

test('recall names the shelf when it is not default', async () => {
  const deps = makeDeps({ shelf: 'work' })
  const handler = preStepHandler(deps)
  const { result } = await runPreStep(handler, makeAgent())

  assert.equal(result.messages.length, 2)
  assert.ok(result.messages[1].content[0].text.includes('Memory lives on the hypatia shelf `work`'))
})

test('recall skips injection when disabled and shelf is default', async () => {
  const deps = makeDeps({ config: { recall: { enabled: false } } })
  const handler = preStepHandler(deps)
  const { result } = await runPreStep(handler, makeAgent())
  assert.equal(result.messages.length, 1)
  assert.equal(deps.cli.queries.length, 0)
})

test('recall skips injection when preloading is off and shelf is default', async () => {
  const deps = makeDeps({ config: { recall: { preloadRulesTaboos: false } } })
  const handler = preStepHandler(deps)
  const { result } = await runPreStep(handler, makeAgent())
  assert.equal(result.messages.length, 1)
  assert.equal(deps.cli.queries.length, 0)
})

test('recall still names the shelf even when preloading is off', async () => {
  const deps = makeDeps({ shelf: 'work', config: { recall: { preloadRulesTaboos: false } } })
  const handler = preStepHandler(deps)
  const { result } = await runPreStep(handler, makeAgent())

  assert.equal(result.messages.length, 2)
  assert.ok(result.messages[1].content[0].text.includes('Memory lives on the hypatia shelf `work`'))
  assert.equal(deps.cli.queries.length, 0, 'preload off means no rules/taboos queries')
})

test('recall renders taboos and keeps rules and taboos in separate sections', async () => {
  const deps = makeDeps({
    answers: {
      knowledge: [
        [{ key: 'rule-1', content: { data: 'Rule one.' } }],
        [{ key: 'taboo-1', content: { data: 'Taboo one.' } }],
      ],
    },
  })
  const handler = preStepHandler(deps)
  const { result } = await runPreStep(handler, makeAgent())

  const text = result.messages[1].content[0].text
  assert.ok(text.includes('### Rules'))
  assert.ok(text.includes('Rule one.'))
  assert.ok(text.includes('### Taboos'))
  assert.ok(text.includes('Taboo one.'))
  assert.ok(text.indexOf('### Rules') < text.indexOf('### Taboos'))
})

test('recall logs query failures as warnings and still returns the upstream decision', async () => {
  const deps = {
    ctx: makeCtx(),
    cli: {
      async query() { throw new Error('hypatia is unreachable') },
    },
    shelf: DEFAULT_SHELF,
    getConfig: () => makeConfig(),
    status: makeStatus(),
    projectFor: async () => 'proj',
  }
  createRecall(deps)
  const handler = deps.ctx.listeners.find(([event]) => event === 'agent/pre-step')[1]
  const { result } = await runPreStep(handler, makeAgent())

  assert.equal(result.messages.length, 1)
  assert.equal(deps.status.lines.length, 2)
  assert.match(deps.status.lines[0][1], /rules preload query failed/)
  assert.match(deps.status.lines[1][1], /taboos preload query failed/)
})

test('a rejected or aborted step passes through without querying', async () => {
  const deps = makeDeps({
    answers: { knowledge: [[{ key: 'rule-1', content: { data: 'x' } }]] },
  })
  const handler = preStepHandler(deps)

  const rejected = await runPreStep(handler, makeAgent(), { decision: { kind: 'reject' } })
  assert.deepEqual(rejected.result, { kind: 'reject' })
  assert.equal(rejected.nextCalls, 1)
  assert.equal(deps.cli.queries.length, 0)

  const aborted = await runPreStep(handler, makeAgent(), { signal: { aborted: true } })
  assert.equal(aborted.result.kind, 'enter')
  assert.equal(aborted.result.messages.length, 1)
  assert.equal(deps.cli.queries.length, 0)
})

test('the seed is injected once per session, and only when mode is on at the first step', async () => {
  let enabled = false
  const deps = makeDeps({
    answers: { knowledge: [[{ key: 'rule-1', content: { data: 'x' } }]] },
    modeOf: () => enabled,
  })
  const handler = preStepHandler(deps)
  const first = makeAgent()

  const offStep = await runPreStep(handler, first)
  assert.equal(offStep.result.messages.length, 1, 'off at the first step skips the seed')
  assert.equal(deps.cli.queries.length, 0)

  enabled = true
  const laterOn = await runPreStep(handler, first)
  assert.equal(laterOn.result.messages.length, 1, 'a later on in the same session does not inject retroactively')

  const second = makeAgent()
  const onStep = await runPreStep(handler, second)
  assert.equal(onStep.result.messages.length, 2, 'a new session whose first step is on gets the seed')
  const again = await runPreStep(handler, second)
  assert.equal(again.result.messages.length, 1, 'only the first step injects')
  assert.equal(deps.cli.queries.length, 2, 'one rules query + one taboos query for the seeded session')
})

test('a session whose log already carries a recall seed is not seeded again after reload/fork', async () => {
  const seeded = {
    role: 'user',
    content: [{ type: 'text', text: 'old seed' }],
    source: { kind: `plugin:${PLUGIN_NAME}`, plugin: PLUGIN_NAME, form: 'recall' },
  }
  const agent = makeAgent([{ type: 'user/message', seq: 1, data: seeded }])
  assert.equal(hasRecallSeed(agent.session), true)
  const deps = makeDeps({
    answers: { knowledge: [[{ key: 'rule-1', content: { data: 'x' } }]] },
  })
  const handler = preStepHandler(deps)
  const { result } = await runPreStep(handler, agent)
  assert.equal(result.messages.length, 1)
  assert.equal(deps.cli.queries.length, 0)
})

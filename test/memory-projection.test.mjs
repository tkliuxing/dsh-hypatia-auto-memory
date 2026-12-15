/**
 * The `hypatiaMemoryMode` session projection: pure fold equivalence with the
 * host tracker, wire view shape, and optional registration behaviour.
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import {
  MEMORY_MODE_PROJECTION_KEY,
  memoryModeProjectionDefinition,
  registerMemoryProjection,
} from '../src/memory-projection.js'
import { MEMORY_MODE_RECORD, modeFromEvents } from '../src/memory-mode.js'

const record = (seq, data) => ({ type: MEMORY_MODE_RECORD, seq, data })

test('the projection definition has the expected key, schemas and default', () => {
  const def = memoryModeProjectionDefinition
  assert.equal(def.key, MEMORY_MODE_PROJECTION_KEY)
  assert.equal(def.key, 'hypatiaMemoryMode')
  assert.equal(def.stateVersion, 1)
  assert.equal(def.stateSchema.parse({ enabled: true }).enabled, true)
  assert.equal(def.wire.viewSchema.parse({ enabled: false }).enabled, false)
  assert.equal(def.wire.summary, true)
  const initial = def.init({}, 0)
  assert.deepEqual(initial, { enabled: true })
  assert.deepEqual(def.wire.view(initial), { enabled: true })
})

test('apply folds valid records only and reuses state for unrelated events', () => {
  const def = memoryModeProjectionDefinition
  const initial = def.init({}, 0)
  const unrelated = def.apply(initial, { type: 'user/message', seq: 0, data: {} })
  assert.equal(unrelated, initial, 'unrelated events return the same reference')

  const off = def.apply(initial, record(1, { enabled: false }))
  assert.deepEqual(off, { enabled: false })
  const invalid = def.apply(off, record(2, { enabled: 'nope' }))
  assert.equal(invalid, off, 'invalid payload leaves the last valid state')
  const invalidNull = def.apply(off, record(3, null))
  assert.equal(invalidNull, off)
  const on = def.apply(off, record(4, { enabled: true }))
  assert.deepEqual(on, { enabled: true })
  assert.deepEqual(def.wire.view(on), { enabled: true })
})

test('the projection fold matches modeFromEvents on mixed timelines', () => {
  const timelines = [
    [],
    [record(1, { enabled: false })],
    [record(1, { enabled: false }), record(2, { enabled: true }), record(3, { enabled: false })],
    [record(1, { enabled: 'bad' }), record(2, null), record(3, { enabled: true })],
    [record(1, { enabled: false }), record(2, { enabled: 0 })],
  ]
  for (const events of timelines) {
    let state = memoryModeProjectionDefinition.init({}, 0)
    for (const event of events) state = memoryModeProjectionDefinition.apply(state, event)
    assert.equal(state.enabled, modeFromEvents(events), `timeline ${JSON.stringify(events)}`)
  }
})

test('registration passes the definition to sessionProjections when present', () => {
  let registered
  const infos = []
  const warnings = []
  const ctx = {
    inject(deps, cb) {
      assert.deepEqual(deps, ['sessionProjections'])
      cb({
        sessionProjections: {
          register(definition) { registered = definition; return Promise.resolve({ dispose: async () => {} }) },
        },
      })
    },
  }
  registerMemoryProjection(ctx, { status: { info: (m) => infos.push(m), warn: (m) => warnings.push(m) } })
  assert.equal(registered, memoryModeProjectionDefinition)
  assert.deepEqual(warnings, [])
})

test('a missing service or a refused registration only warns, never throws', async () => {
  // Service absent: inject simply never runs the callback.
  let called = false
  const absent = { inject(_deps, _cb) {} }
  registerMemoryProjection(absent, { status: { info: () => {}, warn: () => { called = true } } })
  assert.equal(called, false)

  const warnings = []
  const throwing = {
    inject(_deps, cb) {
      cb({ sessionProjections: { register() { throw new Error('refused') } } })
    },
  }
  registerMemoryProjection(throwing, { status: { info: () => {}, warn: (m) => warnings.push(m) } })
  assert.match(warnings[0], /hypatiaMemoryMode failed to register: Error: refused/)

  const rejectWarnings = []
  const rejecting = {
    inject(_deps, cb) {
      cb({ sessionProjections: { register() { return Promise.reject(new Error('async-refused')) } } })
    },
  }
  registerMemoryProjection(rejecting, { status: { info: () => {}, warn: (m) => rejectWarnings.push(m) } })
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.match(rejectWarnings[0], /async-refused/)
})

/**
 * Session memory mode: the durable record fold, loggable ranges and the host
 * cache/observer. Pure unit coverage — no host process needed.
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import {
  MEMORY_MODE_RECORD,
  createMemoryMode,
  freshChildInheritedMode,
  isFreshSubagentSession,
  isValidModeData,
  lastModeRecord,
  loggableRanges,
  modeFromEvents,
} from '../src/memory-mode.js'

const record = (seq, data) => ({ type: MEMORY_MODE_RECORD, seq, data })
const someEvent = (type, seq) => ({ type, seq, data: {} })

test('record validation accepts only a boolean enabled field', () => {
  assert.equal(isValidModeData({ enabled: true }), true)
  assert.equal(isValidModeData({ enabled: false, extra: 'ignored' }), true)
  assert.equal(isValidModeData({ enabled: 'off' }), false)
  assert.equal(isValidModeData({}), false)
  assert.equal(isValidModeData(null), false)
  assert.equal(isValidModeData([]), false)
})

test('modeFromEvents defaults to on and takes the last valid record', () => {
  assert.equal(modeFromEvents([]), true)
  assert.equal(modeFromEvents([], false), false)
  const events = [
    record(1, { enabled: false }),
    someEvent('user/message', 2),
    record(3, { enabled: true }),
    record(4, { enabled: 'broken' }),
    record(5, null),
  ]
  assert.equal(modeFromEvents(events), true, 'invalid later records are ignored, not treated as reset/off')
  assert.equal(lastModeRecord(events)?.seq, 3)
})

test('loggableRanges keeps the on intersections of a timeline', () => {
  // [msg A] [off@10] [msg B] [msg C] [on@20] [msg D]  →  A, then D onward.
  const events = [
    someEvent('user/message', 5),
    record(10, { enabled: false }),
    someEvent('assistant/message', 11),
    someEvent('assistant/message', 12),
    record(20, { enabled: true }),
    someEvent('user/message', 21),
  ]
  assert.deepEqual(loggableRanges(events, 0, 30), [[0, 10], [20, 30]])
  assert.deepEqual(loggableRanges(events, 10, 30), [[20, 30]], 'starting in the middle of off')
  assert.deepEqual(loggableRanges(events, 11, 19), [], 'wholly off range yields no ranges')
  assert.deepEqual(loggableRanges(events, 6, 9), [[6, 9]], 'a range closed before the off record is still on')
})

test('loggableRanges handles a record before the window and repeated flips', () => {
  const events = [
    record(2, { enabled: false }),
    record(8, { enabled: true }),
    record(12, { enabled: false }),
    record(16, { enabled: true }),
    record(19, { enabled: false }),
  ]
  assert.deepEqual(loggableRanges(events, 5, 25), [[8, 12], [16, 19]])
  assert.deepEqual(loggableRanges(events, 0, 25), [[0, 2], [8, 12], [16, 19]])
  assert.deepEqual(loggableRanges(events, 20, 25), [])
})

test('loggableRanges ignores invalid records and empty spans', () => {
  const events = [
    record(3, { enabled: false }),
    record(4, { enabled: 'nope' }),
    record(5, { enabled: true }),
    record(9, { enabled: true }),
  ]
  assert.deepEqual(loggableRanges(events, 2, 8), [[2, 3], [5, 8]])
  assert.deepEqual(loggableRanges(events, 5, 5), [])
  assert.deepEqual(loggableRanges(events, 8, 5), [])
  assert.deepEqual(loggableRanges(undefined, 0, 5), [[0, 5]])
})

function fakeSession(events = [], header = {}) {
  const log = [...events]
  return {
    header: { id: 's', ...header },
    inheritedEventCount: 0,
    get seq() { return log.length === 0 ? 0 : Math.max(...log.map((event) => event.seq)) + 1 },
    snapshotEvents: () => [...log],
    push(event) { log.push(event) },
  }
}

test('createMemoryMode scans lazily, observes records and forgets disposed sessions', () => {
  const session = fakeSession([someEvent('user/message', 1)])
  const tracker = createMemoryMode()
  assert.equal(tracker.modeOf(session), true, 'default on')
  assert.equal(tracker.explicitModeOf(session), undefined, 'default is not an explicit record')

  session.push(record(2, { enabled: false }))
  tracker.observe(session, session.snapshotEvents().at(-1))
  assert.equal(tracker.modeOf(session), false)
  assert.equal(tracker.explicitModeOf(session), false)

  tracker.observe(session, record(3, { enabled: 'bad' }))
  assert.equal(tracker.modeOf(session), false, 'invalid record does not overwrite the last valid one')

  session.push(record(4, { enabled: true }))
  tracker.observe(session, session.snapshotEvents().at(-1))
  assert.equal(tracker.modeOf(session), true)
  tracker.forget(session)
  session.push(record(5, { enabled: false }))
  assert.equal(tracker.modeOf(session), false, 'after forget the log is re-scanned and sees the unseen record')

  const fresh = fakeSession()
  assert.equal(tracker.modeOf(fresh), true, 'a new session with no record starts on')
})

test('a session with a corrupt record falls back to the default, not a guessed value', () => {
  const session = fakeSession([record(1, { enabled: 'off' })])
  const tracker = createMemoryMode()
  assert.equal(tracker.modeOf(session), true)
  assert.equal(tracker.explicitModeOf(session), undefined)
})

test('fresh spawned subagents inherit the parent mode; explicit own records win', () => {
  const parent = fakeSession([record(1, { enabled: false })], { id: 'parent' })
  const child = fakeSession([], { id: 'child', origin: 'subagent', parentSession: 'parent' })
  const live = new Map([['parent', parent], ['child', child]])
  const tracker = createMemoryMode({ resolveSession: (id) => live.get(id) })

  assert.equal(tracker.modeOf(child), false, 'child follows the off parent')
  assert.equal(tracker.explicitModeOf(child), undefined)

  const childOwn = fakeSession([record(1, { enabled: true })], { id: 'child2', origin: 'subagent', parentSession: 'parent' })
  assert.equal(tracker.modeOf(childOwn), true, 'an explicit child record overrides the parent')

  const parentOn = fakeSession([], { id: 'p2' })
  const childOfOn = fakeSession([], { id: 'c2', origin: 'subagent', parentSession: 'p2' })
  live.set('p2', parentOn)
  live.set('c2', childOfOn)
  assert.equal(tracker.modeOf(childOfOn), true)
})

test('a seeded fork keeps its inherited record rather than looking up the parent', () => {
  const child = fakeSession([record(2, { enabled: false })], {
    id: 'fork', origin: 'subagent', parentSession: 'missing', isSeeded: true,
  })
  child.inheritedEventCount = 3
  const tracker = createMemoryMode({ resolveSession: () => undefined })
  assert.equal(tracker.modeOf(child), false)
  assert.equal(isFreshSubagentSession(child), false)
})

test('only a fresh spawned subagent session is marked for an inherited record', () => {
  assert.equal(isFreshSubagentSession(fakeSession([], { origin: 'subagent', parentSession: 'p' })), true)
  const seeded = fakeSession([], { origin: 'subagent', parentSession: 'p', isSeeded: true })
  assert.equal(isFreshSubagentSession(seeded), false)
  assert.equal(isFreshSubagentSession(fakeSession([])), false)
  const ordinaryFork = fakeSession([], { parentSession: 'p' })
  ordinaryFork.inheritedEventCount = 4
  assert.equal(isFreshSubagentSession(ordinaryFork), false)
})

test('a fresh spawn persists a snapshot of the parent mode; seeded forks and missing parents persist nothing', () => {
  const parent = fakeSession([record(1, { enabled: false })], { id: 'parent' })
  const tracker = createMemoryMode({ resolveSession: () => parent })
  const child = fakeSession([], { id: 'child', origin: 'subagent', parentSession: 'parent' })
  assert.equal(freshChildInheritedMode(child, parent, tracker.modeOf), false)
  const parentOn = fakeSession([], { id: 'parent-on' })
  assert.equal(freshChildInheritedMode(child, parentOn, tracker.modeOf), true)
  const seeded = fakeSession([], { id: 'fork', origin: 'subagent', parentSession: 'parent', isSeeded: true })
  seeded.inheritedEventCount = 2
  assert.equal(freshChildInheritedMode(seeded, parent, tracker.modeOf), undefined)
  assert.equal(freshChildInheritedMode(child, undefined, tracker.modeOf), undefined)
})

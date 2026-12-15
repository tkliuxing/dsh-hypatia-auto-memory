/**
 * `/memory` command: argument parsing, idempotent writes, user-facing results
 * and the registration contract.
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import {
  MEMORY_COMMAND,
  MEMORY_COMMAND_DESCRIPTION,
  MEMORY_DEFINITION_ID,
  MEMORY_USAGE_TEXT,
  memoryCommandResult,
  parseMemoryCommandInput,
  registerMemoryCommand,
  setMemoryMode,
} from '../src/memory-command.js'
import { createMemoryMode, MEMORY_MODE_RECORD } from '../src/memory-mode.js'

function makeHarness() {
  const events = []
  const session = {
    header: { id: 's1' },
    snapshotEvents: () => [...events],
    push(event) { events.push(event) },
  }
  const tracker = createMemoryMode()
  const appends = []
  const appendRecord = (target, enabled) => {
    appends.push(enabled)
    const event = { type: MEMORY_MODE_RECORD, seq: events.length, data: { enabled } }
    events.push(event)
    tracker.observe(target, event)
  }
  const run = (rawInput) => memoryCommandResult({
    session, rawInput, modeOf: tracker.modeOf, appendRecord,
  })
  return { session, events, tracker, appends, appendRecord, run }
}

test('the parser accepts on/off/status and rejects anything else', () => {
  assert.deepEqual(parseMemoryCommandInput(''), { ok: true, action: 'status' })
  assert.deepEqual(parseMemoryCommandInput('  status '), { ok: true, action: 'status' })
  assert.deepEqual(parseMemoryCommandInput(' on'), { ok: true, action: 'on' })
  assert.deepEqual(parseMemoryCommandInput('OFF\n'), { ok: true, action: 'off' })
  assert.deepEqual(parseMemoryCommandInput('maybe'), { ok: false, text: MEMORY_USAGE_TEXT })
  assert.deepEqual(parseMemoryCommandInput(undefined), { ok: true, action: 'status' })
})

test('/memory status reports the default on and the explicit values', () => {
  const h = makeHarness()
  const first = h.run('')
  assert.equal(first.kind, 'success')
  assert.match(first.text, /开启（on）/)
  assert.equal(h.appends.length, 0)

  h.run('off')
  assert.match(h.run('status').text, /关闭（off）/)
  h.run('on')
  assert.match(h.run().text, /开启（on）/)
})

test('/memory off and on append absolute records and the last one wins', () => {
  const h = makeHarness()
  const off = h.run('off')
  assert.equal(off.kind, 'success')
  assert.match(off.text, /已关闭记忆/)
  assert.deepEqual(h.appends, [false])
  assert.equal(h.tracker.modeOf(h.session), false)
  assert.deepEqual(h.events.at(-1), { type: MEMORY_MODE_RECORD, seq: 0, data: { enabled: false } })

  const on = h.run('on')
  assert.equal(on.kind, 'success')
  assert.match(on.text, /已开启记忆/)
  assert.deepEqual(h.appends, [false, true])
  assert.equal(h.tracker.modeOf(h.session), true)
})

test('setting the current value is a no-op and appends no duplicate record', () => {
  const h = makeHarness()
  // Default is already on.
  const alreadyOn = h.run('on')
  assert.equal(alreadyOn.kind, 'success')
  assert.match(alreadyOn.text, /已经是开启状态/)
  assert.deepEqual(h.appends, [])

  h.run('off')
  const alreadyOff = h.run('off')
  assert.equal(alreadyOff.kind, 'success')
  assert.match(alreadyOff.text, /已经是关闭状态/)
  assert.deepEqual(h.appends, [false], 'the repeated off did not append a second record')
})

test('setMemoryMode is idempotent and returns whether it changed the session', () => {
  const h = makeHarness()
  assert.deepEqual(setMemoryMode(h.session, true, { modeOf: h.tracker.modeOf, appendRecord: h.appendRecord }), { changed: false, enabled: true })
  assert.deepEqual(setMemoryMode(h.session, false, { modeOf: h.tracker.modeOf, appendRecord: h.appendRecord }), { changed: true, enabled: false })
  assert.deepEqual(setMemoryMode(h.session, false, { modeOf: h.tracker.modeOf, appendRecord: h.appendRecord }), { changed: false, enabled: false })
  assert.deepEqual(h.appends, [false])
})

test('an invalid argument is an error and writes nothing', () => {
  const h = makeHarness()
  const result = h.run('purge')
  assert.equal(result.kind, 'error')
  assert.equal(result.text, MEMORY_USAGE_TEXT)
  assert.deepEqual(h.appends, [])
  assert.equal(h.events.length, 0)
})

test('registerMemoryCommand pins identity, hint and handler path', async () => {
  const h = makeHarness()
  let definition
  const effects = []
  const infos = []
  const ctx = {
    effect(fn, label) { effects.push(label); fn() },
    commands: { register(def) { definition = def; return () => {} } },
  }
  registerMemoryCommand(ctx, {
    modeOf: h.tracker.modeOf,
    appendRecord: h.appendRecord,
    status: { info: (m) => infos.push(m), warn: () => {}, error: () => {} },
  })

  assert.equal(definition.name, MEMORY_COMMAND)
  assert.equal(definition.name, 'memory')
  assert.equal(definition.definitionId, MEMORY_DEFINITION_ID)
  assert.equal(definition.description, MEMORY_COMMAND_DESCRIPTION)
  assert.deepEqual(definition.input, { hint: '[on|off|status]' })

  const ok = await definition.handler({ agent: { session: h.session }, rawInput: ' off ' })
  assert.equal(ok.kind, 'success')
  assert.match(ok.text, /已关闭记忆/)
  assert.deepEqual(h.appends, [false])

  const missing = await definition.handler({ rawInput: 'off' })
  assert.equal(missing.kind, 'error')
  assert.match(missing.text, /no session/)
  assert.equal(effects.length, 1)
  assert.match(infos[0], /command registered: \/memory/)
})

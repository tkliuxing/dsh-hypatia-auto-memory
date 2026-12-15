/**
 * Client-side `/memory on|off` execution helper used by the composer chip,
 * plus locale-key parity for the chip copy.
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { executeMemoryModeCommand } from '../src/client/memory-mode-command.ts'
import { en, zh } from '../src/client/locales.ts'

test('sends /memory on or /memory off for the right session and succeeds on a success result', async () => {
  const calls = []
  const commands = {
    async execute(sessionId, line, attachments) {
      calls.push({ sessionId, line, attachments })
      return { ok: true, value: { kind: 'success', text: 'ok' } }
    },
  }
  assert.equal(await executeMemoryModeCommand(commands, 's1', false), null)
  assert.equal(await executeMemoryModeCommand(commands, 's2', true), null)
  assert.deepEqual(calls, [
    { sessionId: 's1', line: '/memory off', attachments: [] },
    { sessionId: 's2', line: '/memory on', attachments: [] },
  ])
})

test('accepts the real remote CommandExecution wrapper { commandId, result }', async () => {
  const commands = {
    async execute(sessionId, line) {
      return { ok: true, value: { commandId: 'cmd-1', result: { kind: 'success', text: 'done' } } }
    },
  }
  assert.equal(await executeMemoryModeCommand(commands, 's1', false), null)

  const refusal = {
    async execute() {
      return { ok: true, value: { commandId: 'cmd-2', result: { kind: 'error', text: 'no session' } } }
    },
  }
  assert.equal(await executeMemoryModeCommand(refusal, 's1', false), 'no session')
})

test('missing remote.commands returns the fallback and never throws', async () => {
  assert.equal(await executeMemoryModeCommand(undefined, 's1', false, '切换失败'), '切换失败')
  assert.equal(await executeMemoryModeCommand({}, 's1', false, 'fallback'), 'fallback')
})

test('a Remote failure includes the code; a command refusal returns its text', async () => {
  const remoteFailure = {
    async execute() { return { ok: false, error: { message: 'not allowed', code: 'forbidden' } } },
  }
  assert.equal(await executeMemoryModeCommand(remoteFailure, 's1', false), 'not allowed (forbidden)')

  const refusal = {
    async execute() { return { ok: true, value: { kind: 'error', text: 'no session' } } },
  }
  assert.equal(await executeMemoryModeCommand(refusal, 's1', false), 'no session')

  const silentRefusal = {
    async execute() { return { ok: true, value: { kind: 'error' } } },
  }
  assert.equal(await executeMemoryModeCommand(silentRefusal, 's1', false, 'fallback'), 'fallback')

  const missingValue = {
    async execute() { return { ok: true } },
  }
  assert.match(await executeMemoryModeCommand(missingValue, 's1', true), /unknown command: \/memory on/)
})

test('a thrown executor error becomes the chip error string', async () => {
  const throwing = { async execute() { throw new Error('socket closed') } }
  assert.equal(await executeMemoryModeCommand(throwing, 's1', false), 'socket closed')
  const throwingNonError = { async execute() { throw 'boom' } }
  assert.equal(await executeMemoryModeCommand(throwingNonError, 's1', false), 'boom')
})

test('zh and en carry every chip key with the same key set', () => {
  for (const key of ['memoryChipOn', 'memoryChipOff', 'memoryChipOnAria', 'memoryChipOffAria', 'memoryChipTitle', 'memoryChipError']) {
    assert.equal(typeof zh[key], 'string', `zh missing ${key}`)
    assert.equal(typeof en[key], 'string', `en missing ${key}`)
    assert.notEqual(zh[key].trim(), '', `zh ${key} empty`)
    assert.notEqual(en[key].trim(), '', `en ${key} empty`)
  }
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort(), 'both dictionaries carry the same keys')
})

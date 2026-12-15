/**
 * Seat selection for the settings card: the official keyed `plugins.bundle.config`
 * seat on the sidebar Plugins page. The old Settings-tab fallback is gone: the
 * package that declared `settings.plugins.tab` stopped being published after the
 * 0.2.2 line, below this package's dsh floor.
 *
 * The registry is faked at the seam the module actually uses — `register`
 * throws for an undeclared seat and emits `slots/changed` synchronously from
 * inside both register and dispose.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  BUNDLE_CONFIG_SEAT,
  installPluginCard,
} from '../src/client/plugin-card-seat.ts'

const BUNDLE = 'dsh-hypatia-auto-memory'
const ID = 'hypatia-auto-memory'

test('the official seat key is the bundle package name the manifest declares', async () => {
  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  const source = await readFile(new URL('../src/client/index.tsx', import.meta.url), 'utf8')
  const declared = /BUNDLE_NAME\s*=\s*['"]([^'"]+)['"]/.exec(source)
  assert.equal(declared?.[1], manifest.name, 'the keyed seat must name the bundle as npm installs it')
})

/**
 * A slot registry with the behaviours the module depends on.
 * @param declaredSeats - seats declared before the card is installed.
 */
function fakeHost(declaredSeats = []) {
  const declared = new Set(declaredSeats)
  const entries = new Map()
  const listeners = new Set()
  const emit = (key) => { for (const listener of [...listeners]) listener(key) }
  const idOf = (options) => `${options.name}\u0000${options.key ?? options.id ?? ''}`

  const slots = {
    register(options, component) {
      if (!declared.has(options.name)) throw new Error(`slot "${options.name}" is not declared`)
      const id = idOf(options)
      if (entries.has(id)) throw new Error(`slot "${options.name}" already has an entry for key "${options.key}"`)
      let live = true
      const dispose = () => {
        if (!live) return
        live = false
        entries.delete(id)
        emit(options.name)
      }
      entries.set(id, { options, component, dispose })
      emit(options.name)
      return dispose
    },
  }

  return {
    slots,
    host: {
      slots,
      on(event, listener) {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
    },
    /** Declare a seat and notify watchers, as the mounting Plugins page does. */
    declare(seat) {
      declared.add(seat)
      emit(seat)
    },
    liveSeats: () => [...entries.values()].map((entry) => entry.options.name),
    liveKeys: () => [...entries.values()].map((entry) => entry.options.key ?? entry.options.id),
    listenerCount: () => listeners.size,
  }
}

/** The seat contribution the browser half hands the installer. */
function makeSeats(registry, refused) {
  return {
    official: () => registry.register({ name: BUNDLE_CONFIG_SEAT, key: BUNDLE, locale: ID }, 'card'),
    ...refused === undefined ? {} : { onRefused: (seat) => refused.push(seat) },
  }
}

test('the card takes the official keyed seat when it is declared', () => {
  const fake = fakeHost([BUNDLE_CONFIG_SEAT])
  const stop = installPluginCard(fake.host, makeSeats(fake.slots))

  assert.deepEqual(fake.liveSeats(), [BUNDLE_CONFIG_SEAT], 'the card took the bundle page seat')
  assert.deepEqual(fake.liveKeys(), [BUNDLE], 'keyed by the bundle package name')
  stop()
  assert.deepEqual(fake.liveSeats(), [])
})

test('an undeclared seat is refused once and retried when the seat arrives', () => {
  const fake = fakeHost()
  const refused = []
  const stop = installPluginCard(fake.host, makeSeats(fake.slots, refused))

  assert.deepEqual(fake.liveSeats(), [], 'nothing is registered before the seat is declared')
  assert.deepEqual(refused, [BUNDLE_CONFIG_SEAT], 'the refusal is reported once')
  fake.declare(BUNDLE_CONFIG_SEAT)
  assert.deepEqual(fake.liveSeats(), [BUNDLE_CONFIG_SEAT])
  assert.deepEqual(refused, [BUNDLE_CONFIG_SEAT], 'successful retry does not report again')
  stop()
})

test('disposing removes the card and the watch', () => {
  const fake = fakeHost([BUNDLE_CONFIG_SEAT])
  const stop = installPluginCard(fake.host, makeSeats(fake.slots))
  assert.equal(fake.listenerCount(), 1)

  stop()

  assert.deepEqual(fake.liveSeats(), [])
  assert.equal(fake.listenerCount(), 0, 'the change listener is gone')
  fake.declare(BUNDLE_CONFIG_SEAT)
  assert.deepEqual(fake.liveSeats(), [], 'a late change must not resurrect the card')
})

test('a host without a change event still seats the card once', () => {
  const fake = fakeHost([BUNDLE_CONFIG_SEAT])
  const stop = installPluginCard({ slots: fake.slots }, makeSeats(fake.slots))
  assert.deepEqual(fake.liveSeats(), [BUNDLE_CONFIG_SEAT])
  stop()
  assert.deepEqual(fake.liveSeats(), [])
})

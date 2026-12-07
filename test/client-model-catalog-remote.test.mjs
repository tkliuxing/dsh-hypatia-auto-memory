/**
 * The dual-seat model-directory read.
 *
 * dsh moved the model directory from the `session` Remote to the `models`
 * Remote in 0.2.3-alpha.4, and the release line (`0.2.2-rc.5`) still has only
 * the old method. Publishing a plugin that calls one of them is how the
 * configuration card ended up unable to list models on one channel: the alpha
 * card showed "Unable to load available models." while the release card worked
 * (issue #14). These cases pin the preference order, both fallbacks, and the
 * failures that must stay visible as the card's error state.
 *
 * The `models` namespace is also conditional upstream — the Host mounts it only
 * while its own LLM services exist — so "absent" is a normal state, not a bug.
 */

import assert from 'node:assert/strict'
import test from 'node:test'
import { loadModelDirectory } from '../src/client/model-catalog-remote.ts'

const GROUPS = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    models: [{ id: 'deepseek-flash', name: 'DeepSeek Flash' }],
  },
]

/** A response shaped like the Host's `RemoteResult` success branch. */
function success(overrides = {}) {
  return { ok: true, value: { groups: GROUPS, failures: [], default: {}, ...overrides } }
}

/** One fake namespace that records how it was called. */
function rail(method, respond) {
  const calls = []
  const namespace = {
    [method]() {
      calls.push({ self: this, args: [...arguments] })
      return Promise.resolve(respond())
    },
  }
  return { namespace, calls }
}

test('prefers models.catalog and leaves the session seat untouched', async () => {
  const models = rail('catalog', () => success())
  const session = rail('modelCatalog', () => success({ groups: [] }))

  const catalog = await loadModelDirectory({ models: models.namespace, session: session.namespace })

  assert.deepEqual(catalog.groups, GROUPS)
  assert.equal(catalog.partial, false)
  assert.equal(models.calls.length, 1)
  assert.equal(session.calls.length, 0)
})

test('calls the namespace as the receiver, not detached', async () => {
  const models = rail('catalog', () => success())

  await loadModelDirectory({ models: models.namespace })

  assert.equal(models.calls[0].self, models.namespace)
})

test('falls back to session.modelCatalog when the Host has no models namespace', async () => {
  const session = rail('modelCatalog', () => success())

  const catalog = await loadModelDirectory({ session: session.namespace })

  assert.deepEqual(catalog.groups, GROUPS)
  assert.equal(session.calls.length, 1)
})

test('falls back when a models namespace exists without the catalog method', async () => {
  const session = rail('modelCatalog', () => success())

  const catalog = await loadModelDirectory({ models: {}, session: session.namespace })

  assert.deepEqual(catalog.groups, GROUPS)
  assert.equal(session.calls.length, 1)
})

test('reports a Host that serves no model directory at all', async () => {
  await assert.rejects(
    () => loadModelDirectory({ models: {}, session: {} }),
    /neither models\.catalog nor session\.modelCatalog/,
  )
  await assert.rejects(() => loadModelDirectory({}), /neither models\.catalog nor session\.modelCatalog/)
})

test('surfaces a Host failure with its code, on either seat', async () => {
  const failure = { ok: false, error: { code: 'models/provider-credentials-unavailable', message: 'no credentials' } }

  await assert.rejects(
    () => loadModelDirectory({ models: rail('catalog', () => failure).namespace }),
    /^Error: models\/provider-credentials-unavailable: no credentials$/,
  )
  await assert.rejects(
    () => loadModelDirectory({ session: rail('modelCatalog', () => failure).namespace }),
    /^Error: models\/provider-credentials-unavailable: no credentials$/,
  )
})

test('refuses a success response that carries no provider groups', async () => {
  // A different `catalog()` method on some other `models` namespace: an empty
  // picker would be a lie about the Host, an error is not.
  await assert.rejects(
    () => loadModelDirectory({ models: rail('catalog', () => ({ ok: true, value: {} })).namespace }),
    /no provider groups/,
  )
  await assert.rejects(
    () => loadModelDirectory({ models: rail('catalog', () => ({ ok: true })).namespace }),
    /no provider groups/,
  )
})

test('flags a partial catalog and drops groups the projections cannot read', async () => {
  const models = rail('catalog', () => success({
    groups: [
      ...GROUPS,
      { name: 'No id' },
      { id: 'broken', models: [] },
      { id: 'nolist', name: 'No model list', models: 'nope' },
      null,
    ],
    failures: [{ id: 'openai', name: 'OpenAI', message: 'timed out' }],
  }))

  const catalog = await loadModelDirectory({ models: models.namespace })

  assert.deepEqual(catalog.groups, GROUPS)
  assert.equal(catalog.partial, true)
})

test('treats a missing failures list as a complete catalog', async () => {
  const models = rail('catalog', () => ({ ok: true, value: { groups: GROUPS } }))

  const catalog = await loadModelDirectory({ models: models.namespace })

  assert.equal(catalog.partial, false)
})

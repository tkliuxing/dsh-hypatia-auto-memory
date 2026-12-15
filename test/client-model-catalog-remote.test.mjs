/**
 * The single-rail model-directory read.
 *
 * Supported dsh versions serve the deployment model directory from the
 * `models` Remote's `catalog()` method; the pre-0.2.3 `session.modelCatalog`
 * rail was removed with the old floor. The `models` namespace is conditional
 * upstream — the Host mounts it only while its own LLM services exist — so
 * "absent" is a normal state that surfaces as the card's error, not a crash.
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
function rail(respond) {
  const calls = []
  const namespace = {
    catalog() {
      calls.push({ self: this, args: [...arguments] })
      return Promise.resolve(respond())
    },
  }
  return { namespace, calls }
}

test('calls models.catalog as the namespace receiver, not detached', async () => {
  const models = rail(() => success())

  const catalog = await loadModelDirectory({ models: models.namespace })

  assert.deepEqual(catalog.groups, GROUPS)
  assert.equal(catalog.partial, false)
  assert.equal(models.calls.length, 1)
  assert.equal(models.calls[0].self, models.namespace)
})

test('reports a Host that exposes no models namespace or catalog method', async () => {
  await assert.rejects(() => loadModelDirectory({}), /exposes no models\.catalog/)
  await assert.rejects(() => loadModelDirectory({ models: {} }), /exposes no models\.catalog/)
  await assert.rejects(() => loadModelDirectory({ models: { catalog: 'not a function' } }), /exposes no models\.catalog/)
})

test('surfaces a Host failure with its code', async () => {
  const failure = { ok: false, error: { code: 'models/provider-credentials-unavailable', message: 'no credentials' } }

  await assert.rejects(
    () => loadModelDirectory({ models: rail(() => failure).namespace }),
    /^Error: models\/provider-credentials-unavailable: no credentials$/,
  )
})

test('refuses a success response that carries no provider groups', async () => {
  // A different `catalog()` method on some other `models` namespace: an empty
  // picker would be a lie about the Host, an error is not.
  await assert.rejects(
    () => loadModelDirectory({ models: rail(() => ({ ok: true, value: { groups: 'nope' } })).namespace }),
    /no provider groups/,
  )
  await assert.rejects(
    () => loadModelDirectory({ models: rail(() => ({ ok: true })).namespace }),
    /no provider groups/,
  )
})

test('flags a partial catalog and drops groups the projections cannot read', async () => {
  const models = rail(() => success({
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
  const models = rail(() => ({ ok: true, value: { groups: GROUPS } }))

  const catalog = await loadModelDirectory({ models: models.namespace })

  assert.equal(catalog.partial, false)
})

/**
 * The Host read that lists models for the consolidation settings card.
 *
 * Supported dsh versions (>= 0.2.3-alpha.4) serve the deployment model
 * directory from the `models` Remote's `catalog()` method. The `models`
 * namespace is conditional — the Host mounts it only while its own `llm` and
 * `agentDefaultModel` services exist — so a healthy deployment without an LLM
 * has no `remote.models` at all. That is a normal state the card reports as
 * "no model directory", not a version compatibility branch: there is no
 * second rail to fall back to.
 *
 * Each Remote namespace is installed as its own traced service
 * (`remote.<namespace>`) by the Host's client assembly, at whatever point the
 * Host advertises it, so the namespace is looked up per call through `ctx.get`
 * rather than captured when this plugin applies or declared in `inject`
 * (which would park this plugin on a Host without an LLM forever).
 *
 * The response is still validated as unverified wire data rather than
 * asserted into the projection types.
 */

import type { CatalogProviderGroup, ConsolidationModelCatalog } from './consolidation-models'

/** The `models` Remote method that serves the deployment model directory. */
export interface ModelDirectoryRail {
  /** `models/catalog` on all supported dsh versions (>= 0.2.3-alpha.4). */
  readonly catalog?: () => Promise<unknown>
}

/** The Remote namespace this read draws on. */
export interface ModelDirectoryRemotes {
  /** `remote.models`; absent on a healthy Host without an LLM. */
  readonly models?: ModelDirectoryRail
}

/**
 * Load the Host model directory through the `models` Remote.
 *
 * @param remotes - The namespaces available to this client, as services.
 * @returns The catalog projection the settings card consumes.
 * @throws Error when the Host exposes no `models.catalog`, or the Host reports
 *   a failure — either way the card shows its error state with the reason.
 */
export async function loadModelDirectory(
  remotes: ModelDirectoryRemotes,
): Promise<ConsolidationModelCatalog> {
  const models = remotes.models
  const catalog = models?.catalog
  if (typeof catalog !== 'function') {
    throw new Error('model catalog: this Host exposes no models.catalog (it may have no LLM configured)')
  }
  return readCatalogResponse(await catalog.call(models))
}

/**
 * Fold one Remote response into the catalog projection.
 *
 * The envelope is what can go wrong when the resolved namespace is not the one
 * expected — an `ok: true` without `groups` is a different `catalog()` method,
 * not an empty directory, and saying so beats rendering an empty picker.
 */
function readCatalogResponse(response: unknown): ConsolidationModelCatalog {
  const result = response as {
    readonly ok?: unknown
    readonly value?: { readonly groups?: unknown; readonly failures?: unknown }
    readonly error?: { readonly code?: unknown; readonly message?: unknown }
  } | undefined
  if (result?.ok !== true) {
    const code = typeof result?.error?.code === 'string' ? result.error.code : 'model-catalog/failed'
    const message = typeof result?.error?.message === 'string'
      ? result.error.message
      : 'the Host returned no model catalog'
    throw new Error(`${code}: ${message}`)
  }
  const groups = result.value?.groups
  if (!Array.isArray(groups)) {
    throw new Error('model catalog: the Host returned no provider groups')
  }
  return {
    groups: groups.filter(isProviderGroup) as readonly CatalogProviderGroup[],
    partial: Array.isArray(result.value?.failures) && result.value.failures.length > 0,
  }
}

/**
 * Whether one entry is a provider group the projections can read.
 *
 * Deliberately shallow: the model entries are display data that the card
 * tolerates, while a group without an id or a models array would produce
 * candidates keyed on `undefined`.
 */
function isProviderGroup(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false
  const group = value as { readonly id?: unknown; readonly name?: unknown; readonly models?: unknown }
  return typeof group.id === 'string'
    && typeof group.name === 'string'
    && Array.isArray(group.models)
}

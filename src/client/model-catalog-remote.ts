/**
 * The one Host read that has to work on both sides of an upstream move.
 *
 * dsh 0.2.3-alpha.4 (commit `ec439093b5`, "move deployment model discovery into
 * the models remote") took `modelCatalog` off the `session` Remote and served
 * the same directory from the `models` Remote instead. `0.2.2-rc.5` — the
 * `latest`/`next` line — still has only the `session` method, so a plugin that
 * simply switched would fix the alpha channel and break the release channel.
 * This module resolves whichever one the Host actually advertises.
 *
 * Three facts shape the resolution:
 *
 * - The `models` namespace is CONDITIONAL. The Host mounts it only while its own
 *   `llm` and `agentDefaultModel` services are present, so it can be absent on
 *   a healthy 0.2.3-alpha.4 too. Feature-detecting the method beats detecting a
 *   version, and it is the only thing that stays true across both lines.
 * - Each Remote namespace is installed as its own traced service
 *   (`remote.<namespace>`) by the Host's client assembly, at whatever point the
 *   Host advertises it. The namespace is therefore looked up per call rather
 *   than captured when this plugin applies.
 * - The lookup uses `ctx.get`, which reads a service without declaring an
 *   inject requirement. Declaring `remote.models` in `inject` would leave the
 *   plugin waiting forever on a 0.2.2-rc.5 Host, which has no such namespace
 *   and never will.
 *
 * Both shapes are structurally identical for every field the card reads
 * (`groups[].{id,name,models[].{id,name,reasoning.efforts,defaultEffort}}` and
 * `failures[]`); 0.2.3-alpha.4 only adds an optional `badge` to the model
 * entries. The response is still validated as unverified wire data rather than
 * asserted into the projection types.
 */

import type { CatalogProviderGroup, ConsolidationModelCatalog } from './consolidation-models'

/**
 * One Remote namespace that may serve the model directory.
 *
 * `catalog` is the 0.2.3-alpha.4-and-later method on the `models` namespace;
 * `modelCatalog` is the ≤ 0.2.2-rc.5 method on `session`. Both are declared
 * optional because a resolved namespace is only known to be *some* Remote.
 */
export interface ModelDirectoryRail {
  /** `models/catalog` on dsh ≥ 0.2.3-alpha.4. */
  readonly catalog?: () => Promise<unknown>
  /** `session/modelCatalog` on dsh ≤ 0.2.2-rc.5. */
  readonly modelCatalog?: () => Promise<unknown>
}

/** The Remote namespaces this read may draw on, each when the Host has it. */
export interface ModelDirectoryRemotes {
  /** `remote.models`; absent before 0.2.3-alpha.4 and on a Host without an LLM. */
  readonly models?: ModelDirectoryRail
  /** `remote.session`; present on every supported Host. */
  readonly session?: ModelDirectoryRail
}

/**
 * Load the Host model directory through whichever Remote serves it.
 *
 * The newer namespace wins when it exists: on a Host that has both (a
 * transition release, or a plugin that adds a `models` namespace of its own),
 * the method the current line documents is the one that will keep working.
 *
 * @param remotes - The namespaces available to this client, as services.
 * @returns The catalog projection the settings card consumes.
 * @throws Error when neither namespace offers the method, or the Host reports a
 *   failure — either way the card shows its error state with the reason.
 */
export async function loadModelDirectory(
  remotes: ModelDirectoryRemotes,
): Promise<ConsolidationModelCatalog> {
  const call = directoryCall(remotes)
  if (call === undefined) {
    throw new Error('model catalog: this Host exposes neither models.catalog nor session.modelCatalog')
  }
  return readCatalogResponse(await call())
}

/**
 * The call to make, or `undefined` when this Host serves no model directory.
 *
 * Split out so the preference order is one readable expression instead of a
 * nested branch inside the async path, and so the reason a Host is unsupported
 * is the same everywhere.
 */
function directoryCall(remotes: ModelDirectoryRemotes): (() => Promise<unknown>) | undefined {
  const models = remotes.models
  const catalog = models?.catalog
  if (typeof catalog === 'function') return () => catalog.call(models)
  const session = remotes.session
  const modelCatalog = session?.modelCatalog
  if (typeof modelCatalog === 'function') return () => modelCatalog.call(session)
  return undefined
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

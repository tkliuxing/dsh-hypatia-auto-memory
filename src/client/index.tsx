/**
 * Browser half of dsh-hypatia-auto-memory: contributes the configuration card
 * for the `hypatia-auto-memory` namespace, and a per-session Memory tab beside
 * the conversation's Chat and Trajectory tabs.
 *
 * The card occupies the sidebar Plugins page's keyed `plugins.bundle.config`
 * seat, the bundle-configuration seat every supported dsh (>= 0.2.3-alpha.4)
 * ships. `plugin-card-seat.ts` owns the seat policy.
 *
 * The Host plugin already registers the schema and namespace; this half only
 * renders the form and routes edits through `ctx.configForms`. The Memory tab
 * reads the Host's read-only status namespace (see `src/memory-status.js`).
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { ConfigForms } from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
// Type-only: the 'conversation.view' SlotMap row is declared by the conversation
// shell, so the registration below only type-checks with its merge in the program.
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import { createElement } from 'react'
import { SettingsCard } from './SettingsCard'
import type { ConfigShape, SettingsCardSeat } from './SettingsCard'
import type { LoadConsolidationModelCatalog } from './consolidation-models'
import { loadModelDirectory } from './model-catalog-remote'
import type { ModelDirectoryRail } from './model-catalog-remote'
import { MemoryView } from './MemoryView'
import { MemoryModeChip } from './MemoryModeChip'
import { fetchMemory, fetchShelves, summarizeMemory } from './memory-client'
import { executeMemoryModeCommand } from './memory-mode-command'
import type { LoadShelfInventory } from './shelves'
import { BUNDLE_CONFIG_SEAT, installPluginCard } from './plugin-card-seat'
import { en, NS, zh } from './locales'

/** The bundle's npm package name: the key the official seat identifies it by. */
const BUNDLE_NAME = 'dsh-hypatia-auto-memory'

const APPLY_CLAIM = '__dshHypatiaAutoMemoryApplied'

function claimApply(): boolean {
  const scope = globalThis as Record<string, unknown>
  if (scope[APPLY_CLAIM] === true) return false
  scope[APPLY_CLAIM] = true
  return true
}

function releaseApply(): void {
  delete (globalThis as Record<string, unknown>)[APPLY_CLAIM]
}

/**
 * Required client services: slots, locale, the settings domain's shared
 * configuration forms, and the Host Remote facade. Each Remote namespace is
 * its own service; `remote.session` must be declared here or reading a
 * session-scoped slot throws.
 *
 * `remote.models` is deliberately NOT declared. The Host mounts that namespace
 * only when it has an LLM and a default-model service, so declaring it here
 * would keep this plugin from ever applying on a healthy no-LLM deployment.
 * `loadModelDirectory` reads it with `ctx.get`, which needs no inject
 * requirement (see `model-catalog-remote.ts`).
 */
export const inject = ['slots', 'configForms', 'locale', 'remote', 'remote.session']

/** Mount the browser half. */
export function apply(ctx: Context): void {
  if (!claimApply()) return

  // Resolve through ctx.get with an explicit type rather than ctx.configForms:
  // the settings package's cordis Context merge only applies when its types
  // resolve to the same cordis module identity, which is not guaranteed for an
  // npm-installed plugin (symlinked workspace checkouts diverge).
  const configForms = ctx.get('configForms') as ConfigForms
  const form = configForms.get<ConfigShape>(NS)

  // Resolve through ctx.get with an explicit type rather than ctx.locale: the
  // locale package's cordis Context merge only applies when its types resolve
  // to the same cordis module identity, which is not guaranteed for an
  // npm-installed plugin (symlinked workspace checkouts diverge).
  const locale = ctx.get('locale') as unknown as LocaleRuntime
  ctx.effect(() => locale.register(NS, { zh, en }), 'dsh-hypatia-auto-memory: locale dictionaries')
  // Bound before either registration below: the plugins tab label and the
  // Memory tab label both read through it so they follow the active locale
  // without re-registration, exactly as ui-trajectory's does.
  const t = locale.bind(NS)

  // The namespace is read through `ctx.get` rather than `ctx.remote.*`, and per
  // call rather than captured.
  //
  // Per call: each namespace is installed as its own traced service once the
  // Host advertises it, which can happen after this plugin applies.
  //
  // Through `ctx.get`: the namespace may be absent on a healthy no-LLM Host,
  // and `ctx.get` needs no inject requirement, which keeps a namespace the Host
  // never provides from parking this plugin forever.
  const loadModelCatalog: LoadConsolidationModelCatalog = () => loadModelDirectory({
    models: ctx.get('remote.models') as ModelDirectoryRail | undefined,
  })
  // The shelf listing comes from the Host's own route family: the
  // settings document only projects plugin Config forms, so the read-only
  // inventory namespace this used to ride can no longer be published.
  const loadShelfInventory: LoadShelfInventory = fetchShelves
  // The Plugins page names the bundle above the card and starts it folded.
  const renderCard = (seat: SettingsCardSeat) => (props: PropsLocale<typeof NS>) => createElement(SettingsCard, {
    scope: form,
    loadModelCatalog,
    loadShelfInventory,
    seat,
    ...props,
  })
  // The card exists only while the Host serves our namespace; whileServed owns
  // the watch. The installer catches the refusal an undeclared seat throws
  // while the Plugins page is still mounting, and retries on slots/changed.
  const unregister = ctx.effect(() => configForms.whileServed([NS], () =>
    installPluginCard(ctx, {
      official: () => ctx.slots.register(
        { name: BUNDLE_CONFIG_SEAT, key: BUNDLE_NAME, locale: NS },
        renderCard('official'),
      ),
      onRefused: (seat, error) => {
        console.warn(`[${BUNDLE_NAME}] configuration card refused by slot "${seat}"`, error)
      },
    }),
  ), 'dsh-hypatia-auto-memory: configuration card seat')

  // The Memory tab's data: one same-origin request to the route family this
  // plugin's Host half registers (see `src/memory-api.js`) — the same family
  // the shelf listing above rides — parameterized by the session the tab is
  // bound to.
  const unregisterMemoryView = ctx.slots.inject('conversation.view', () =>
    ctx.slots.register(
      {
        name: 'conversation.view',
        id: 'memory',
        // After Chat (0) and Trajectory (10).
        order: 20,
        locale: NS,
        label: () => t('viewMemory'),
        inject: () => ({ fetch: fetchMemory, summarize: summarizeMemory }),
      },
      MemoryView,
    ),
  )

  // Composer chip: renders in the left toolbar row of the input bar (blank
  // hero sessions included) and flips the session switch by executing the
  // same `/memory on|off` command a typed slash command reaches. The
  // projection is read by the component via useProjection('hypatiaMemoryMode').
  const unregisterMemoryChip = ctx.slots.inject('conversation.input.left', () =>
    ctx.slots.register(
      {
        name: 'conversation.input.left',
        id: 'memory-mode',
        // After the existing left-row occupants (agent preset, etc.).
        order: 30,
        locale: NS,
        inject: () => ({
          setMemoryMode: (sessionId: string, enabled: boolean): Promise<string | null> =>
            executeMemoryModeCommand(
              ctx.get('remote.commands') as import('./memory-mode-command').CommandsRemoteLike | undefined,
              sessionId,
              enabled,
              t('memoryChipError'),
            ),
        }),
      },
      MemoryModeChip,
    ),
  )

  ctx.effect(() => () => {
    unregister()
    unregisterMemoryView()
    unregisterMemoryChip()
    releaseApply()
  })
}

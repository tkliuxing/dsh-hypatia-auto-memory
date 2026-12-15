/**
 * Which seat the settings card occupies on the harness that is running.
 *
 * dsh 0.2.3+ ships the sidebar Plugins page and its keyed
 * `plugins.bundle.config` seat, declared by `@deepseek-ai/dsh-client-ui-plugin-manager`.
 * The old `settings.plugins.tab` fallback belonged to
 * `@deepseek-ai/dsh-client-ui-settings-plugins`, which stopped being published
 * after the 0.2.2 line — below the dsh floor this package now supports — so the
 * card only ever targets the official keyed seat.
 *
 * The slot registry shape this module uses:
 *
 * - The harness declares the official seat before an external plugin's
 *   `apply()` runs; a late declaration is covered by `slots/changed`.
 * - `register` throws for an undeclared seat. That refusal is reported once
 *   per seat for a diagnostic; a later declaration retries and takes the seat.
 * - `slots/changed` is emitted synchronously from inside `register` and its
 *   disposer, so the latch below prevents a re-entrant reconcile from
 *   registering the card twice.
 *
 * This module holds the policy and no client-SDK import, so it is unit-tested
 * with a fake registry.
 *
 * @module dsh-hypatia-auto-memory/client/plugin-card-seat
 */

/** The official keyed seat on the sidebar Plugins page, keyed by bundle package name. */
export const BUNDLE_CONFIG_SEAT = 'plugins.bundle.config'

/** The slice of the client slot registry this module uses. */
export interface SeatRegistry {
  /**
   * Contribute one entry, or throw when the seat is not declared.
   * @param key - declared slot key to inject a contribution into.
   * @param callback - runs while that declaration is live; returns its disposer.
   * @returns idempotent disposer for the wait and the active contribution.
   */
  inject?(key: string, callback: () => () => void): () => void
}

/** The slice of the browser plugin context this module uses. */
export interface SeatHost {
  readonly slots: SeatRegistry
  /** Subscribe to the registry's change event; absent on a host that has no event bus. */
  on?(event: 'slots/changed', listener: (key: string) => void): (() => void) | undefined
}

/** How to install the card into the official keyed seat, throwing when it is not declared. */
export interface PluginCardSeats {
  /** The official keyed seat; the caller keys it by bundle package name. */
  readonly official: () => (() => void) | undefined
  /**
   * Called once when a registration attempt is refused, for a diagnostic.
   * While the Plugins page is still mounting the seat is not declared yet, so
   * this can fire early; it is reported at most once.
   */
  readonly onRefused?: (seat: string, error: unknown) => void
}

/**
 * Install the card into the official bundle-config seat, retrying if the seat
 * is declared later (the `slots/changed` event).
 *
 * @param host - the client context's slot registry and event bus.
 * @param seats - the seat contribution and an optional refusal diagnostic.
 * @returns one disposer that removes the card and stops watching.
 */
export function installPluginCard(host: SeatHost, seats: PluginCardSeats): () => void {
  /** The live official registration, while the card occupies the seat. */
  let official: (() => void) | undefined
  let stopped = false
  let reconciling = false
  let refused = false

  const reconcile = (): void => {
    if (stopped || reconciling || official !== undefined) return
    reconciling = true
    try {
      try {
        const dispose = seats.official()
        if (dispose === undefined) return
        official = dispose
      } catch (error) {
        if (!refused) {
          refused = true
          seats.onRefused?.(BUNDLE_CONFIG_SEAT, error)
        }
      }
    } finally {
      reconciling = false
    }
  }

  reconcile()
  const stopWatching = host.on?.('slots/changed', () => { reconcile() })

  return () => {
    stopped = true
    stopWatching?.()
    const dispose = official
    official = undefined
    dispose?.()
  }
}

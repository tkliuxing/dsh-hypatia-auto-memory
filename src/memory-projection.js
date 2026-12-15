/**
 * Client-visible projection of a session's memory mode.
 *
 * The projection folds the same `plugin:dsh-hypatia-auto-memory/memory-mode`
 * records the host tracker reads, so the composer chip and the slash command
 * agree on one fact. It is intentionally only a carrier for the UI: host-side
 * gating never waits on projection registration or wire delivery.
 *
 * @module dsh-hypatia-auto-memory/memory-projection
 */

import { z } from 'zod'
import { MEMORY_MODE_RECORD, isValidModeData } from './memory-mode.js'

/** Projection key the client reads with `useProjection('hypatiaMemoryMode')`. */
export const MEMORY_MODE_PROJECTION_KEY = 'hypatiaMemoryMode'

const modeStateSchema = z.object({ enabled: z.boolean() })

/**
 * Pure fold definition registered with `ctx.sessionProjections`. The default
 * state is on; every valid memory-mode record replaces the whole value, so the
 * last record wins exactly as {@link modeFromEvents} computes it.
 */
export const memoryModeProjectionDefinition = {
  key: MEMORY_MODE_PROJECTION_KEY,
  stateVersion: 1,
  stateSchema: modeStateSchema,
  init: () => ({ enabled: true }),
  apply: (state, event) => (
    event?.type === MEMORY_MODE_RECORD && isValidModeData(event.data)
      ? { enabled: event.data.enabled }
      : state
  ),
  wire: {
    viewSchema: modeStateSchema,
    view: (state) => ({ enabled: state.enabled }),
    summary: true,
  },
}

/**
 * Register the projection as an optional child of the host context. A
 * deployment without the sessionProjections service (or a version that refuses
 * the registration) only loses the chip's wire view: `/memory` and all host
 * gating still work.
 *
 * @param {any} ctx
 * @param {{status: import('./status.js').StatusLog}} deps
 */
export function registerMemoryProjection(ctx, { status }) {
  ctx.inject(['sessionProjections'], (c) => {
    try {
      const ready = c.sessionProjections.register(memoryModeProjectionDefinition)
      if (ready !== undefined && typeof ready.catch === 'function') {
        ready.catch((error) => {
          status.warn(`session projection ${MEMORY_MODE_PROJECTION_KEY} failed to register: ${String(error)}`)
        })
      }
    } catch (error) {
      status.warn(`session projection ${MEMORY_MODE_PROJECTION_KEY} failed to register: ${String(error)}`)
    }
  })
}

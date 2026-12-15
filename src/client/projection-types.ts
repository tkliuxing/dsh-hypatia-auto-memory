/**
 * Type-only augmentation for the plugin's session projection.
 *
 * The runtime definition lives in `src/memory-projection.js` on the Host; this
 * module makes the client's `useProjection('hypatiaMemoryMode')` call type as
 * `{ enabled: boolean } | undefined`.
 */

import type {} from '@deepseek-ai/dsh-session-projection/types'

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    /** Whether long-term memory is enabled for this session. */
    hypatiaMemoryMode: { enabled: boolean }
  }
}

export {}

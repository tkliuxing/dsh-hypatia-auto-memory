/**
 * Type-only slot contract: this plugin contributes one settings card to the
 * keyed `plugins.bundle.config` seat declared by
 * `@deepseek-ai/dsh-client-ui-plugin-manager` (the sidebar Plugins page every
 * supported dsh ships). The plugin-manager package declares the slot key; we
 * merge its types so
 * `ctx.slots.register` type-checks, plus our own locale namespace so TypeScript
 * knows what the card consumes.
 */
import type {} from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type { AutoMemoryLocaleKey } from './locales'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Settings card copy for dsh-hypatia-auto-memory. */
    'hypatia-auto-memory': AutoMemoryLocaleKey
  }
}

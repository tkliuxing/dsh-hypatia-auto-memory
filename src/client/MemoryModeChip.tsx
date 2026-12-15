/**
 * Composer chip for the session-level long-term memory switch.
 *
 * It lives in `conversation.input.left`, the same row as the permission and
 * plan controls, and is rendered for blank hero sessions too because the host
 * InputBar renders that row whenever a sessionId exists. State comes from the
 * Host projection `hypatiaMemoryMode`; a click executes `/memory on|off`
 * through `remote.commands`, the exact path a typed slash command takes.
 *
 * There is no optimistic long-lived state: while the command is in flight the
 * button is disabled, and the next projection frame is what flips the label. A
 * failed command leaves the old state and shows the reason.
 */

import { useEffect, useRef, useState } from 'react'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from './projection-types'
import { NS } from './locales'
import css from './MemoryModeChip.module.css'

/** Registration-side injected face: execute `/memory on|off`; null on success. */
export interface MemoryModeChipInjected {
  setMemoryMode: (sessionId: string, enabled: boolean) => Promise<string | null>
}

export type MemoryModeChipProps =
  PropsRuntime<'conversation.input.left'>
  & PropsLocale<typeof NS>
  & MemoryModeChipInjected

export function MemoryModeChip({ sessionId, useProjection, setMemoryMode, t }: MemoryModeChipProps) {
  const mode = useProjection('hypatiaMemoryMode')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])

  // No projection frame yet (or this Host has none): do not guess a state.
  if (mode === undefined) return null
  const enabled = mode.enabled

  const toggle = (): void => {
    if (pending) return
    setPending(true)
    setError(null)
    void setMemoryMode(sessionId, !enabled).then((failure) => {
      if (!alive.current) return
      setPending(false)
      if (failure !== null) setError(failure)
    }, (reason: unknown) => {
      if (!alive.current) return
      setPending(false)
      setError(reason instanceof Error ? reason.message : String(reason))
    })
  }

  return (
    <span className={css.wrap}>
      <button
        type="button"
        className={enabled ? css.chip : `${css.chip} ${css.off}`}
        aria-pressed={enabled}
        aria-label={enabled ? t('memoryChipOnAria') : t('memoryChipOffAria')}
        title={t('memoryChipTitle')}
        disabled={pending}
        onClick={toggle}
      >
        <span className={css.dot} aria-hidden />
        {enabled ? t('memoryChipOn') : t('memoryChipOff')}
      </button>
      {error !== null && <span className={css.error} role="alert" title={error}>{t('memoryChipError')}</span>}
    </span>
  )
}

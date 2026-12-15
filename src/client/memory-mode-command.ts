/**
 * Pure client-side helper behind the composer memory chip: execute the same
 * `/memory on|off` command a typed slash command reaches, and turn any failure
 * into a short message for the chip's error slot (null means success).
 *
 * Kept free of React and CSS so Node unit tests can exercise every branch.
 */

/** Structural slice of the Host `remote.commands` Remote used by the chip. */
export interface CommandsRemoteLike {
  execute(
    sessionId: string,
    line: string,
    attachments: readonly unknown[],
  ): Promise<
    | { ok: true; value?: { result?: { kind: 'success' | 'error'; text?: string }; kind?: 'success' | 'error'; text?: string } }
    | { ok: false; error: { message: string; code?: string } }
  >
}

/**
 * Run `/memory on|off` for one session.
 *
 * @param commands - the Host commands Remote, or undefined when the service is absent.
 * @param sessionId - session to switch.
 * @param enabled - desired value.
 * @param fallback - localized generic failure text for a malformed/silent refusal.
 * @returns null on success; a user-visible failure string otherwise.
 */
export async function executeMemoryModeCommand(
  commands: CommandsRemoteLike | undefined,
  sessionId: string,
  enabled: boolean,
  fallback = 'Toggle failed',
): Promise<string | null> {
  if (commands === undefined || typeof commands.execute !== 'function') return fallback
  const command = enabled ? '/memory on' : '/memory off'
  try {
    const result = await commands.execute(sessionId, command, [])
    if (!result?.ok) {
      const message = result?.error?.message ?? fallback
      const code = result?.error?.code
      return code === undefined ? message : `${message} (${code})`
    }
    if (result.value === undefined) return `unknown command: ${command}`
    // remote.commands.execute returns a CommandExecution `{ commandId, result }`;
    // a direct CommandResult `{ kind, text }` is accepted too for doubles.
    const outcome = result.value.result ?? result.value
    if (outcome.kind !== 'success') return outcome.text ?? fallback
    return null
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

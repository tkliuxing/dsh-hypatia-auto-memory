/**
 * `/memory` — the text command that flips a session's long-term memory switch.
 *
 * The command is the single user write path: the composer chip calls it through
 * `remote.commands.execute`, and typing it by hand reaches the same handler.
 * The state itself is one ignorable plugin record appended to the session log
 * (see memory-mode.js); the command owns parsing and the user-facing wording,
 * while `appendRecord` is injected so the module stays testable without a host.
 *
 * @module dsh-hypatia-auto-memory/memory-command
 */

/** Slash command name (without the leading slash). */
export const MEMORY_COMMAND = 'memory'

/** Plugin-owned identity of the command definition. */
export const MEMORY_DEFINITION_ID = 'dsh-hypatia-auto-memory/memory'

/** Discovery text; bilingual because the command registry has one locale-less description. */
export const MEMORY_COMMAND_DESCRIPTION = 'Turn this session\'s long-term memory on/off or show its status · 开关本会话长期记忆 / 查看状态'

/** Usage text returned for an unrecognised argument. */
export const MEMORY_USAGE_TEXT = '用法：/memory [on|off|status]'

/**
 * Parse the text after `/memory`.
 * @param {string | undefined | null} rawInput
 * @returns {{ok: true, action: 'status' | 'on' | 'off'} | {ok: false, text: string}}
 */
export function parseMemoryCommandInput(rawInput) {
  const arg = String(rawInput ?? '').trim().toLowerCase()
  if (arg === '' || arg === 'status') return { ok: true, action: 'status' }
  if (arg === 'on') return { ok: true, action: 'on' }
  if (arg === 'off') return { ok: true, action: 'off' }
  return { ok: false, text: MEMORY_USAGE_TEXT }
}

/**
 * Set a session's effective memory mode. Writing the value the session already
 * has is a no-op (the idempotence choice pinned by the tests): a repeated
 * `/memory off` must not append an unbounded trail of identical records.
 *
 * @param {any} session
 * @param {boolean} enabled
 * @param {{modeOf: (session: any) => boolean, appendRecord: (session: any, enabled: boolean) => void}} deps
 * @returns {{changed: boolean, enabled: boolean}}
 */
export function setMemoryMode(session, enabled, { modeOf, appendRecord }) {
  if (modeOf(session) === enabled) return { changed: false, enabled }
  appendRecord(session, enabled)
  return { changed: true, enabled }
}

/**
 * Run one `/memory` invocation without registering a command (unit-testable).
 *
 * @param {{
 *   session: any,
 *   rawInput?: string,
 *   modeOf: (session: any) => boolean,
 *   appendRecord: (session: any, enabled: boolean) => void,
 * }} input
 * @returns {{kind: 'success', text: string} | {kind: 'error', text: string}}
 */
export function memoryCommandResult({ session, rawInput, modeOf, appendRecord }) {
  const parsed = parseMemoryCommandInput(rawInput)
  if (!parsed.ok) return { kind: 'error', text: parsed.text }
  if (parsed.action === 'status') {
    const enabled = modeOf(session)
    return {
      kind: 'success',
      text: enabled ? '本会话记忆当前为开启（on）。' : '本会话记忆当前为关闭（off）。',
    }
  }
  const enabled = parsed.action === 'on'
  const result = setMemoryMode(session, enabled, { modeOf, appendRecord })
  if (enabled) {
    return {
      kind: 'success',
      text: result.changed
        ? '本会话已开启记忆：将注入纪律、自动记录并预载规则/禁忌。'
        : '本会话记忆已经是开启状态。',
    }
  }
  return {
    kind: 'success',
    text: result.changed
      ? '本会话已关闭记忆（不注入纪律、不自动记录、不预载规则）；已写入的记忆保留。'
      : '本会话记忆已经是关闭状态。',
  }
}

/**
 * Register `/memory` on a `commands`-injected context. Registration never sends
 * a model turn: the handler writes one plugin record and returns its verdict.
 *
 * @param {any} ctx - a `commands`-injected context.
 * @param {{
 *   modeOf: (session: any) => boolean,
 *   appendRecord: (session: any, enabled: boolean) => void,
 *   status: import('./status.js').StatusLog,
 * }} deps
 */
export function registerMemoryCommand(ctx, { modeOf, appendRecord, status }) {
  ctx.effect(() => ctx.commands.register({
    definitionId: MEMORY_DEFINITION_ID,
    name: MEMORY_COMMAND,
    description: MEMORY_COMMAND_DESCRIPTION,
    input: { hint: '[on|off|status]' },
    handler: async (invocation) => {
      const session = invocation?.agent?.session
      if (session === undefined) {
        return { kind: 'error', text: 'memory: this invocation has no session' }
      }
      return memoryCommandResult({ session, rawInput: invocation?.rawInput, modeOf, appendRecord })
    },
  }), 'dsh-hypatia-auto-memory: /memory command')
  status.info(`command registered: /${MEMORY_COMMAND}`)
}

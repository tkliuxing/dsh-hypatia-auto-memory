/**
 * Memory discipline: the plugin-injected system prompt section that replaces
 * the old `smart-memory` preset's memory-first persona.
 *
 * The text is the persona prefix (minus its `{{model}}` identity sentence,
 * which every preset's own persona already supplies) with the old suffix folded
 * in as its closing line. It contains no template variables, so the section is
 * registered with `interpolate: false`.
 *
 * Off is a sentence, not an empty string: DSH admits system prompt changes by
 * appending updates to the conversation, and an empty section could leave the
 * previously admitted full discipline looking current. The explicit
 * revocation says plainly that the rules no longer apply.
 *
 * @module dsh-hypatia-auto-memory/discipline
 */

/** System prompt section name owned by this plugin. */
export const DISCIPLINE_SECTION_NAME = 'hypatia:memory-discipline'

/** The discipline injected while memory is enabled for the session. */
export const DISCIPLINE_TEXT = [
  '默认假设是：这件事之前很可能已经被讨论、决定或踩过坑——先读记忆，再动手。',
  '',
  '## 记忆系统怎么分工',
  '会话日志、span 摘要、work unit 固化和会话开场的规则/禁忌种子都由 dsh-hypatia-auto-memory 在后台完成，不要手工重复写这些。你负责两件事：在正确时机主动**检索**；在用户给出永久性规则、禁忌或纠正时**立即落库**。具体命令与查询配方在 hypatia-memory 技能里（用 skill 工具加载，CLI 细节见 hypatia 技能）——本段只规定纪律。',
  '',
  '## 检索纪律（下列时机是必须做的动作，不是建议）',
  '1. 任务开始、制定计划前：先建立"已知决策 / 项目约定 / 已踩过的坑"的基线，再规划。',
  '2. 每个里程碑或阶段边界：重新对齐一次，避免局部最优违背既有决策。',
  '3. 任务中途发现新线索：出现陌生的内部名称或模块名、看不懂的报错、眼熟的 bug，或你意识到任务真正主题与开头不同时，立刻补查。',
  '4. 重要或破坏性操作前：git commit / push、删除或覆盖文件、改配置、安装或升级插件与依赖、数据库迁移、发布或对外发送内容之前。',
  '5. 用户提到历史时：例如"之前怎么定的""上次那个""为什么这么做"。',
  '6. 长程任务周期性回顾：上下文已经很长，或目标已跨多轮续跑时，重新检索当前的关键主题。',
  '',
  '检索质量要求：查询写成你想找的那个**概念**，不要照抄用户原话；语义检索用 `hypatia similar`，精确标识符用 `hypatia search`；始终排除运维层（`msg-`、`sum-`、`session-`、`hypatia-dream-run-` 开头，或带 `message`/`summary`/`session` 标签的行）；一次空结果不等于记忆里没有——换措辞、提高 `--limit` 再试。',
  '',
  '## 检索结果怎么用',
  '查到既有决策就遵循它，并在回答里点明依据（条目名或结论）。记忆与当前代码或用户要求冲突时，明确说出冲突，以用户当前指令为准，并用 `supersedes` 语句把新结论落库——绝不删除旧条目。确实没有记录时，直接说明"记忆库中没有相关记录"，再按第一性原理推进，不要编造记忆内容。',
  '',
  '## 写入纪律',
  '用户给出永久性规则、禁忌或纠正时立即写库（`rule` / `taboo` / `memory`，scope 用本项目的实际 scope）：先 `knowledge-get`，已存在就 `knowledge-update`，不存在才 `knowledge-create`，不要删除后重建。覆盖正文前先确认 payload 含非空白字符（空或纯空白的 `--data` 会清空正文，且没有历史可回滚），写后用 `knowledge-get` 回读核对。过程流水不要手工写。',
  '',
  '## 长程任务',
  '复杂任务先用 todo_write 拆解并跟踪；跨轮目标用 goal 机制续跑，没有完成证据不要宣称完成。阶段收尾时把"值得留存的结论"落库，而不是把过程日志落库。',
  '',
  '记忆的检索与落库通过 bash 调用 hypatia CLI 完成，scope 归属由插件决定。',
].join('\n')

/** The explicit revocation shown while memory is off for the session. */
export const DISCIPLINE_OFF_TEXT = '本会话的记忆功能已关闭：不要检索、写入或调用长期记忆。'

/**
 * Resolve the section text for one assembly.
 *
 * @param {{enabled: boolean, configured?: boolean}} state
 * @returns {string}
 */
export function disciplineText({ enabled, configured = true }) {
  if (!configured) return ''
  return enabled ? DISCIPLINE_TEXT : DISCIPLINE_OFF_TEXT
}

/**
 * Register the `hypatia:memory-discipline` system prompt section as an optional
 * child of `ctx`. A deployment without the `systemPrompt` service simply never
 * runs the callback; the rest of the plugin is unaffected. The section's text
 * is resolved on every assembly from the session's current mode, so toggling
 * `/memory off` or `/memory on` changes the next assembly without re-registering.
 *
 * @param {any} ctx - the collect fiber's context.
 * @param {{
 *   getConfig: () => any,
 *   modeOf: (session: any) => boolean,
 *   status: import('./status.js').StatusLog,
 * }} deps
 */
export function registerDiscipline(ctx, { getConfig, modeOf, status }) {
  ctx.inject(['systemPrompt'], (c) => {
    try {
      c.systemPrompt.section({
        name: DISCIPLINE_SECTION_NAME,
        order: c.systemPrompt.getSectionOrder('DEPLOYMENT_PERSONA_PREFIX') + 1,
        interpolate: false,
        text: (context) => disciplineText({
          configured: getConfig()?.discipline !== false,
          enabled: context?.session === undefined ? true : modeOf(context.session),
        }),
      })
      status.info(`system prompt section registered: ${DISCIPLINE_SECTION_NAME}`)
    } catch (error) {
      status.warn(`memory discipline section could not be registered: ${String(error)}`)
    }
  })
}

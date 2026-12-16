# 记忆纪律去预设化与会话级记忆开关：设计

> **给谁看**：本插件维护者。动手实现之前先读 §0（结论速览）、§4（纪律注入）、§5（会话开关）与 §6（迁移）。
>
> **状态**：**已实现**（3.0.0，2026-12-15 起）。设计草案保留作依据；实现落地时的事实与取舍见 §10。
>
> **事实基线**：本仓库工作树 HEAD `7f68a10`（v2.4.7）+ 未提交改动（`cordis.patch.yml` 加回 `present` 的两行，见 §1.2）。本仓库行号以该工作树为准；宿主契约读 `deepseek-harness` 检出（0.3.0-rc.1），为各 tag 的可用性另用 `git grep <tag>` 核对过。
>
> **相关代码**：
> - 预设与插件声明：[`cordis.patch.yml`](../cordis.patch.yml)（`hypatia-auto-memory` 行在行 21–24，`preset-smart-memory` 在行 52 起）
> - 纪律文本：同文件 `preset-smart-memory` 的 `persona` 行（prefix + 一行 suffix，行 61–88）
> - 召回种子：[`src/recall.js`](../src/recall.js)（`createRecall`，首个 `agent/pre-step` 惰性注入；compaction 后按当前 surface 补种，见 §10 §9.5）
> - 采集/巩固：[`src/collector.js`](../src/collector.js)（`session/event` 监听行 522；`backfillLiveSessions`；`finalizeLiveSessions`）、[`src/queue.js`](../src/queue.js)
> - 配置与默认值：[`src/config.js`](../src/config.js)（`DEFAULTS`、`Config` schema）
> - 摘要入口：[`src/on-demand.js`](../src/on-demand.js)（`/hypatia-summarize` 与 `hypatia_summarize` 工具）
> - 浏览器半边：[`src/client/index.tsx`](../src/client/index.tsx)（槽位注册，`inject` 列表，行 48）、[`src/client/MemoryView.tsx`](../src/client/MemoryView.tsx)、[`src/client/memory-client.ts`](../src/client/memory-client.ts)、[`src/client/locales.ts`](../src/client/locales.ts)
> - 宿主契约（`deepseek-harness`）：`packages/core/system-prompt/src/index.ts`（`PromptSection`、`systemPrompt.section()`）、`packages/preset/persona/src/index.ts`、`packages/plan/plan-mode/src/index.ts`（动态 section + `/plan` 命令 + `sessionProjections` 的现成范例）、`packages/core/session-store/src/index.ts`（`appendPluginRecord` / `pluginRecordOf`）、`packages/core/session/src/types.ts`（`PluginRecordType` / `PluginRecordMap` / `ignorable`）、`packages/client/ui-conversation/src/client/contract/slots.ts`（`conversation.input.left` 等槽位）、`packages/client/ui-plan/src/client/index.ts`（`useProjection('plan')` + `ctx.remote.commands.execute` 的范例）
>
> **本文来历**：用户提问「预设在 standard 基础上加了什么、能否别的方式实现」→ 决定采用 A 方案（纪律改由插件注入 system prompt section，去掉预设）→ 追问「新开会话时如何临时关闭记忆读写」→ 决定把开关下沉为**会话级标志 + 对话框 UI 开关**。相关记忆：`bundled-smart-memory-preset`、`smart-memory-preset-composition-and-roster-drift`（§1.2）；`im-assistant-image-delivery-must-use-attachments`（§1.1 的 `present` 修复）。

## 0. 结论速览

| 问题 | 结论 |
|---|---|
| `smart-memory` 在 standard 基础上加了什么 | **只有一段人设**（约 2k 字中文 prefix + 一句 suffix，实测净 +935 tokens/请求）。工具上没有任何新增能力：相对当前 standard 只缺 `time-context`、`tool-schedule`、`planning`（plan-mode 组）、`tool-cordis`、`tool-document`、plugin-manager/market 等行；`present` 是 2026-12-15 刚补回的 |
| 为什么不优雅 | DSH 的 `@deepseek-ai/dsh-agent-preset` 只能声明一棵完整 `plugins` 子树，**没有继承**；人设差异被迫复制整份 standard 花名册，于是有漂移（2.4.5 的 `list-agents` 失效）、缺工具（`present`）、同名工具行遮蔽 host 层配置、旧版 dsh 新包不存在导致整份 preset invalid 四类问题 |
| A 方案怎么改 | 纪律改由插件注册一个**独立的 system prompt section** `hypatia:memory-discipline`，全局可见、各预设通用；**一次性删除** `preset-smart-memory` 及其 profile override（breaking），用户继续用 standard（或任何预设）即带记忆纪律 |
| 开关放哪里 | **会话级**：会话日志里追加一条可忽略的插件记录 `plugin:dsh-hypatia-auto-memory/memory-mode` `{ enabled: boolean }`；默认 on；最后一次记录胜出；resume/fork 跟随日志自动继承 |
| 用户怎么切 | ① 斜杠命令 `/memory off` / `/memory on` / `/memory status`；② 对话框 composer 工具行的 `conversation.input.left` 槽位里一个 chip（空白新会话同样渲染，已核实），经 `remote.commands.execute(sessionId, '/memory off', [])` 走同一条命令路径；状态用插件注册的 session projection 的 wire view 提供给客户端（`useProjection('hypatiaMemoryMode')`） |
| off 时什么会停 | 纪律 section 换成一句关闭声明、recall 预载跳过、collector 不写任何 `msg-*`/会话节点、consolidator 不排不跑、`hypatia_summarize`/`/hypatia-summarize` 拒绝；已写入的记忆**不删**、已注入上下文的种子**不撤**；`/memory` 命令与 UI 开关本身仍可用（否则回不到 on） |
| 不做什么 | 不阻止 agent 用 bash 手动调 `hypatia` CLI（需要工具面限制是另一层设计）；不做 per-turn 动态召回；不追溯清理 off 之前的记忆 |
| 最大风险 | 删除 preset id 是**破坏性**的：旧会话日志 header/记录里写着 `agentPreset: smart-memory`，用户 profile 里 `selectedDefault: smart-memory`。**已决议（2026-12-15）一次性删除**，在版本说明（README 迁移段 + 下一大版本 GitHub Release notes）里写清迁移步骤，见 §6.2 |
| 已决议（2026-12-15） | ① 一次性删除预设（不设过渡版本，加版本说明）；② 提高 dsh 版本下限到 `^0.2.3-alpha.4 \|\| ^0.3.0-alpha.1`（§6.3）；③ `conversation.input.left` 在 hero 空白会话同样渲染（由 dsh-video-studio 的 `conversation.input.right` chip 实证，§5.5），不需要 HTTP route 备选 |

## 1. 背景与问题

### 1.1 预设实际加了什么（已核实）

- 当前 [cordis.patch.yml](../cordis.patch.yml) 的 `preset-smart-memory`：`@deepseek-ai/dsh-agent-preset`，`config.id: smart-memory`，`name: 长程记忆`，`order: 2`，`plugins` 为一串工具/机制行（行 52–185）。
- 与 `deepseek-harness/packages/bundle/web-app/presets/standard.patch.yml` 对比：`persona` 行的 `prefix`/`suffix` 是唯一「多出来」的内容；其余是 standard 花名册的一份**旧快照**，并且少了 standard 在同期的仓库版本（2026-09-27 的 `standard.patch.yml`）里已有的 `time-context`、`tool-schedule`、`planning` 组、`tool-plugin-manager`，以及后来才出现的 `tool-cordis`、`tool-document`、`tool-plugin-market`。唯一的近期增补是 `present`（2026-12-15，IM 助理要发图片/文件）。
- 预设的 `persona`（`@deepseek-ai/dsh-persona`）注册的是 `deployment:persona-prefix` / `-suffix` 两个 section；在 preset scope 里注册，**整段替代** standard 的 `You are a coding agent powered by the {{model}} model.`。所以它不只是「追加」，而是「换人设 + 复制工具面」。

### 1.2 为什么不优雅（已核实）

- DSH 预设没有 `extends`/继承：`@deepseek-ai/dsh-agent-preset` 的 `config` 核心只有 `plugins: z.array(z.any()).required()`（`packages/preset/agent-preset/src/index.ts`）。人设差异 = 复制整棵组合树。
- 复制带来的四个已发生的代价：
  1. **漂移**：standard 加了行而本包没跟：会话没有时间上下文、没有 `tool_schedule`、没有 `present`（记录见 `wu-smart-memory-roster-drift-from-standard-23a24e05`、`smart-memory-preset-composition-and-roster-drift`）。
  2. **失效**：预设里的 row 导入失败会让**整份**预设变成 `agent-preset/invalid`，该预设的所有会话不可用——2026-10 的 `tool-subagent-control/list-agents` 子路径导出被上游删除即此（2.4.5 修复，见 `wu-remove-invalid-tool-level-subagent-row-7d1389ca`、[`scripts/check-preset-rows.mjs`](../scripts/check-preset-rows.mjs) 开头）。
  3. **遮蔽**：预设重列 base 已有工具（bash/fs/web/…）时，preset 那份胜出，host 层对同名行的配置改动到不了该预设的会话（`smart-memory-preset-composition-and-roster-drift`）。
  4. **兼容**：把当前 standard 的新行原样搬进本包，旧版 dsh 找不到包 → 整份 invalid。已用 npm 版本核对：`dsh-tool-document` 从 `0.2.3-alpha.3` 才有，`dsh-tool-schedule`/`dsh-plugin-market` 从 `0.2.1` 才有，而 [package.json](../package.json) 的 peer 范围还包含 `0.1.7-rc.1`、`^0.2.0-rc.1`。
- 现在补回 `present` 只是把其中一个缺口填上，结构问题没有变。

### 1.3 「切预设关记忆」现在并不成立（已核实）

- `hypatia-auto-memory` 行是 profile 级插件（[cordis.patch.yml](../cordis.patch.yml#L21) 顶层 `insert`），不在任何 preset 里；`src/` 全文没有读取 `agentPreset` 的逻辑。collector、consolidator、recall 只看插件配置（`enabled`、`collector.enabled`、`recall.enabled` 等），**不看会话预设**。
- 因此切到 `standard` 只会让系统提示里不再有「记忆优先」人设（以及工具面变成 standard 的），自动日志、后台巩固、开场 rules/taboos 种子**仍在跑**；`hypatia-memory` 技能是 host 级注册，也仍然可见。
- 用户所说的「现在通过切换会话预设关闭记忆读写」实际只关掉了**读纪律**这一层，而且下次还要再选一次预设。这也是要一个真正会话级开关的原因。

## 2. 目标与非目标

**目标**

1. 记忆纪律不再依赖预设：在 standard（以及任何其他预设）的会话里，装上并启用本插件就常驻生效。
2. 会话级记忆模式：默认开；用户可以在**新开会话时**或**会话中途**把「记忆读写」整体关掉/再打开；状态随会话日志走（恢复、分叉自动继承）。
3. 对话框（composer）里有一个可见、可点的开关；同时保留 `/memory` 命令供键盘、TUI、IM 文本与无障碍场景使用。
4. off 必须真的停：纪律不注入、recall 不预载、不写 `msg-*`/`sum-*`、不排巩固、summary 入口拒绝。
5. **一次性删除** `preset-smart-memory`，作为 breaking change 在版本说明（README 迁移段 + 下一大版本 GitHub Release notes）里写清迁移路径（§6.2）。
6. **提高 dsh 版本下限**到 `^0.2.3-alpha.4 || ^0.3.0-alpha.1`（§6.3）：该线起记录 API 在 `@deepseek-ai/dsh-session-store`，与 0.3.0 同一导入路径；旧版本被 dsh 的 peer 检查拒绝安装/启动。

**非目标**

- 不阻止 agent 自己用 `bash` 跑 `hypatia` 命令（手动检索/写入）——那需要工具面限制或沙箱，是另一层；本文的开关只管**插件自动面 + 提示词纪律 + 插件自带的入口**。
- 不撤销已经写入 hypatia 的记忆、不撤销模型已经读到的 recall 种子。
- 不做每轮动态召回注入（沿用 `src/recall.js` 开头记录的 seed 策略）。
- 不为「只关写不关读」再做第二个开关（真需要时把 `{enabled}` 扩成两个布尔即可，v1 单一开关）。
- 不修改 `compat-preset/`（维护者本地巡检预设，不随包发布）。

## 3. 总体设计

```
 浏览器（composer chip）                           Host（profile 级插件）
 ┌───────────────────────┐   useProjection      ┌────────────────────────────────────────────┐
 │ <MemoryModeChip>      │◀────('hypatiaMemoryMode')──┐                                     │
 │  点击 → 执行 /memory   │                       │  sessionProjections.register('hypatiaMemoryMode')│
 └──────────┬────────────┘                       │      fold: plugin:.../memory-mode 记录        │
            │ ctx.remote.commands.execute(sid,     │                                               │
            │   '/memory off', [])                 │  memory-mode.js: modeOf(session) 缓存/读日志   │
            ▼                                     │      ↑               ↑              ↑         │
      /memory 命令处理 ──appendPluginRecord──▶ 会话日志  └── systemPrompt.section(text 动态)      │
     （用户手敲同一路径）                        │         recall 预载（首次 pre-step，惰性）     │
                                               │         collector / consolidator / summarize   │
                                               └────────────────────────────────────────────┘
```

两条通路共用同一个事实源：**会话日志里的插件记录**。Host 的自动面各自在「用到的那一刻」问 `modeOf(session)`；浏览器从 projection 的 wire view 读到同一 fold；写只有一条路径——`/memory` 命令的处理函数。

## 4. 记忆纪律的注入（Plan A）

### 4.1 section 注册（已核实的宿主 API）

宿主 `systemPrompt.section()` 接受：

- `name`：本插件用 `hypatia:memory-discipline`（**不复用** `deployment:persona-prefix`）。
- `order`：`ctx.systemPrompt.getSectionOrder('DEPLOYMENT_PERSONA_PREFIX') + 1`（现值为 0+1；`PLAN_POLICY` 为 500，first-party guidance 都在其后）。这样纪律紧跟 persona 前缀，早于 plan policy 与各工具说明。
- `text`：`string | ((context: AssembleContext) => string)`；用函数形式按会话状态返回（见 §5.3）。`context.agent` 在会话请求里存在，`context.agent.session` 即会话。
- `interpolate: false`：纪律文本里没有模板变量（去掉原人设里的 `{{model}}` 身份句），不冒插值失败的风险。
- `retirement` / `replacement`：可选，按 system-prompt 的 section 更新语义处理；实现时用 §7 的测试钉住模型实际看到什么。

现有范例：`packages/plan/plan-mode/src/index.ts` 的 `plan:policy` 用动态 `text: (context) => …` 按每会话状态返回 `''` 或正文；本设计照此模式。

### 4.2 纪律文本

- 文本从 [cordis.patch.yml](../cordis.patch.yml) 的 `preset-smart-memory` persona 抽出，放 `src/discipline.js`（常量，纯字符串），内容保持「记忆系统分工 / 检索纪律 / 检索结果怎么用 / 写入纪律 / 长程任务」五段与一句 suffix。
- 去掉开头的身份句（`你是 {{model}} 驱动的长程记忆型编码 agent…`）：standard 的 persona 已有身份句，我们的 section 只追加纪律；这也让文本无需任何模板变量。
- 长度维持现状即可（实测中文人设净 +935 tokens/请求，见 `msg-session-709a6758-…-19`）。合并 suffix 进正文（原 suffix 只说明「通过 bash 调 hypatia CLI，scope 由插件决定」）。
- **off 时返回一句关闭声明**而不是空串，例如「本会话的记忆功能已关闭：不要检索、写入或调用长期记忆。」理由：DSH 的 system prompt 以追加的方式向模型表达 section 变更；直接留空会让此前已进入上下文的完整纪律仍像有效指令，模型可能继续检索。约 20–30 tokens 的代价换来语义明确。

### 4.3 可见范围与遮蔽（已核实）

- system prompt 与工具一样按 scope 合成：全局（插件所在 profile 层）注册的 section 对所有 agent 可见，除非近层用**同名** section 遮蔽。`hypatia:memory-discipline` 不会被任何人设遮蔽——`dsh-persona` 只注册 `deployment:persona-prefix` / `-suffix` 两个固定名字。
- standard 的人设句原样保留，纪律在其后追加；ptc/minimal 等其它预设同理。若某个部署完全不需要这段纪律，把插件的 `discipline` 开关关掉（§5.6），或整插件 `enabled: false`。
- 过渡期去重已取消：2026-12-15 决议一次性删除 `preset-smart-memory`（§6.2），不存在与插件 section 同时并存的 smart-memory 会话，无需按预设去重的分支。

### 4.4 兼容性

- `systemPrompt.section`、`getSectionOrder` 在 `dsh-v0.1.7-rc.1` 就可用（用 `git grep` 可查；新下限 `^0.2.3-alpha.4` 起当然具备）。仍用 `ctx.inject(['systemPrompt'], …)` 作为可选依赖注册：服务缺失就不注册，只告警一次，不影响插件其余功能。
- 插件 `package.json` 的 dsh peer 范围随 §6.3 的决议提升到 `^0.2.3-alpha.4 || ^0.3.0-alpha.1` 并同步 README 的 dsh ≥ 说明。

## 5. 会话级记忆模式

### 5.1 状态：一条可忽略的会话插件记录（已核实的宿主机制）

- **记录类型**：`plugin:dsh-hypatia-auto-memory/memory-mode`（`PluginRecordType` 语法：`plugin:` 后每段小写字母/数字/`.`/`_`/`-`，段首字母或数字）。
- **payload**：`{ enabled: boolean }`，只认这一个字段；其它字段忽略，类型不对的旧/坏记录按无效丢弃（不猜测），沿用上一条有效记录或默认值。
- **写入**：`appendPluginRecord(session, TYPE, { enabled })`（`@deepseek-ai/dsh-session-store` 的导出；见宿主 `packages/core/session-store/src/index.ts`）。它写入的事件带 `ignorable: true`（说明：`packages/core/session/src/types.ts` 中 `ignorable` 的契约与 `known-event-types.ts` 的头注释），**不进模型可见 surface**，不认识它的读者跳过而不是拒绝重建；恢复与分叉随日志一起带走。
- **语义**：最后一次记录胜出；无记录 = 默认 **on**。记录是绝对布尔值（不是「相对于默认」）：off 记录永远意味着 off，跟将来配置默认值无关。v1 不提供部署级默认 off（真的需要再加，见 §9）。
- 关闭会话里点开关本身仍会写这一条**会话日志记录**——它不是记忆，也不产生 `msg-*`/`sum-*`；没有它就无法持久化「再打开」。

### 5.2 折叠与读取

- 新文件 `src/memory-mode.js`（纯逻辑，可单测）：
  - `MEMORY_MODE_RECORD = 'plugin:dsh-hypatia-auto-memory/memory-mode'`；
  - `isValidModeData(v)`：`typeof v?.enabled === 'boolean'`；
  - `lastModeRecord(events)`：从事件序列里折叠最后一条有效记录（无则 `undefined`）；`modeFromEvents(events, fallback = true)`。
- **Host 侧缓存** `modeOf(session)`：`WeakMap<Session, boolean>`；缓存缺失时扫描该 session 的 `snapshotEvents()`（惰性，只在第一次碰到该会话或 `session/event` 初见该记录类型时做）；`session/event` 监听里遇到 `MEMORY_MODE_RECORD` 且 payload 有效即更新；`session/disposed` 清缓存。`modeOf` 必须能在 `agent/created` 已经发生之后（例如插件 HMR 重载）也得到正确值——这正是惰性扫描日志的理由。
- **projection 给客户端**：插件启动时调用一次 `ctx.sessionProjections.register({ key: 'hypatiaMemoryMode', stateVersion: 1, stateSchema: z.object({ enabled: z.boolean() }), init: () => ({ enabled: true }), apply: (state, event) => event.type === TYPE && isValidModeData(event.data) ? { enabled: event.data.enabled } : state, wire: { viewSchema: z.object({ enabled: z.boolean() }), view: (state) => ({ enabled: state.enabled }), summary: true } })`。wire view 会自动随 session 的 projection 快照/跟进帧发给客户端（已核实：`packages/session/session-projection/src/index.ts` 对每个带 `wire` 的注册项产出值，`packages/api/session-controller` 把 `projections` 下发到会话绑定）。注册是异步的；**Host 侧的门控不依赖它**（用 `modeOf` 的缓存），以免启动顺序成为正确性问题。
- 兼容：session projection 服务在 `dsh-v0.1.7-alpha.1` 已存在；但**跨版本的 `register()` 参数形状需在 compat-check 上核对**（§6.3）。若某版本缺 `sessionProjections`，只是客户端拿不到 wire view（开关退化为仅命令可用），Host 门控照常。

### 5.3 生效语义（off 时什么会停）

| 面 | on（默认） | off |
|---|---|---|
| `hypatia:memory-discipline` section | 返回完整纪律 | 返回 §4.2 的一句关闭声明 |
| recall 预载（rules/taboos） | 在会话**第一次模型步之前**按当时状态惰性注入一次；若那时是 off 则跳过。此后若 compaction 把种子从当前 surface 摘要掉，在下一个允许的 pre-step 用当时最新的 rules/taboos 重新注入（见 §10 §9.5） | 不注入；若会话中途从 on 转 off 且种子早已注入：**不撤回**（模型已读过），只从此刻起不再做新的 recall 注入。compaction 后若仍是 off 也不补，等切回 on 后的下一个 pre-step 才补 |
| collector（[`src/collector.js`](../src/collector.js)） | 照常：写 `msg-*`、enqueue span、turn/end 触发巩固 | 不写任何条目；**off 区间的日志只前移水位不落库**（见下） |
| consolidator / queue | 照常 | 不排该会话的新任务；队列里尚未执行的同会话任务出队时丢弃；已开始执行、正在写 shelf 的一次允许完成（不可回滚） |
| `hypatia_summarize` 工具、`/hypatia-summarize` 命令 | 照常 | 拒绝，返回明确原因（如 `memory-off`），不排任务 |
| `/memory` 命令、composer 开关 | 可用 | **仍可用**（否则回不到 on）；切回 on 即恢复 |
| 技能（`hypatia` / `hypatia-memory` / `hypatia-dream`）与 `hypatia` CLI | 照常 | 仍可见、可用（非目标：不阻止手动调用） |
| housekeeping（[`src/housekeeping.js`](../src/housekeeping.js)） | 照常 | 不动 off 会话的记录/删除/重置 |
| Memory tab | 照常 | 已写内容只读仍可见；`/hypatia-summarize` 按钮禁用并说明原因（若实现 §5.5 的同一状态读取，成本很低；否则 v1 可先只改服务端拒绝） |

**水位与「不补记」**（最容易做错的一处）：

- 现在 collector 用持久化水位 `lastLoggedSeq`（`progress` 表）推导要写/补写的区间，并有 `backfillLiveSessions`（启动/`session/created` 时按 `[水位, session.seq)` 补）、`finalizeLiveSessions`（会话关闭时 flush 未写部分）。
- off 区间绝不能在这些补写路径里被「补」回来。规则：
  1. **off 记录到达时**：先把该记录之前尚未落库的消息区间照常收尾（enqueue 或 flush），然后把水位推进到该记录的 seq（或其后）；此后到 on 记录之前的事件不落库、只前移内部游标。
  2. **on 记录到达时**：把水位对齐到该记录的 seq（之后的新消息才开始记录）。
  3. **启动/重载后**（`backfillLiveSessions`）与 **会话关闭**（`finalizeLiveSessions`）必须做**区间求交**：把未写区间 `[lastLoggedSeq, end)` 与日志 fold 出来的「on 区间」相交，只对交集 enqueue；只前移水位覆盖 off 段。实现上可抽一个纯函数 `loggableRanges(events, fromSeq, toSeq)`，与 `modeOf` 共用 `memory-mode.js` 的 fold，两者都有单测。
- 会话中途 off/on 的时间线示例：`… [msg A] [off@10] [msg B] [msg C] [on@20] [msg D]` → A 照常写；B、C 永不写；D 起恢复写。

**已注入的 recall 种子不能撤回**、**已写记忆不删**，都要写进 UI 的提示文案里（§5.5），避免用户以为 off 能抹掉过去。

### 5.4 命令入口 `/memory`

- 用 `ctx.commands.register`（与现有的 `/hypatia-summarize` 同一 API；见 [src/on-demand.js](../src/on-demand.js)）注册 `name: 'memory'`，`input.hint: '[on|off|status]'`。
- 行为：
  - `/memory off` → `appendPluginRecord(agent.session, TYPE, { enabled: false })`，返回 `{ kind: 'success', text: '本会话已关闭记忆（不注入纪律、不自动记录、不预载规则）；已写入的记忆保留。' }`（英文文案同步加进 locales 的地方按插件惯例走 zh/en 两套）。
  - `/memory on` 同理写 `true`。
  - `/memory`（无参数）或 `/memory status` 返回当前 effective 值及来源（显式记录或默认）。
  - 非法参数 → `{ kind: 'error', ... }`，不写记录。
- 写入用同一函数 `setMemoryMode(session, enabled)`；命令是唯一用户写入路径，UI 也调它。
- 命令注册只依赖 `commands` 服务（现有 `/hypatia-summarize` 的 `ctx.inject(['commands'], …)` 模式）。浏览器开关经 `remote.commands` 走的也是这条服务：没有 commands 服务的部署里，命令与 UI 写入入口一起不提供；纪律 section 与 Host 门控不受影响。
- **空白新会话**同样直接执行 `/memory off`：已核实空白新会话有 live Session 与输入框工具行（见 §5.5），`remote.commands.execute(sessionId, '/memory off', [])` 与手敲命令走同一路径。若命令执行返回 `ok:false`（例如会话不可写），UI 保持原状态并展示错误。

### 5.5 对话框 UI 开关

**位置与槽位选择（已核实槽位存在）**

- 用 `conversation.input.left`：`list`、`scope: 'session'`，「Compact controls at the left of the composer tool row」（`packages/client/ui-conversation/src/client/contract/slots.ts`）。它由内置 `InputBar` 渲染，条件为 `input !== undefined && sessionId !== undefined`，与 `conversation.input.permission`/`.plan` 同一行。hero（空白新会话）与已开始的会话共用同一组件（`variant` 只改样式）；空白新会话同样满足上述条件（见下一条），所以同一个 chip 在新会话与已开始会话里都在同一位置——这正是「新开会话时点一下关掉」的落点。
- 已有占用者（`ui-agent-preset` 等）用 `conversation.input.left`；我们的注册用 `{ name: 'conversation.input.left', id: 'memory-mode', order: <排在现有之后> }`，locale 用本插件的 `NS`。
- **空白新会话已核实会渲染**（2026-12-15）：参考 `dsh-video-studio`——它在 `conversation.input.right` 注册了一个 `ModelChip`（`src/client/index.ts` 行 177–178：`ctx.slots.register({ name: 'conversation.input.right', id: 'video-forge.model', order: 15, locale: NS }, ModelChip)`），`ModelChip` 无条件渲染（不判断 blank/hero，直接使用 `sessionId`；`src/client/model-chip.tsx` 行 68），该插件的新对话里这个输入框 chip 一直存在，无论空白与否。宿主 `InputBar` 对 `conversation.input.left` 与 `conversation.input.right` 用的是同一个渲染条件（`input !== undefined && sessionId !== undefined`，`packages/client/ui-conversation/src/client/skeleton/InputBar.tsx` 行 538–546），因此 hero 空白会话同样渲染 `conversation.input.left`。不需要退到 `conversation.hero.options`，也不需要 HTTP route 备选。

**组件与数据流**

- 新文件 `src/client/MemoryModeChip.tsx` + `MemoryModeChip.module.css`；在 [src/client/index.tsx](../src/client/index.tsx) 的 `apply` 里用 `ctx.slots.inject('conversation.input.left', () => ctx.slots.register({...}, MemoryModeChip))` 注册（与现有 `conversation.view` 的 Memory tab 注册同一写法），并入现有 `ctx.effect` 的清理。
- 读状态：`useProjection('hypatiaMemoryMode')`（`SessionStandardProps.useProjection` 对任意已注册 projection 可按 key 读取；`packages/client/ui-plan/src/client/PlanModeControl.tsx` 的 `useProjection('plan')` 是现成范例）。`useProjection` 返回 `undefined`（尚未同步/该 Host 没有这个投影）时组件返回 `null`，不猜状态。
- 写状态：点击调用 `ctx.remote.commands.execute(sessionId, '/memory off' | '/memory on', [])`（与 ui-plan 的 `exitPlanMode` 调 `/plan off` 相同；客户端用 `ctx.get('remote.commands')` 按调用取，缺服务则隐藏或禁用按钮并提示）。检查返回 `result.ok`；不 ok 时保持旧状态并展示错误文案；成功以 Host 的 projection 更新为准，**不做长期乐观状态**（点击后到 projection 回来之前按钮显示 pending/disabled）。命令执行会往会话日志写 `command/run`/`command/done`（宿主行为），projection 随我们的记录更新。
- 渲染：一个小 chip 按钮，标明「记忆：开 / 记忆：关」与图标；`aria-pressed={enabled}`、`aria-label`（如「本会话长期记忆：开，点击关闭」）、`title` 说明边界（关闭后本会话不自动记录、不注入纪律、不预载规则；已写入的记忆保留；手动调 hypatia CLI 不受限）。错误用 `role="alert"` 或既有通知方式。`conversation.input.left` 不传 `locked`，组件自己处理 pending 与不可写状态（失败即反馈、不解锁假象）。投影缺失或 Host 不提供 commands：隐藏按钮（命令仍是通路）；加载中显示不可点状态。
- 文案：`src/client/locales.ts` 的 zh/en 两套同时加；不出现「删除记忆」之类的误导措辞。
- Memory tab 可选联动：`GET /api/dsh-hypatia-auto-memory/session` 的 payload 加 `memoryEnabled`（从同一 `modeOf` 读）→ `MemoryView` 在 off 时禁用总结按钮并显示说明。**v1 可以不做**；服务端拒绝已经兜底。

### 5.6 开关的层级关系

| 层级 | 键 | 作用范围 | 与其它层的关系 |
|---|---|---|---|
| 部署总闸 | `enabled`（`src/config.js` `DEFAULTS.enabled`） | 整个 profile、所有会话 | 关：插件不做任何事（既有行为） |
| 子系统闸 | `collector.enabled`、`recall.enabled`、`recall.preloadRulesTaboos`、`consolidation.enabled` | 整个 profile | 原有语义不变 |
| **会话模式** | 会话日志记录 `memory-mode {enabled}` | 一个会话（恢复/分叉继承） | 显式 `off` 压过默认；`on` 恢复；与上面各闸取 AND |
| 新增配置（可选） | `discipline` 布尔（默认 `true`） | 整个 profile | 只控制是否注册 `hypatia:memory-discipline` section；不影响会话开关与采集。是否 v1 就加见 §8 |

## 6. 迁移与兼容

### 6.1 包内变更清单

- 删除 [cordis.patch.yml](../cordis.patch.yml) 中 `preset-smart-memory` 的整段 `insert`（行 25–185 及其注释）；保留顶部 `hypatia-auto-memory` 插件行。
- 新文件：`src/discipline.js`（纪律文本 + section 注册）、`src/memory-mode.js`（记录类型/校验/fold/缓存）、`src/client/MemoryModeChip.tsx` + css。
- 改：[`src/index.js`](../src/index.js)（注册 discipline section 与会话模式；`modeOf` 传入 collector/recall/on-demand；配置加 `discipline` 若采纳）、[`src/recall.js`](../src/recall.js)（预载改惰性 pre-step + 读开关；**保留** pre-step 里调用 `await next()` 的链式契约——`src/recall.js` 开头记录过旧设计不调 `next()` 导致吞运行上下文的坑，不能重犯）、[`src/collector.js`](../src/collector.js)（off 跳过 + 水位/区间求交，见 §5.3）、[`src/queue.js`](../src/queue.js) 或 consolidator 执行入口（off 丢弃）、[`src/on-demand.js`](../src/on-demand.js)（拒绝 + `memory-off` 原因）、[`src/config.js`](../src/config.js)（可选 `discipline`）、[`src/client/index.tsx`](../src/client/index.tsx)（chip 注册）、[`src/client/locales.ts`](../src/client/locales.ts)（zh/en 文案）。
- 依赖（按 §6.3 决议）：把 dsh peer 下限提升到 `^0.2.3-alpha.4 || ^0.3.0-alpha.1`（`package.json` 的 `dsh.engines.dsh`、`peerDependencies["@deepseek-ai/dsh"]` 与 `dsh-llm` / `dsh-storage-domain` / `dsh-tools` 同步改）；新增 `@deepseek-ai/dsh-session-store` peer（同区间，`peerDependenciesMeta.optional` 标 optional）与 devDependency，用于 `appendPluginRecord` / `pluginRecordOf`——0.2.3-alpha.4 起与 0.3.0 同一导入路径，不再需要 `@deepseek-ai/dsh-session` 的双导入兼容分支；`@deepseek-ai/dsh-session-projection` 只是类型，不新增运行时依赖。`zod` 已是本包 dependencies（`^4.4.3`），可用于 projection 的 `stateSchema`/`viewSchema`；需核对宿主 projection 校验用的 zod 是否与运行时同一实现（`instanceof ZodType` 之类的跨副本问题——注册时会 `parse`，应无碍，实现时验证）。README 的 Install 段与 compat-check 的覆盖版本同步更新（§6.3）。
- 测试：见 §7；`test/preset-rows.test.mjs` 与 [`scripts/check-preset-rows.mjs`](../scripts/check-preset-rows.mjs) 对「`cordis.patch.yml` 没有 preset 行」仍应通过（它们遍历存在的 patch 文件；`compat-preset/` 仍有 preset 行且继续被检查）。当前 `package.json` 的 `files` 不含 `docs`；本设计文档留在仓库即可，不进 npm 包。

### 6.2 旧 `smart-memory` 预设引用与一次性删除（breaking，已决议）

- 已核实：`agent-preset-registry` 的 `mount(ctx, id)` → `retain(id)` 在 `definitions.get(id) === undefined` 时抛 `agent-preset/not-found`（`packages/preset/agent-preset-registry/src/index.ts`）。会话日志记载的 `agentPreset` 是投影/重建依据，不读 header 一处有专门注释说明（`packages/preset/agent-preset-registry/src/session.ts`）。
- 因此删除 `preset-smart-memory` 会：① 让 profile 里 `selectedDefault: smart-memory` 的部署在新会话时失败（本机 `~/.dsh/profiles/web/cordis.patch.yml` 行 213 现就是 `selectedDefault: smart-memory`）；② 让历史里用过 smart-memory 的会话在恢复/重建时找不到预设。
- **决议（2026-12-15）：一次性删除，不设过渡版本。** [cordis.patch.yml](../cordis.patch.yml) 里 `preset-smart-memory` 整段直接删；不保留 deprecated 副本，不做按预设的 section 去重分支（§4.3 的过渡期方案随之取消）。这是 **breaking change**，随下一个大版本发布（当前 2.4.7 → **3.0.0**；按仓库惯例，功能提交不改版本号，版本号与 `chore: release 3.0.0` 提交、`v3.0.0` tag 走 CI 发布）。
- **版本说明必须写清**（README 中英的升级/迁移段 + 3.0.0 的 GitHub Release notes；`publish.yml` 只做 OIDC 发布、不生成 release notes，这部分发布时人工写）：
  1. **移除了 `smart-memory`（「长程记忆」）预设**。记忆纪律改由 `hypatia-auto-memory` 插件以 `hypatia:memory-discipline` section 注入，standard 等任意预设的会话都自带，不再需要选择预设。
  2. **升级前**把 profile `~/.dsh/profiles/<name>/cordis.patch.yml` 中 `agent-preset-registry` 的 `selectedDefault`（和/或 `default`，若有）从 `smart-memory` 改为 `standard`（或删掉该行回落到宿主默认）。不改的话，新会话创建会抛 `agent-preset/not-found`。
  3. **历史里以 `agentPreset: smart-memory` 记录过的会话**升级后在恢复/重建时同样抛 `agent-preset/not-found`；不支持迁移这类会话（要保留的请在升级前用完或自行导出）。这是 breaking 的已知代价，版本说明要明说。
  4. 删掉 profile 里手写的 `preset-smart-memory` override 行（若有；本机 `~/.dsh/profiles/web/cordis.patch.yml` 行 495 起，是 12-15 为 HMR 加回 `present` 复制的整份）。删后 touch 一下 profile patch 让 HMR 重组（同名 row 在 profile 层胜出会遮蔽包内并报 `unaddressable`，见 `wu-ship-smart-memory-preset-in-bundle-6eaae39a`）。
  5. **记忆数据不受影响**：hypatia shelf 里已写入的条目不删、不动，只是相关会话不能再恢复。`present` 已由 standard 的花名册自带，不需要预设补丁。
  6. **dsh 支持范围变化**（§6.3）：只支持 `^0.2.3-alpha.4 || ^0.3.0-alpha.1`，更低版本在安装/启动时被 dsh 的 peer 检查拒绝。
- 本机落地时同样执行上述 profile 清理（`selectedDefault` 改 `standard`、删 override 行），纳入实现 PR 的验收。

### 6.3 版本下限与 API 可用性（已核实，已决议）

已用 `git grep` 对宿主 tag 核对：

| API | 可用性 |
|---|---|
| `systemPrompt.section` / `getSectionOrder` | 至少在 `dsh-v0.1.7-rc.1` 起可用（引入早于 2026-07） |
| `ctx.sessionProjections` 服务 | `dsh-v0.1.7-alpha.1` 已有；`register()` 的参数形状与 `wire` 字段在下限内（0.2.3-alpha.4+）的兼容交 compat-check 确认 |
| `appendPluginRecord` / `pluginRecordOf` | **`dsh-v0.1.7-rc.1` 与 `dsh-v0.2.0-rc.1` 没有**；`dsh-v0.2.1-alpha.2` 起在 `@deepseek-ai/dsh-session`；`dsh-v0.2.3-alpha.4` 起在 `@deepseek-ai/dsh-session-store`（0.3.0 各 rc 亦如此） |
| `conversation.input.left` | 与 `.right` 同一渲染条件（`InputBar`）；`dsh-video-studio` 在 `conversation.input.right` 的 ModelChip 实证空白新会话也显示（§5.5）；最低 tag 由 compat-check 确认 |
| `remote.commands.execute` | 客户端 `ui-plan` 在用；下限内的可用性交 compat-check 确认 |

**决议（2026-12-15）：提高 dsh 版本下限**，新的区间为 **`^0.2.3-alpha.4 || ^0.3.0-alpha.1`**（每个通道显式列出，沿用 README 的区间写法——预发布版只有带同 `[major, minor, patch]` 比较器的 range 才能匹配）。

- 理由：`appendPluginRecord` / `pluginRecordOf` 从 `dsh-v0.2.3-alpha.4` 起由 `@deepseek-ai/dsh-session-store` 导出，与 0.3.0 同一条导入路径；`dsh-v0.2.1-alpha.2`–`dsh-v0.2.3-alpha.3` 的 helper 位于 `@deepseek-ai/dsh-session`，不再纳入支持范围；0.1.7 / 0.2.0 线没有这条 API。不再需要按能力降级「会话模式整功能关闭」的分支。
- 旧版本上 dsh 自身的 peer 检查会在安装与启动时拒绝（见 README Install 段），不会悄悄以坏状态运行。
- 工程点（实现时一并做）：`package.json` 的 `dsh.engines.dsh`、`peerDependencies["@deepseek-ai/dsh"]` 及 `dsh-llm` / `dsh-storage-domain` / `dsh-tools` 全部改成新区间；新增 `@deepseek-ai/dsh-session-store` peer（同区间，`peerDependenciesMeta.optional` 标 optional）与 devDependency；README.md / README.zh-CN.md 的 Install 段改为「dsh ≥ 0.2.3-alpha.4（0.2.3 线）或 0.3 线」并更新示例区间；compat-check 的覆盖矩阵改为 0.2.3-alpha.4 线与 0.3.0 线（0.1.7 / 0.2.0 / 0.2.1 / 0.2.2 不再测）；3.0.0 版本说明写一句支持范围变化。
- `ctx.inject(['systemPrompt'], …)` 的容错注册保留为防御性写法（服务缺失就不注册），不再是版本兼容手段。

### 6.4 文档与记忆条目

- [README.md](../README.md) / [README.zh-CN.md](../README.zh-CN.md)：重写「Agent 预设：smart-memory」一节为「记忆纪律（插件注入）与会话开关」；更新工具集/花名册相关描述、`selectedDefault` 示例、Install 段的 dsh 版本下限；新增「升级到 3.0.0」迁移段（§6.2 的六条：预设移除、`selectedDefault` 改 `standard`、旧 smart-memory 会话不可恢复、删 profile override、记忆数据不受影响、dsh 下限变化）；修正当前「standard 去掉 plan mode 组与 present」的过期描述。3.0.0 的 GitHub Release notes 写同样六条的精简版与本节链接。
- 记忆库（不删旧条目）：`bundled-smart-memory-preset`、`smart-memory-preset-composition-and-roster-drift` 需以新条目 supersede（或更新）说明「预设已废弃、纪律由插件 section 注入」；§1.2 引用的几条 work unit 是历史事实，保持不动。实现落地后按 `hypatia-memory` 协议写一条 design-decision 级新条目。
- 本设计文档：实现落地后把「状态」改为已实现并补实测行号/差异；开工中发现的事实回写到对应小节。

## 7. 测试与验收

**Host 单测（`node --test`）**

1. `memory-mode.js`：记录校验（只有 `enabled` 布尔有效，缺字段/字符串/`null` 视为无效并沿用上一条）；fold（无记录默认 on；多条取最后；坏记录不覆盖前一条有效值）；`loggableRanges`（§5.3 的时间线示例、从中间某水位开始、整段 off、off→on→off）。
2. discipline section：用假 `systemPrompt.section` 捕获注册（name/order/interpolate/text 函数）；on/off 文本切换与 retirement/replacement 行为；`cordis.patch.yml` 不再有 `preset-smart-memory` / `config.id: smart-memory`（`test/preset-rows.test.mjs` 或新增断言钉住，防止回潮）。
3. collector 门控：off 会话的 `session/event` 不调用写/ enqueue；`finalizeLiveSessions`/`backfillLiveSessions` 不补 off 区间且水位正确前移；on 记录后的消息从新基线开始；off 记录前的未写消息照常收尾。
4. consolidator/queue：off 会话的排队任务出队即丢；in-flight 不被打断；`hypatia_summarize` 工具与 `/hypatia-summarize` 命令在 off 会话返回 `memory-off` 原因。
5. `/memory` 命令：默认 on、off/on 写记录并返回成功文案、无参数/`status`、非法参数 error 且不写；setMemoryMode 幂等（重复写同值也追加记录，或优化为同值不写——选后者并在测试钉住）。
6. projection：注册参数（key 不冲突、schemas 可 parse）、fold 与 `modeOf` 一致、`wire.view` 值形状；`init` 返回 `{enabled:true}`。
7. client（如沿用现有测试方式）：chip 在 `useProjection` 为 `undefined` 时不渲染；on/off 渲染与 `aria-pressed`；点击调 `remote.commands.execute(sessionId, '/memory off', [])` 并处理 `ok:false`；`remote.commands` 缺失时不崩；zh/en 文案键齐全。

**集成验收（按 `dsh-plugin-sandboxed-verification-rule`：仓库外快照 + 独立 DSH_HOME + 独立端口，绝不碰 3080 的真实实例）**

- 用 standard 预设新开会话（不装预设行）：system prompt 里可见 `hypatia:memory-discipline` 纪律文本；工具集是 standard 的（含 `present`、`time-context`）。
- 同一会话中点 composer chip 关闭：在下一轮模型请求的 system 更新里看到 section 变为关闭声明；该会话之后不再产生 `msg-*`（查 hypatia storage / progress 行）；`/hypatia-summarize` 返回拒绝；再点开启后新消息恢复写入，off 期间的消息没有补写。
- 新建空白会话，**第一条消息之前**点 chip 关闭再发送：全程没有任何该会话的 `msg-*`、没有 recall 种子消息（查会话日志 `system/message` / 注入消息）、该轮 system 是关闭声明。
- 恢复（resume）一个曾关闭的会话：projection 仍为 off，纪律声明仍在、仍不写；fork 该会话：继承 off。
- 纯文本路径：在输入框敲 `/memory off` 与 `/memory on` 与点 chip 等价。
- 预设删除（§6.2）：仓库 `cordis.patch.yml` 无 `preset-smart-memory` 行；`node scripts/check-preset-rows.mjs` 只对 `compat-preset/` 的 preset 行做静态/解析检查且通过；profile 按迁移段清理后（`selectedDefault: standard`、override 删掉）新会话正常、无 preset 相关 warning；仅写 `selectedDefault: smart-memory` 的旧配置确实报 `agent-preset/not-found`（作为版本说明的依据记录一次即可）。
- 版本下限（§6.3）：在 `0.2.3-alpha.4` 线与当前 `0.3.0-rc.1` 上分别验证；对 `0.2.2-rc.5`（或 `0.1.7-rc.1`）验证 dsh 在安装/启动时拒绝该包而不是加载运行。
- compat-check 矩阵覆盖：`0.2.3-alpha.4`（下限）、当前 `0.3.0-rc.1`（及最新 0.3.0 rc）；0.1.7 / 0.2.0 / 0.2.1 / 0.2.2 不再测。

**验收硬条件**

- off 会话在任何路径（实时、启动 backfill、会话关闭 flush、HMR 重载后）都不产生 `msg-*`/`sum-*`/`wu-*`；且 on 恢复后不补写 off 区间。
- off 后模型可见的 system prompt 必须明确撤销纪律（不能只剩空串让旧纪律悬着）。
- 删预设后 standard 会话仍能完成一轮对话（真实会话验证，不只看 dump-config）。

## 8. 实施顺序（建议 PR 拆分）

1. **PR-1（Host 基础 + 版本下限）**：`src/discipline.js` + `src/memory-mode.js` + `src/index.js` 注册 section 与模式读取；`discipline` 配置开关；按 §6.3 抬高 `package.json` 的 dsh 版本区间、加 `@deepseek-ai/dsh-session-store` peer/devDep、更新 README Install 段与 compat-check 覆盖矩阵；单测。
2. **PR-2（门控）**：recall 惰性预载 + collector/queue/consolidator/on-demand 门控 + 水位区间；集成验收前两条场景先用手写的会话记录驱动（不依赖 UI）。
3. **PR-3（命令 + UI）**：`/memory` 命令；host projection；`MemoryModeChip` 组件与 `locales.ts`（`conversation.input.left`，空白新会话同样渲染）；client 单测。
4. **PR-4（删预设、文档与版本说明）**：删除 `cordis.patch.yml` 的 `preset-smart-memory` 整段；README 中英（预设置换、迁移段、版本说明、dsh 下限）；本机 profile 清理（`selectedDefault` 改 `standard`、删 override）；记忆条目 supersede/更新；3.0.0 版本号提交与 GitHub Release notes（人工写的 breaking 说明）。

## 9. 已决议与剩余待确认项

**已决议（2026-12-15）**：① 预设**一次性删除**并加版本说明（§6.2）；② dsh 下限提到 **`^0.2.3-alpha.4 || ^0.3.0-alpha.1`**（§6.3）；③ `conversation.input.left` 在空白新会话照常渲染——以 `dsh-video-studio` 的 `conversation.input.right`（`ModelChip` 无条件渲染、新对话也一直显示）对照实证（§5.5）；④ 开关走 `/memory` 命令，UI 经 `remote.commands.execute` 走同一路径，**不需要** HTTP route 备选。

剩余（实现细节级，不改变上面的方案）：

1. **子代理会话的继承语义**：父会话 off 时，subagent 子 agent 的 prompt 里纪律 section 不应再出现；分叉的 subagent 子会话是否携带父会话的 `memory-mode` 记录（日志 fork 会带；spawn 是否带需核对）。最低要求写进测试：off 会话派生的子代理不注入纪律、其产生的记忆写入也不落库（按 root session 的 mode 判断或按记录继承）。
2. **`discipline` 是否做成可关配置**：默认 true；有的用户可能不想让 standard 会话多这段。做成 config 开关成本低（§5.6），但会多一个用户可见设置项。
3. **投影 wire 在下限 `0.2.3-alpha.4` 客户端上的实测**（§7 矩阵）：`sessionProjections.register` + `wire` 能否正常下发并被 `useProjection` 读到；若该版本读不到，chip 退化为仅命令可用，Host 门控不受影响。
4. **Memory tab 联动**（off 时禁用总结按钮并显示说明）是否进 v1；服务端拒绝已足够安全。
5. **`summary` 标记**（projection 的 wire `summary`）与 KV cache：每次 toggle 会让 system prompt section 文本变化一次，随之 prefix 变化一次；这是可接受的一次性代价，但要确认不会因为 projection 的 summary 字段每轮重发而扰动上下文（投影本身不进模型消息面，属框架内部）。

## 10. 实现记录（3.0.0）

- **纪律与开关**：`src/discipline.js` 注册 `hypatia:memory-discipline`（`order =
  getSectionOrder('DEPLOYMENT_PERSONA_PREFIX') + 1`，`interpolate: false`）；`discipline`
  配置项（默认 `true`，volatile）关掉时该 section 返回空串。`src/memory-mode.js` 提供
  记录校验、`modeFromEvents`、`loggableRanges`、`eventsInRanges` 与 `createMemoryMode`
  缓存；`src/memory-command.js` 注册 `/memory`（同值写入为 no-op，重复 `/memory off`
  不追加记录）；`src/memory-projection.js` 注册 `hypatiaMemoryMode` projection；
  `src/client/MemoryModeChip.tsx` 注册在 `conversation.input.left`，经
  `remote.commands.execute` 调用同一 `/memory on|off` 路径。
- **门控实现**：`src/recall.js` 改为 `agent/pre-step` 惰性注入：先
  `await next()`，再按当时 `modeOf(session)` 决定是否把种子追加到 `decision.messages`。
  种子是否已在上下文中按**当前 surface**（`session.surface.nodes` + `eventAt`）判断，
  而不是按全量日志：fork / 插件重载若前缀仍带种子则不重复注入；compaction 摘要掉种子后
  （旧事件仍在 append-only 日志里）在下一个允许的 pre-step 用当前最新的 rules/taboos
  重注入一次（见 §9.5）。collector 的
  `enqueueUnlogged` 用 `loggableRanges` 裁掉首尾 off 段；队列的 `(kind, session)` 单
  range 合并无法表达多个不相交 on 区间，因此 log-message / consolidate 执行器都再用
  同一 fold 过滤事件（中间 off 段不进入 msg-* 或 transcript），消息序号按 on 消息
  稠密计数；纯 off 区间直接前移水位。consolidate/cascade/session-node 在出队时检查
  `modeOf(session)` 并丢弃；`memory-off` 是 `/hypatia-summarize` 与
  `hypatia_summarize` 的拒绝原因。consolidator / queue 已开始的执行允许完成。
- **子代理与 fork（§9.1 决议）**：带继承前缀的 fork 随日志前缀自动继承记录；新
  spawn 的子代理没有继承前缀，`session/created` 后在微任务里把父会话当时的有效模式
  写成一条显式 `memory-mode` 记录（`freshChildInheritedMode`）。没有自身记录的子会话
  也会通过 `modeOf` 同步回退到当前父会话；子会话自己的显式记录（如在子会话执行
  `/memory`）压过继承。未在创建时解析到父会话的异常路径保持默认 on，不猜 off。
- **§9.2 `discipline` 配置**：采纳为 volatile 布尔（默认 `true`）；不新增部署级
  `memoryMode` 默认值配置——会话记录是绝对布尔，无记录默认 on，留待 3.x 真正需要时再
  加。
- **§9.3 projection**：`hypatiaMemoryMode` 在 0.3.0-rc.2 上经 `sessionProjections`
  注册并随会话快照下发（集成验证见发布记录）；没有该服务时只退化为 chip 不显示，
  Host 门控不依赖 projection。
- **§9.4 Memory tab**：v1 未做 off 时禁用总结按钮的 UI 联动；服务端 `memory-off` 拒绝
  兜底，标签页仍可读已写内容。
- **§9.5 recall 种子与 system prompt section（2026-12-16 重议）**：**不迁**
  system section，也不再把迁移列为 3.1 待办；3.0.0 内把真正的缺陷——种子被 compaction
  摘要掉——在 user-role 上下文层修掉。
  - **唯一站得住的动机是 compaction 耐久性**：DSH 的 `selectCompactableRange` 只保护
    surface 节点 0 的 system head，早先的 user-role 种子落在压缩区间内、会被有损摘要
    替换；admitted system section 则由 `sectionAdmissions` 在 compaction 后重建回头部
    （`needsRebuild`）。原待办列的三条理由都不成立：插件注入的 `user/message`
    （`source.kind !== 'user'`）在 UI 里是 context 节点，不是假用户气泡，DSH 自己的
    runtime/time context 也是 user-role 快照；种子只注入一次、内容固定，不会比 system
    section 更扰动缓存；DSH 不删除已 admitted 的 system 文本，只会追加替换/撤销通知，
    「off 自动消失」与既定「已注入种子不撤回」相悖。
  - **角色分类**：system section 是同步、harness 拥有的守则（`hypatia:memory-discipline`
    应在那里）；recall 种子是运行时取回的数据，当前用户指令可以压过它，留在 user-role
    上下文层。且 section 的 `text` provider 在 `agent/pre-step` 之前同步求值，异步
    hypatia 查询要进首个 system head，需要预取竞态或绕注册接口的
    `system-prompt/assemble` waterfall，还要给没有 `systemPrompt` 的下限宿主保留回退路径。
  - **实现**：`src/recall.js` 的 `hasRecallSeed(session)` 改看当前 surface
    （`surface.nodes` + `eventAt`；无 surface 的旧会话/测试夹具回退到 `snapshotEvents`）。
    每会话状态机 `seeded` / `spent`：首个 pre-step 按当刻 mode 与 config 决定；off/disabled
    或首次允许却没有内容可注入即 `spent`，此后不再重试。已 `seeded` 的会话一旦当前
    surface 上不再有种子（compaction 或 rewind 把它 shadow 掉），在下一个 mode on 的
    pre-step 重新查询当前 rules/taboos 并注入；重注入后前缀恢复稳定。off 期间不注入；
    compaction 后仍 off 的，等切回 on 的下一次 pre-step 再补。由
    `test/recall.test.mjs` 钉住：被 compaction 遮蔽的种子重注入且取最新规则、重注入按
    mode 门控且切回 on 后恢复、首步 off 的会话终身不补种、前缀仍带种子的 fork/重载不重复注入。
  - issue #19 的 recall 条目同步改写为「种子跨 compaction 保留」，不再提迁 system section。
- **兼容与依赖**：dsh 下限 `^0.2.3-alpha.4 || ^0.3.0-alpha.1`；删除
  `session.modelCatalog` 旧 rail 与 Settings tab 回退；React peer
  `^18.2.0 || ^19.0.0`；`package-lock.json` 随 0.3 线重生。hypatia 下限 **4.1.0**
  （`--version` 检查，低于下限报 `VERSION_TOO_OLD`；4.1.0 同时提供 mcp /
  knowledge-update / knowledge-delete / --no-embed / --exclude-tags），无自动
  MCP→CLI 回退，`transport: 'cli'` 为显式排障。`knowledge-update` 只用于会话节点
  标题原地刷新（只传 `data` 与 `embed: false`，正文取非空 trim；消息 / 摘要 / 工作
  单元仍按名字不可变）。
- **真机隔离宿主实测（2026-12-15，0.3.0-rc.1 线）**：按
  `dsh-plugin-sandboxed-verification-rule` 在仓库外快照 + tarball 安装到独立
  `DSH_HOME` / 独立 `HOME`（hypatia shelf 也为一次性默认 shelf）+ 端口 `34791`，
  用 `@deepseek-ai/dsh-llm-mock` 的 mock/mock 路由驱动，真机本地 headless Chrome
  (独立 profile，CDP) 操作真实 Web UI，未使用 3080 实例，也未使用 VM 的 Chrome
  （`chrome-vm` 的 `127.0.0.1` 是 VM 回环，不是真机）。
  - `dump-config` 只有 `hypatia-auto-memory` 行，无 `preset-smart-memory`；
    标准模式会话的 request/header 工具表含 `present`、`hypatia_summarize`、
    `subagent` 等，system/message 含 `hypatia:memory-discipline` 完整文本；
    time-context 作为 user 上下文注入。
  - 空白新会话在发第一条消息前点 composer chip 关闭：chip `aria-pressed=false`、
    文案「记忆：关」，日志写入 `plugin:dsh-hypatia-auto-memory/memory-mode
    {enabled:false}` 与成功的 `command/done`；首轮 system/message 仅含关闭声明，
    没有 recall 种子；hypatia shelf 无该会话 msg-*，progress `lastLoggedSeq` 只
    前移到 off 边界（无补写）。
  - 同一会话点开 chip 后再发消息：system 更新为完整纪律文本，shelf 只出现 on 之后
    的 `msg-*`（off 区间消息未出现），序号从 0 起稠密；`/hypatia-summarize` 在 off
    时返回 `memory-off` 且 tasks 表为空；刷新页面（resume）后 chip 仍为关。
  - 验收后的宿主与真机 headless Chrome 进程全部停止：`lsof` 确认 34791/9333
    无监听，无孤儿进程。
  - 0.2.3-alpha.4 下限：用该线 npm 包在独立 `DSH_HOME` 安装同一 tarball，
    `--dump-config` 只列出 `hypatia-auto-memory`（无 smart-memory），并用
    `npx @deepseek-ai/dsh@0.2.3-alpha.4 web --no-open --port 34792` 起活成功、
    端口正常监听后停止；该线未配 mock 模型，未跑完整对话 turn（完整 UI turn 在
    0.3.0-rc.1 线完成）。

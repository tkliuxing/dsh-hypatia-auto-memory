# 兼容性检测（compat-check）预设

`dsh-hypatia-auto-memory` 维护者专用的本地 bundle：一个只做「上游兼容巡检」的 agent 预设。
它从插件随包发布的 `长程记忆`（`smart-memory`）预设裁剪而来，**不在** `../cordis.patch.yml`
里，因此不会随 npm 包发给插件的其他用户。

## 装

```sh
dsh plugin --profile web add link:/abs/path/to/dsh-hypatia-auto-memory/compat-preset
```

装完在新会话的预设选择器末尾出现（`dsh-presets-hidden` 会把新出现的自定义预设自动追加到
现有顺序末尾）。看板卡片的 `mode` 填 `compat-check`。

## 和 长程记忆 的差别

保留：persona（换成巡检纪律）、AGENTS.md 注入、bash/pwsh、文件读写、grep/glob、后台任务、
skill 加载、上下文压缩、todo。

去掉：

| 去掉的 | 理由 |
|---|---|
| `tool-subagent*` / `workflow-ptc` / `tool-workflow` | 巡检是单线任务，开子代理只会翻倍成本 |
| `tool-web` | 上游证据走 `git` / `npm` / `gh` / `curl`，搜索结果不是判据 |
| `tool-ask-user` | 定时卡片没有人可问，问了只会卡住 |
| `tool-goal` / `command-goal` | 一轮巡检有明确终点，不需要跨轮目标续跑 |
| `command-compact` | 压缩自动发生，定时卡片里没人敲 `/compact` |
| `skill-filesystem` | 这一项去掉了 `~/.agents/skills` 与随包 skills 里的 40 多个技能（docx / pdf / obsidian / video / antd…），目录里只留插件在 Host 层注册的 `hypatia-memory` / `hypatia` / `hypatia-dream` |

`tool-skill` 保留：`hypatia-memory` 里有 JSE 查询配方与 scope 规则，读水位表时用得上。
浏览器端到端不依赖 `agent-browser` 技能，persona 里给了 `open → snapshot → screenshot` 的最小配方。

## 兼容性：预设行只能是包根

`config.plugins` 的每一行都是 loader entry，`name` 必须能作为模块解析，因此**只能写包根**：
`@deepseek-ai/dsh-tool-subagent-control`，不能写
`@deepseek-ai/dsh-tool-subagent-control/list-agents`。

这条不是风格问题。dsh 0.2.1 起不再发布「按工具拆分的子路径导出」——上游提交 `4df09d37d5`
（2026-10-17，*register shared control tools together*）删掉了 `./list-agents` 这个 export，
把 `send_message` / `interrupt_agent` / `list_agents` 合并进同一个插件的 `apply()`。
所以这种 `包名/工具名` 的行 import 会拒绝、fiber 永远建不起来，注册表把整份预设标成
invalid，**任何**用该预设新建的会话都直接失败：

```
agent-preset/invalid: <row id> (@scope/package/tool): never started
```

dsh-hypatia-auto-memory 2.4.4 就是这样踩的（`长程记忆` 里残留一行
`tool-subagent-list-agents`），2.4.5 删掉。工具本身没消失：一个插件行就覆盖了三个工具。

守卫有两处：仓库根 `test/preset-rows.test.mjs`（行不是包根就红）、
`scripts/check-preset-rows.mjs`（升级 dsh 后按当前安装把每一行真解析一遍；
没有可解析的安装时报 `UNKNOWN` 而不是通过）。定时巡检卡里也把这一步放进 T1。

## 改

改 persona 或增删工具直接编辑 `cordis.patch.yml`，然后在 Web 的「插件」页重启该 bundle
（或重启宿主）；profile 里存的是 `link:` 指向这个目录，不需要重新安装。

# 刷新链路继续优化与验收（2026-12-01）

本轮基线是本轮开始时的工作区，**已经包含此前优化，不是最初未优化版本**。刷新有小幅改善，但仍有反向样本；没有宣称启动、Token 和任务耗时全部达标。

## 源码及修复

`D:\CodeBuddy-v1`，`main@77db4b63cb9bdef191d3ba9bb60142bf36373adb`，开始时 171 条 dirty 状态记录。保留其他改动，没有新建分支、提交、推送、安装依赖或替换已安装版。

- `runtime/compat.mjs`：原生历史检查后，只有确实需要核对中断来源时才重新读取完整 updates。普通完成不再额外复制整份工具历史。仍在异步检查后读取最新请求，不将旧中断归到新消息。执行、权限、持久化、ACP 和 owner 不变。
- `ui/desktop/src/components/ConversationTimeline.tsx`：时间轴和单个预览按钮使用 memo；按钮接收稳定的基本值，滚动只更新可见性变化的按钮，回复变化仍刷新预览，不重建所有 Tooltip 子树。
- 回归：`runtime/tests/main-conversation.test.mjs`、`ui/desktop/src/components/ConversationTimeline.test.tsx`。验证正常加载没有多余复制、中断检查期间新请求受保护、可见性变化仅更新四个受影响按钮，以及预览文本更新和稳定消息 ID 导航。

## 证据与对照

初步剖析中，后端完整加载约 360–505 ms，客户端 store ready 约 2090–2400 ms；React 工作在一次带剖析刷新中累计约 1589 ms。React 内部时间相互嵌套，不能相加。组件探针记录时间轴约 195 ms 首次挂载及约 74/93 ms 后续更新。临时探针因 CRLF 匹配错误曾导致编译失败，已恢复、修正并移除；这不是产品原有失败。

真实 Electron 使用官方 `scripts/start-harness-preview.cjs` 入口、同一隔离 profile 和 2514 条消息/3125 条更新的历史。每轮正常关闭再启动，按 before/after/after/before/before/after 切换本轮两份产品源码；首次打开预热后测刷新和重开。计时不并行运行构建检查。机器其他活动未隔离，样本各三次，不代表冷启动或普遍性能保证。

| 场景 | 修改前各轮 ms | 修改后各轮 ms | 中位数变化 |
| --- | --- | --- | --- |
| 刷新至历史和输入框可用 | 4227 / 3270 / 3782 | 3250 / 4027 / 3349 | 3782 → 3349，减少 11.4% |
| 从历史页重开缓存会话 | 1006 / 922 / 1058 | 948 / 1046 / 895 | 1006 → 948，减少 5.8% |
| 对应刷新后端加载 | 254 / 333 / 337 | 226 / 266 / 236 | 333 → 236 ms |
| 后端 recoveryAndRun 阶段 | 58 / 79 / 75 | 0 / 0 / 0 | 毫秒取整，不代表绝对零开销 |

第二组修改后 4027 ms 慢于修改前 3270 ms，明确保留。后端减少复制有确定证据，但不能把完整刷新差额全部归因于该修复。所有六轮末尾距离小于 4 px。

20 次不刷新连续重开、强制 GC：JS 堆 86.84 → 88.47 MB，Chromium 原生堆 7.28 → 7.36 MB，DOM 853 → 852，监听器 601 → 593。仅有限交互测试，不等于多日或所有长任务零泄漏。

## 检查与未通过项

已有 Node 24.20.0；以下 Node 使用其完整路径执行。

| 命令 | 退出码 / 结果 |
| --- | --- |
| `node --test runtime/tests/main-conversation.test.mjs runtime/tests/ordinary-chat-failure-replay.test.mjs runtime/tests/history-replay-compaction.test.mjs runtime/tests/history-image-loading.test.mjs runtime/tests/harness-authority-acp.test.mjs` | 1；52/53 通过，包含本轮新增恢复回归 |
| `node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/components/ConversationTimeline.test.tsx src/components/BaseChat.readonly.test.tsx`，cwd ui/desktop | 0；29/29 |
| 同入口单独重跑 `src/components/ConversationTimeline.test.tsx`，补充预览更新断言后 | 0；2/2 |
| `node ../node_modules/typescript/bin/tsc --noEmit` | 0 |
| `node ../node_modules/eslint/bin/eslint.js src/components/ConversationTimeline.tsx src/components/ConversationTimeline.test.tsx --max-warnings 0` | 0 |

后端未通过的是既有 `one main conversation survives concurrent opens and reopening; only its tool recalls approved workspace memories`：构造的 ordinary 会话未保存进 Store，现有权限检查返回 `workspace_identity_unavailable`。精确恢复本轮修改前 compat 后，单独执行该旧用例仍退出 1（`unrelated-baseline.log`）。未放宽权限或修改该旧用例；不宣称集中门禁全部通过。

新增后端回归在修复前因额外读取 1 次而失败；时间轴回归在修复前因重绘 8 个而非受影响的 4 个按钮失败。修复后均通过，保留失败证据。启动、模型 Token 与完整任务耗时本轮未重测；没有新模型调用或重跑旧评测。

证据保留在 `.local/performance-load-20261201/`，不纳入提交。此次交付为工作区源码和开发入口验收，不是安装包。

## 最终桌面验收与证据边界

六轮计时脚本 `compare.cjs` 退出 1：六轮计时和交互断言已完成，随后 Playwright 截图等待字体超时。该失败保留在 `failure.json`，不能将整条命令记为通过。随后仅复验交互，`accept-interactions.cjs` 退出 0：真实桌面的历史切换、时间轴提示和跳转、向上加载、会话搜索均通过，无页面错误、无模型调用。通过原生 CDP 截图并人工核对 `acceptance.png`；字体状态为 loaded。未重跑六轮计时。

最终预览来自当前工作区，已正常关闭，启动回执为 stopped、desktopExitCode 0。四个修改文件的 SHA256 已与 `source-identity.json` 核对一致，临时 BaseChat 探针已精确还原。源码身份为 `77db4b63cb9bdef191d3ba9bb60142bf36373adb` 加本地未提交修改；未提交、未推送、未替换安装版。

# 性能补验与安装器占用调查（2026-12-01）

状态：局部缺陷已修复并验收，整体性能目标仍未全部达标。

## 源码与实际改动

目录 `D:\CodeBuddy-v1`，分支 `main`，revision `77db4b63cb9bdef191d3ba9bb60142bf36373adb`，开始及文档落盘前均有 178 条 dirty 记录。保留其他未提交改动，无提交、推送、安装依赖或发布。桌面来自该目录官方 `scripts/start-harness-preview.cjs`，使用已有隔离 profile；不是安装版验收。

- `ui/desktop/src/components/ToolCallExpandable.tsx`：从未展开的折叠项不再挂载 CollapsibleContent，避免 Radix 对隐藏内容执行布局测量。首次展开后保留既有状态行为。文件 SHA256：`361916a5b8bf25a1ba1d12c4d7017278f5eaba20a8ea90a662ca19a3ce06c7bd`。
- `runtime/tests/main-conversation.test.mjs`：补验未持久化会话遭拒，再将普通会话写入隔离 store 后检查工具权限。仅新增两行；未削弱实际权限校验，保留本文件此前改动。
- 本轮未改扫描机制、启动配置、模型提示词、官方 Harness 核心或安装器源码。

## 自动验证

命令中的 `node` 使用现有 Node 24.20.0；证据保留于 `.local/performance-audit-20261201/`。

| 命令/范围 | 实际结果 |
| --- | --- |
| `node --test runtime/tests/main-conversation.test.mjs runtime/tests/ordinary-chat-failure-replay.test.mjs runtime/tests/history-replay-compaction.test.mjs runtime/tests/history-image-loading.test.mjs runtime/tests/harness-authority-acp.test.mjs runtime/tests/project-folders.test.mjs runtime/tests/harness-server-startup.test.mjs runtime/tests/native-session-release.test.mjs runtime/tests/session-deletion.test.mjs runtime/tests/shell-description.test.mjs runtime/tests/extension-sync-latency.test.mjs` | 首次 79/80，退出 1；失败为测试夹具调用错误，修正后单独重跑 main-conversation，6/6，退出 0；不是一次全绿运行 |
| `node ui/node_modules/vitest/vitest.mjs run --root ui/desktop --maxWorkers=1 --reporter=verbose src/components/ProgressiveMessageList.test.tsx src/components/ToolCallExpandable.test.tsx src/components/ToolCallWithResponse.test.tsx src/components/ThinkingContent.test.tsx` | 修复后 142/142，退出 0，61.80 秒 |
| BaseChat、ConversationTimeline 两个组件测试 | 29/29，退出 0 |
| 修复前另外四个组件测试文件 | 174/175，退出 1；100 工具记录用例超时；该受影响用例已纳入上述最终 142 项 |
| 桌面目录执行 `node ../node_modules/typescript/bin/tsc --noEmit` | 退出 0 |
| 桌面目录执行 `node ../node_modules/eslint/bin/eslint.js src/components/ToolCallExpandable.tsx --max-warnings 0` | 退出 0 |
| 两个改动文件的 `git diff --check` | 退出 0，仅 CRLF 提示 |

100 工具组件用例修复前独立运行耗时 17.77 秒并超时；修复后独立运行 1.22 秒，最终相关套件内 0.712 秒。测试环境存在波动，这不是桌面速度提升倍数。首批六文件测试约 114 秒无结果后仅停止本次所属进程；其他会话的长期运行 Vitest 未停止。

## 真实桌面与稳定性

证据目录 `.local/performance-finish-20261201/`。无模型调用。隔离 profile 中长会话约 2514 条消息，短会话 60 条消息。

| 本轮单次观测 | 毫秒 |
| --- | ---: |
| 启动至可用 | 44220 |
| 首开长会话 | 4356 |
| 刷新 | 4223 |
| 再次打开 | 750 |

该单次运行不能与旧中位数构成因果对照，启动未证明改善。另一次慢启动日志约 158 秒，原因尚未确证。准备阶段独立测量：SDK 编译 7296 毫秒、语言资源 1345 毫秒，二者并行总计 7296 毫秒；没有把缓存较短步骤冒充关键路径优化。

真实桌面连续 60 轮长短会话切换（120 次打开）：第 20/40/60 轮 GC 后 JS heap 分别 93,392,376 / 92,844,952 / 92,441,576 字节，DOM 均 1403，监听器均 840。第 0 轮只缓存长会话，不能与双会话缓存后的数据直接认定泄漏。未发现本次循环持续累积，不能据此保证多日运行零泄漏。

时间线键盘焦点、定位较早消息、滚动和会话搜索已通过。综合脚本因测试选择器匹配缓存会话而退出 1，不能记作整套 PASS。100 工具补验先后修正夹具 `userVisible:false`、虚拟列表不应同时挂载全部记录的错误断言、以及标签与容器选择器混淆；未修改产品可见性/虚拟化规则以迎合测试。

最终 `node .local/performance-finish-20261201/accept-tools-receipt.cjs` 退出 0：通过真实 Electron 窗口滚动访问 100 个唯一工具记录，展开单条 `done` 回执，折叠后重新展开；组展开观测 850 毫秒，无页面错误。见 `tools-acceptance.json/png`。窗口正常关闭，预览退出 0，launch receipt 为 stopped。

## 尚未达标

最后有效模型对照仍是旧批次：JSON 26.88→24.51 秒、55609→29198 Token；代码修复 18.94→23.37 秒、56309→51691 Token。合计 Token 下降约 27.7%，耗时反而增加约 4.5%。本轮只做离线复核，仍看到环境预查和重复运行相同断言；没有新调用或新模型收益证据。已授权额度用尽，不重跑原评测、不增加隐藏费用。启动波动、模型重复步骤、稳定任务耗时及多日内存仍是待办，不能宣称全目标完成。

## 新问题：安装包无法删除

截图为删除 `.exe` 时的文件占用提示，不是软件卸载失败。只读检查发现桌面同名包 `CodeBuddy-1.43.21-windows-x64-20261124.exe` 的 PID 1412 及临时子进程 27304 自 18:53:46 起存活，均无可见主窗口。截图资源管理器在微信目录，尚未建立该文件与当前桌面副本的同一性。

当次内层安装日志 `Setup Log 2026-12-01 #002.txt`：18:55:53 安装成功，18:55:57 Deinitializing Setup / Log closed；外层启动器却仍存活。安装已完成而外层残留是当前直接证据，具体退出缺陷仍需隔离复现。源码已设置 `nowait postinstall` 和外层 `DisableFinishedPage=yes`，不能归因于漏写 nowait。[Inno 官方说明](https://jrsoftware.org/ishelp/topic_setup_disablefinishedpage.htm)定义后者在安装完成后直接关闭安装程序。

本轮没有结束这些用户进程、删除安装包、卸载软件或修改安装目录。临时处理应先核对完整路径和安装完成状态，再结束对应残留安装器后删除安装包；不要批量结束 CodeBuddy、Node 或 Electron。调查证据为 `installer-retention.json`，尚未修复或重新打包该安装器。

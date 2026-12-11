# CodeBuddy 性能回退复测

## 启动

启动恢复过去按会话逐一写回保存过的输入队列。一次写入会原子替换整份历史库，所以已保存队列的会话越多，启动重复写盘越多。现在仍按原规则暂停队列、递增版本和标记不确定的输入，合并为一次提交。写入草稿只包含队列字段，故障测试覆盖磁盘错误后重新打开和重试。

32 个有队列的历史会话，种子库为 16,274,615 字节。服务从加载源码到本机状态接口可用的三组用时为 **5.76→2.25、4.31→2.32、3.79→2.08 秒**。中位数 **4.31→2.25 秒**，三组恢复提交均为 **32→1**。队列字段及历史逐项一致。

空档案两侧都没有队列提交。六组启动用时为 **1.90→2.43、1.80→1.78、1.62→2.13、1.58→1.49、1.60→1.82、1.64→1.59 秒**，中位数 **1.63→1.80 秒**。排队恢复不适用于空档案，现有测量的时间差主要落在源码导入和原生服务准备阶段。空档案启动未通过非退步验收。安装版尚缺同源构建的配对数据。[启动阶段原始数据](D:/CodeBuddy-v1/.local/performance-balanced-20261202)

## 会话加载

时间线只准备每轮实际显示的提问和最后一条可见回复。2,514 条消息的独立测试中位数 **73.61→0.87 毫秒**，20,000 条为 **609.76→7.24 毫秒**。40 组交替采样的完整摘要逐项相同。[摘要对照](D:/CodeBuddy-v1/.local/performance-balanced-20261202/timeline-compare.json)

真实 Windows Electron 中使用 2,514 条消息的同一隔离档案。只切换时间线代码，后端、档案、启动参数和所属工作区固定。两组顺序分别为旧→新与新→旧，表中均按旧→新展示。R1 是单独完成的初轮。该轮第二组未能等到重新加载后的输入框，结束时只保留已完成记录。

| 指标，秒 | R1 已完成组 | R2 第 1 组 | R2 第 2 组 |
| --- | ---: | ---: | ---: |
| 首页渲染至可输入 | 1.68→1.89 | 2.26→2.23 | 2.13→2.36 |
| 从历史入口打开可操作 | 2.91→1.50 | 2.60→2.15 | 2.05→2.11 |
| 刷新至可操作 | 3.39→3.07 | 3.54→3.56 | 3.84→3.39 |
| 重新打开可操作 | 1.18→1.06 | 2.01→1.75 | 1.24→1.71 |

R2 两组中点为首页 **2.19→2.30 秒**、打开 **2.33→2.13 秒**、刷新 **3.69→3.48 秒**、重开 **1.62→1.73 秒**。真实窗口打开、刷新和重开都回到底部，距底约 0.67 像素。126 轮的首轮摘要内容正确，键盘跳到第 125 轮已验证。另一次向首轮发送键盘跳转时测试在 40 秒超时。源码会从目标轮一直挂载到末尾，第一轮跳转的卡顿仍有待消除。[初轮记录](D:/CodeBuddy-v1/.local/performance-balanced-20261202/desktop-e2e-retry.json) · [R2 完整测试](D:/CodeBuddy-v1/.local/performance-balanced-20261202/desktop-e2e-final.json) · [首轮跳转超时](D:/CodeBuddy-v1/.local/performance-balanced-20261202/desktop-e2e-confirm.json)

## 任务耗时

技能目录仍在使用前核对当前策略、文件变更和真实路径。扫描复用目录项的类型，只在需要时跟随链接。每批最多并行查 8 个文件，结果保持优先级及名称顺序。144 项的独立扫描中位数 **47.58→14.24 ms**，P95 **63.09→17.77 ms**，完整结果的哈希相同。

用真实 Harness 和本机可控模型接口固定 21 次主请求、160 次成功读取，独立校验运行结果。144 项配置的目录扫描累计用时中位数 **2.26→0.82 秒**。整任务四组分别为 **9.15→8.65、7.15→8.96、7.19→6.64、5.39→5.57 秒**，中位数 **7.17→7.64 秒**。空技能目录整任务三组为 **6.63→6.09、4.44→4.63、4.18→4.24 秒**，中位数 **4.44→4.63 秒**。本机慢组主要增加在两次模型请求之间。该间隔包括原生工具执行、回执保存和下一次请求组装，现有记录不能进一步归因。

## 长时间运行

流式展示过去会在会话存续期间保留所有已处理的紧急通知 ID。现在只保留当前轮次的数据。回归用例验证相同提示 ID 在下一轮出现时立即显示，同时卸载后没有剩余动画计时器。输入队列在同会话最后一个操作结束后清除串行队列引用。并发回归模拟首个操作失败与后续操作等待，并轮询另外 128 个会话。旧版保留 **129** 个已完成队列引用，新版为 **0**。[旧版失败记录](D:/CodeBuddy-v1/.local/performance-balanced-20261202/queue-baseline-test.log)

当前原生路径通过隔离压力测试，共运行 **512 轮、480 次工具调用和 573 次本机模型请求**。重开恢复 **5,129 条原生事件**。结束时运行、审批、工具回执和子任务关联均为 0，最后一轮结束回调被回收。强制 GC 后 JS 堆从 **47.13 MiB** 增至 **68.62 MiB**，历史仍保留时空闲测得 **68.60 MiB**。这组结果确认临时资源回收，长期内存上界仍需多日及多窗口数据。[原生压力测试](D:/CodeBuddy-v1/.local/performance-balanced-20261202/extended-after.json)

## 真实 Token

复核以前已经保存的模型用量回执。耗费较高的两组 JSON 任务，主请求从 **4→8** 和 **4→7**，总 Token **27,359→60,025** 和 **27,639→52,706**。其中一组的首条系统指引由 4,172 缩短到 3,677 字符。轨迹仍出现多余预查、首次验证同时输出键不匹配和成功、再次验证及读回。每个追加请求都会携带此前的对话和工具结果，额外往返抵消了首条指引的缩减。

另一组历史代码修复的主请求数均为 7，总 Token 为 **56,309→51,691**，但缓存命中的输入由 **43,008→32,512**，未命中的输入由 **11,421→17,294**。无具体网关账单，能确认的是用量结构变化。此次付费模型请求为 0，同一 160 工具的本机请求字节相等。当前版本的真实 Token 降幅和稳定减少额外步骤仍未验收。[高消耗对照](D:/CodeBuddy-v1/docs/performance-rounds-2026-12-01.zh-CN.md) · [缓存用量回执](D:/CodeBuddy-v1/.local/performance-balanced-20261202/model-audit.json) · [DeepSeek 上下文缓存](https://api-docs.deepseek.com/guides/kv_cache/)

## 构建和验收记录

在 `D:\CodeBuddy-v1` 的 `main` 上实施，HEAD 为 `77db4b63cb9bdef191d3ba9bb60142bf36373adb`，同时保留既有未提交改动。Node 24.20.0，桌面为官方预览启动器生成的本地构建。改动未提交或推送。配对范围为本轮改动前的文件快照及本轮源码。

实现集中在输入队列和存储、技能目录、会话时间线及流式展示。MCP 旧用例改为断言现行延迟发现合同，初始请求只提供服务名，显式发现后才有工具元数据。相关代码见 [input-queue.mjs](D:/CodeBuddy-v1/runtime/input-queue.mjs:45)、[store.mjs](D:/CodeBuddy-v1/runtime/store.mjs:125)、[skill-catalog.mjs](D:/CodeBuddy-v1/runtime/harness/skill-catalog.mjs:118)、[ConversationTimeline.tsx](D:/CodeBuddy-v1/ui/desktop/src/components/ConversationTimeline.tsx:14)、[useOrderedToolPresentation.ts](D:/CodeBuddy-v1/ui/desktop/src/components/useOrderedToolPresentation.ts:108)、[MCP 回归](D:/CodeBuddy-v1/runtime/harness/test/mcp-background-startup.test.mjs)。

| 命令与范围 | 结果 |
| --- | --- |
| `node --expose-gc --test --test-concurrency=1 runtime/tests/input-queue.test.mjs runtime/tests/session-persistence.test.mjs runtime/tests/harness-server-startup.test.mjs runtime/tests/shared-skills.test.mjs runtime/tests/toolbox-hot-update.test.mjs runtime/harness/test/skill-discovery.test.mjs runtime/harness/test/mcp-background-startup.test.mjs runtime/tests/model-transport-retention.test.mjs` | 69/69，退出码 0 |
| 在 `ui/desktop` 执行 `node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/components/ConversationTimeline.test.tsx src/components/BaseChat.readonly.test.tsx src/components/SessionDraftBoundary.test.tsx src/components/ProgressiveMessageList.test.tsx src/components/useOrderedToolPresentation.test.tsx` | 118/118，退出码 0。调整通知集合初始化后重跑两个受影响目标 18/18，退出码 0 |
| 在 `ui/desktop` 执行 `node ../node_modules/typescript/bin/tsc --noEmit` 及对四个受影响 TS 文件执行 ESLint `--max-warnings 0` | 最终均退出 0。初次 ESLint 的 Hook 依赖告警已修复 |
| `node --expose-gc .local/performance-balanced-20261202/native-soak.mjs after --soak` | 512 轮压测通过，退出码 0 |
| `node .local/performance-balanced-20261202/desktop-bench.cjs accepted` | 最终源码隔离桌面流程通过，退出码 0。窗口和本轮预览进程已关闭 |

R2 使用的运行时哈希为 `b593b09c30b47468eb452ed61bdf5c2b3a7cc24061520f71a41c240c20a4b975`。最终桌面复验使用 `83fcf830e7f03330cdd303bb3cd7bd6efdc44724fb9da6c043c4d74848b9faa0`，启动时运行和当前哈希一致。最终时间线源码 SHA-256 为 `0d7f6d2467bf372452db78d1e4c1aa72465175bca5b3e00fde01f6c1acf7f91e`。[最终桌面回执](D:/CodeBuddy-v1/.local/performance-balanced-20261202/desktop-e2e-accepted.json) · [后端测试](D:/CodeBuddy-v1/.local/performance-balanced-20261202/runtime-tests-checked.log) · [桌面组件测试](D:/CodeBuddy-v1/.local/performance-balanced-20261202/ui-tests-final.log)

## 长会话跳转与工具返回处理复验

本轮在原工作区 main 的未提交源码上实施，提交为 77db4b63cb9bdef191d3ba9bb60142bf36373adb。保留了两处修改。历史时间线保留定位锚点，目标、末尾和进入视口的轮次渲染正文。全文搜索临时展开正文，关闭后释放仅为搜索展开的内容。工具回执通过原生带角色范围的注册表读取名称，下一步需要工具参数时仍取正式 schema。没有跨事件缓存权限或工具列表。

旧桌面记录在 40 秒内未完成第一轮跳转。相同 2,514 条消息和 126 轮，三个新窗口首次跳到第一轮分别用 1.04、0.88、0.98 秒。第一窗先访问了近期轮次，后两窗直接跳到首轮。最终窗口按首轮、中段和末轮往返十次，每次断言实际消息及锚点在视口内。挂载的消息节点从 34 到 74 再到 94，随后七次均为 94。首次打开、刷新、重开后的距底均小于 1 像素。此窗口从启动预览到可输入为 32.79 秒，首开、刷新、重开为 2.87、3.26、1.63 秒。首次脚本因中文菜单编码错误卡在入口，已另存失败并修正。 [Electron](D:/CodeBuddy-v1/.local/performance-balanced-20261202/desktop-e2e-navigation-final.json) · [40 s](D:/CodeBuddy-v1/.local/performance-balanced-20261202/desktop-e2e-confirm.json)

每组 160 个不同文件的真实原生读取和 21 次可控本机主请求。空技能目录两组整任务为 4.19→3.87、3.95→3.67 秒，144 项目录为 4.36→4.26、4.10→3.74 秒。四组全量工具 schema 快照调用数均由 564 降到 63，每组逐次请求体长度和独立回执数对齐。该测试未使用付费推理。 [AB/BA](D:/CodeBuddy-v1/.local/performance-balanced-20261202/registry-task.mjs)

### 没有采纳的实验

全新档案只验证默认待启用工具的候选少读一个 5,457,408 字节程序。四组服务就绪为 1.51→1.64、1.56→1.49、1.63→1.74、1.59→1.54 秒。另一候选并发拉取翻译和应用模块。三组首页可输入为 1.65→1.87、1.73→1.58、1.61→1.58 秒，刷新为 3.16→2.65、2.78→2.52、2.54→2.68 秒。已恢复两项实验前的源码。 [Electron AB/BA](D:/CodeBuddy-v1/.local/performance-balanced-20261202/desktop-e2e-renderer-start.json)

原模型两组 JSON 任务固定 max 和 32,000 输出上限，执行顺序旧→候选、候选→旧。每组均从同一工作区快照改变内置默认指引中的检查范围，使用独立会话和夹具。四次产物均通过精确键值检查，均从服务回执读取用量。候选两轮均再次读取 summary.json。第二组主请求累计网络耗时 7.42→9.75 秒，未命中缓存的输入 1,678→8,137 Token。只有用量回执，没有费用账单。候选保留在实验目录，产品使用原默认指引。与 12 月 1 日较早基线 27,359 和 27,639 Token 的比较跨日期、跨源码。 [ACP](D:/CodeBuddy-v1/.local/performance-json-navigation-20261202/comparison.json)

| 组别 | 主请求 | 全部 Token | 耗时（秒） |
| --- | --- | --- | --- |
| 1 | 7→4 | 50,826→27,965 | 17.47→12.15 |
| 2 | 4→4 | 27,152→27,304 | 11.37→13.62 |

512 轮、480 次工具调用、573 次本机模型请求后，重开恢复全部 5,129 条原生事件。活动运行、审批、回执、子任务引用均为 0，最后回调已释放。保留完整历史时强制 GC 的 JS 堆从 47.13 到 68.64 MiB，空闲为 68.61 MiB。多日、多窗口、持续访问不同历史轮次时的内存上界尚未验证。 [512](D:/CodeBuddy-v1/.local/performance-balanced-20261202/navigation-registry-soak-after.json)

### 命令及交付

以下命令使用已有 Node 24.20.0。最终源码的 Windows Electron 预览正常退出，无页面错误。改动仅在本地，未提交、推送、发布或重跑原评测。

- `node --test --test-concurrency=1 runtime/harness/test/tool-discovery.test.mjs runtime/tests/comfyui-skill.test.mjs runtime/harness/test/skill-discovery.test.mjs` — 37/37. [Log](D:/CodeBuddy-v1/.local/performance-balanced-20261202/registry-tests-final.log)
- `node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/components/ProgressiveMessageList.test.tsx src/components/ConversationTimeline.test.tsx` — 74/74. [Log](D:/CodeBuddy-v1/.local/performance-balanced-20261202/navigation-ui-final.log)
- `node ../node_modules/typescript/bin/tsc --noEmit`, ESLint `--max-warnings 0` — 0.
- `node --expose-gc .local/performance-balanced-20261202/registry-soak.mjs after --soak` — 0.
- `node .local/performance-balanced-20261202/navigation-e2e-final.cjs navigation-final` — 0.
- `node .local/performance-json-navigation-20261202/run.cjs` — 4/4. [Exit codes](D:/CodeBuddy-v1/.local/performance-json-navigation-20261202/run-exits.json)

SHA-256 · ProgressiveMessageList `60bf919f5d0d1eb1f0ade687a8b64c73074a2caf8bf2a8a95caea2cc5c861c91` · tool-discovery `2c4426d82eb4b65a25d2f5ef3b1c1d4d720f73edbdbfe03352ff02769ba2698e` · Electron runtime `4519670946d4aef0926f9cf4ddac7ba181e82177aee86002aaab8c29e4ef3f59`.

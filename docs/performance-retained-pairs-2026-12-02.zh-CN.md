# 保留版本逐轮验收

旧版是本轮开工时的本地源码。每次启动新的预览进程，以首页输入框可用且历史入口可见为终点。清除本轮 SDK 缓存凭据后单列首次构建，随后三组按旧新、新旧、旧新执行。操作系统文件缓存未清空，安装版未测。

## 完整开发预览启动与长会话

| 轮次 | 启动（秒） | 刷新（秒） | 重开（秒） | 跳首轮（秒） |
| --- | ---: | ---: | ---: | ---: |
| 首次建缓存 | 22.234 → 23.191 | 2.501 → 2.578 | 0.693 → 0.955 | 0.780 → 0.721 |
| 1 | 22.287 → 19.791 | 2.546 → 2.536 | 1.014 → 1.008 | 0.772 → 0.744 |
| 2 | 23.235 → 19.232 | 2.470 → 2.526 | 1.034 → 0.963 | 0.732 → 0.613 |
| 3 | 22.835 → 19.508 | 2.475 → 2.515 | 0.853 → 1.496 | 0.620 → 0.769 |

## 真实 JSON 任务

三组同一原模型 deepseek-v4.1-flash:1017，max，32,000，真实 ACP 主 Agent。六次均独立验证输出精确包含 a=2、b=7。Token 包含标题请求；时间从 session/prompt 到完成。SDK 构建变更发生在这六次之后，只改开发预览准备。已核对每组使用的模型侧源码与对应桌面版本一致，30 个 SDK 产物逐文件相同。

| 轮次 | 任务耗时（秒） | 全部 Token | 主请求数 |
| --- | ---: | ---: | ---: |
| 1 | 9.919 → 9.122 | 27,846 → 27,871 | 4 → 4 |
| 2 | 9.658 → 9.653 | 27,809 → 27,639 | 4 → 4 |
| 3 | 13.140 → 16.292 | 35,303 → 37,421 | 5 → 5 |

## 处理与边界

设置模块将默认检查范围收窄到请求指定的输入和有依赖关系的文件，已有工具证据可用于验证。未覆盖自定义提示。本轮六次均未列目录、读 sum.cjs。旧版和本版的主请求数逐轮相同。第三组旧版将正确的 Int64 拒为类型错误，额外校验一次；本版将 2.0、7.0 再写成 2、7，语义没有改变。上轮第二组读 sum.cjs 后，模型报告该函数执行减法并另行计算，证明这个读取没有用于最终合计。默认提示、工具标签里的列目录示例和文件名均为可能线索，未建立单句因果。两侧都继承仓库说明，同一块文本为 13,065 UTF-8 字节。

开发预览继续使用已安装的 tsc，校验编译状态和已登记的每个输出。失败或中断后下次全编译，缺失与损坏文件自动重建。SDK 共享锁由 SQLite 随进程退出释放。首页的 MCP 应用组件改为实际展示卡片时加载。三个热对照和首次建立缓存的成本均列于上表。

D:/CodeBuddy-v1 · main@77db4b63cb9bdef191d3ba9bb60142bf36373adb · 本地未提交，未推送或发布。

[ACP](D:/CodeBuddy-v1/.local/retained-pairs-20261202/audited.json) · [Electron](D:/CodeBuddy-v1/.local/retained-pairs-20261202/final-start.json) · [512 turns](D:/CodeBuddy-v1/.local/retained-pairs-20261202/extended-after.json) · [Launcher](D:/CodeBuddy-v1/.local/retained-pairs-20261202/launcher-tests.log) · [UI](D:/CodeBuddy-v1/.local/retained-pairs-20261202/ui-tests.log) · [Settings](D:/CodeBuddy-v1/.local/retained-pairs-20261202/settings-tests.log)

## 验收与限制

2,514 条消息的桌面夹具通过首页、历史、刷新、重开、首轮、中段、末轮检查；第三组重开 0.85→1.50 秒，仍有波动。原生 Harness 的本机模型夹具完成 512 轮、480 次真实文件读取，重开恢复 5,129 个事件，四类活动资源归零，最后回调回收。强制 GC 后 JS 堆 47.12→68.63 MiB，保留历史空闲时 68.60 MiB，多日内存上界未测。

MCP 卡片首次测试停在折叠的工具组，第二次展开后收到网络设置拒绝。使用仅配置本地端点的隔离测试档案显式开启网络后，真实窗口显示图表，主页无 MCP 渲染器请求，展开卡片后加载渲染器和代理 iframe。首个夹具强制退出，已核实其三个进程结束。自动审批策略拒绝递归清理四个已核验的实验输出目录。 [MCP Electron](D:/CodeBuddy-v1/.local/retained-pairs-20261202/chart-profile-6AvWOF-receipt.json)

- `node --test runtime/tests/settings-runtime.test.mjs` — 16/16, exit 0
- `node --test --test-concurrency=1 scripts/prepare-preview-sdk.test.cjs scripts/start-harness-preview.test.cjs` — 12/12, exit 0. [SIGTERM](D:/CodeBuddy-v1/.local/retained-pairs-20261202/interrupt-test.log)
- `node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/components/ToolCallWithResponse.test.tsx src/components/ConversationTimeline.test.tsx src/components/ProgressiveMessageList.test.tsx` — 127/127, exit 0
- `node ../node_modules/typescript/bin/tsc --noEmit`, `eslint src/components/ToolCallWithResponse.tsx --max-warnings 0` — exit 0
- `node .local/retained-pairs-20261202/pairs.cjs`, `node .local/retained-pairs-20261202/final-start.cjs`, `node --expose-gc .local/retained-pairs-20261202/native-soak.mjs after --soak` — exit 0

[settings.mjs](D:/CodeBuddy-v1/runtime/settings.mjs) · [ToolCallWithResponse.tsx](D:/CodeBuddy-v1/ui/desktop/src/components/ToolCallWithResponse.tsx) · [start-harness-preview.cjs](D:/CodeBuddy-v1/scripts/start-harness-preview.cjs) · [prepare-preview-sdk.cjs](D:/CodeBuddy-v1/scripts/prepare-preview-sdk.cjs) · [prepare-preview-sdk.test.cjs](D:/CodeBuddy-v1/scripts/prepare-preview-sdk.test.cjs) · [.gitignore](D:/CodeBuddy-v1/.gitignore)

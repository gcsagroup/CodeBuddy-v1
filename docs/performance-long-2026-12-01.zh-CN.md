# CodeBuddy 长任务稳定性与性能验收

本轮修复了任务结束后仍保留请求上下文、运行回调及关闭后积攒草稿的问题。长会话逐轮落盘也减少了整段历史复制。整体性能目标仍有未通过项，包括长工具任务耗时、完整启动速度和真实模型 Token。

## 实现

- 模型流结束、报错或取消时，传输观测解绑关联请求正文的回调。Harness 适配层在回合结束后释放脚本查找状态，提问列表为空时跳过工具日志扫描。
- 写入回合日志前只读取日志水位，回合结束通知只读取标题和更新时间。正式历史、恢复次序及完成回执沿用现有合同。
- 关闭后的已保存草稿缓存限制为 8 份和 4 Mi 字符的附件及文本负载。挂载中、发送待确认、写入中或保存失败的草稿继续保留。再次打开可从磁盘完整恢复。主进程并行读取同一草稿的字段文件，全部读取结束后再继续下一笔排队的写入。

相关源码位于 `D:\CodeBuddy-v1\runtime\harness\{transport-observation,driver}.mjs`、`D:\CodeBuddy-v1\runtime\{transcripts,compat}.mjs`、`D:\CodeBuddy-v1\ui\desktop\src\{utils\newTaskDraft.ts,drafts\draftStore.ts,components\SessionDraftBoundary.tsx,components\ChatInput.tsx}`。

## 稳定性与任务耗时

| 检查 | 修改前 | 修改后 |
| --- | ---: | ---: |
| 300 次模型流，GC 后尚存的请求正文 | 300 份 | 0 份 |
| 同一模型流场景，GC 后堆增长 | 79.46 MB | 0.54 MB |
| 同一会话 512 轮，GC 后堆 | 49.41→72.32 MB | 49.41→72.10 MB |
| 512 轮中单轮耗时中位数 | 137.88 ms | 125.72 ms |
| 单次 160 个读工具，4 组总耗时中位数 | 11.48 s | 13.02 s |
| 单次 480 个读工具，1 组总耗时 | 31.25 s | 32.91 s |
| 大会话回合日志开启，中位数 | 50.79 ms | 7.32 ms |
| 大会话完整日志写入，中位数 | 288.17 ms | 219.29 ms |
| 短会话完整日志写入，中位数 | 83.59 ms | 84.05 ms |

模型流夹具故意保留模拟长寿命连接的异步资源，200 次正常结束、100 次取消。512 轮使用真实 Harness 和本机模型协议夹具。两版均完成，重启后都恢复 5,129 条原生历史事件，打开历史未触发新的模型请求。新版空闲时释放上一轮的回调，运行、审批与工具回执临时表均归零。会话保留的历史继续增加。上述样本覆盖了已复现的引用路径，多日常驻、长时间云端异常及内存极限仍未验收。

160 个工具的原始配对耗时依次为 11.38→12.92、10.33→15.21、11.59→13.11、14.07→10.88 秒。六次单独复测均收到 160 个回执和 21 次本机模型请求。单独复测中，模型流观测时间合计约 1.01–1.39 秒，主要差异发生在模型请求之间。此处没有通过整体加速验收，现有证据不足以定位具体调用。600 次查询空提问状态、已有 6,000 个工具调用时，两次独立局部对照分别为 939.94→10.19 和 837.24→13.96 ms。

另附一次带 CPU 剖析的诊断对照。记录涵盖启动和回收，空闲时间 2.71→3.41 秒，GC 样本 272→267 ms。较高的 CPU 样本涉及 Harness 依赖的作用域属性查找、路径解析和 Node 文件状态读取，仍需阶段级时间才能定位整任务退化，剖析运行未计入速度验收。[CPU 剖析摘要](D:/CodeBuddy-v1/.local/performance-long-20261201/task-cpu-diagnostic.json)

160 和 480 工具对照的发送正文分别为双侧 1,065,992 和 6,891,012 字节。正文大小衡量传输量，计费用量取自模型服务回执。本轮付费模型调用为 0，真实 Token 与云端任务耗时没有新增数据。此前已保存的 DeepSeek 对照中，JSON 汇总从 26.88 到 24.51 秒、55,609 到 29,198 Token，代码修复从 18.94 到 23.37 秒、56,309 到 51,691 Token，属于各自当时的源码与采样。模型按需工具回执已只发送名称，复核的请求未证实可通过去除重复工具定义进一步节省。[上一批付费对照](D:/CodeBuddy-v1/docs/performance-finish-2026-12-01.zh-CN.md) · [DeepSeek 上下文缓存](https://api-docs.deepseek.com/guides/kv_cache/) · [DeepSeek 工具调用](https://api-docs.deepseek.com/guides/tool_calls/)

## 启动与桌面

草稿存储以每场景 100 组交替采样，空窗口读取中位数 2.98→0.76 ms，带草稿的启动读 7.04→2.86 ms，带附件的会话草稿读 4.24→2.27 ms。三组 P95 分别为 5.27→1.43、13.84→7.47、7.42→4.39 ms。采样覆盖现有磁盘读取入口。

已撤回并行加载 App 与语言资源的实验。3 组真实 Electron 对照中，渲染器启动中位数 3.90→3.68 秒，但有一次变慢。长历史刷新 6.56→5.69 秒，首次打开 4.17→4.38 秒且两组变慢。开发预览的完整启动包含运行时准备和 Electron 构建，本轮没有可比的安装版双侧测量。历史日志显示 2,514 条更新在服务端处理通常为 108–179 ms，首次冷权限加载的一次样本为 617 ms，桌面从回放到可操作仍有明显等待。[Electron 性能](https://www.electronjs.org/docs/latest/tutorial/performance) · [VS Code 列表虚拟化设计](https://github.com/microsoft/vscode/wiki/Lists-And-Trees)

最终桌面对照在同一个 Electron 进程中交替加载三个草稿相关文件的修改前后版本。主进程的草稿存储实现与渲染器入口在两侧固定，长会话含 2,514 条更新。本次测得中位数如下。

| 从用户操作到可输入 | 修改前 | 修改后 | 变化 |
| --- | ---: | ---: | ---: |
| 首页渲染器启动 | 2.81 s | 3.00 s | 慢 6.8% |
| 从点击历史入口开始首次打开长会话 | 4.04 s | 3.49 s | 快 13.6% |
| 从点击会话行开始首次打开 | 2.65 s | 2.48 s | 快 6.3% |
| 刷新长会话 | 5.45 s | 5.34 s | 快 2.0% |
| 再次打开长会话 | 2.50 s | 2.60 s | 慢 3.8% |

首次打开和再次打开各有 1 组变慢，刷新有 2 组变慢。开发预览单次完整启动为 145.39 秒，含构建及进程准备。三组渲染器启动均变慢，整体启动和加载的无回退目标未通过。

120 份约 512 KiB 的草稿使用真实 Electron 的生产草稿加载器及 IPC，GC 后保留草稿由 120 降到 7，堆增长由 62.95 降到 3.70 MB，监听器均为 290。第一份已回收的草稿重新加载时精确恢复文本与附件内容长度。实际界面验证了输入框保存、刷新、长短会话隔离及长会话定位到末尾。窗口无页面异常并正常关闭，退出码 0。[逐轮桌面数据](D:/CodeBuddy-v1/.local/performance-long-20261201/desktop-final-check.json)

## 执行记录

源码来自 `D:\CodeBuddy-v1` 的 `main`，HEAD `77db4b63cb9bdef191d3ba9bb60142bf36373adb`，含既有未提交修改。模型流程基线使用同工作区的本轮改动前文件。窗口来自仓库官方预览启动器及隔离 profile。本轮改动未提交、未推送。证据在 `D:\CodeBuddy-v1\.local\performance-long-20261201`。[源码及构建身份](D:/CodeBuddy-v1/.local/performance-long-20261201/source-identity-final.json)

- Node 24.20.0，`node --expose-gc --test --test-concurrency=1 runtime/tests/model-transport-retention.test.mjs runtime/harness/test/transport-observation.test.mjs runtime/tests/transcripts.test.mjs runtime/tests/session-persistence.test.mjs runtime/tests/native-session-release.test.mjs runtime/tests/user-questions-harness.test.mjs runtime/tests/windows-project-script.test.mjs runtime/tests/harness-authority-acp.test.mjs`，62/62，退出 0。对旧模块运行内存回归按预期失败，退出 1。
- 桌面目录运行 `node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/utils/newTaskDraft.test.ts src/components/SessionDraftBoundary.test.tsx src/components/ChatInput.queue.test.tsx src/drafts/draftStore.test.ts`，90/90，退出 0。全桌面 TypeScript 检查、改动文件 ESLint 与 Git 空白检查退出 0。
- 在证据目录脚本 `resources.mjs` 及 `native-soak.mjs` 上执行 `node --expose-gc` 的 before/after、3 组单独 160 工具复测，以及 `--soak` 双侧扩展样本，均退出 0。草稿读取脚本 `node .local/performance-long-20261201/draft-read.mjs` 退出 0。真实桌面 `node .local/performance-long-20261201/desktop-compare.cjs --final` 退出 0。

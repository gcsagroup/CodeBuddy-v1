# 启动、模型读回与逐轮对照

## 真实模型任务

使用 deepseek-v4.1-flash:1017、max、32,000 输出上限。同一固定 JSON 任务，使用桌面主 Agent 的 ACP 配置，每次新建隔离会话。三组依次为旧→候选、候选→旧、旧→候选。旧指本轮开始时的本地源码。候选组合改变了文件发现描述及执行指引。用独立解析器逐项检查两个键和数值，六次均通过。Token 包含主请求和标题请求；耗时为 session/prompt 至完成。

| 轮 | 主请求 | 全部 Token | 秒 | 主请求 HTTP 秒 |
| --- | ---: | ---: | ---: | ---: |
| 1 | 4→6 | 27,462→42,547 | 15.74→15.11 | 11.41→8.52 |
| 2 | 5→6 | 34,467→43,789 | 13.19→18.63 | 6.31→9.50 |
| 3 | 6→4 | 45,044→27,604 | 28.30→9.03 | 18.67→5.12 |

上轮第二组的 PowerShell 已从磁盘读出两个合计，返回退出码 0。模型随后又用 read 打开同一产物，拿到相同内容。退出成功只能证明命令执行完毕，不能单独证明合计正确。新实验的候选第一、二组先列目录，再读无关的 sum.cjs。第二组另用一个 shell 检查已写文件。第三组旧版还将等值的 2.0、7.0 重写为 2、7，再读回文件并验证。重复读回和额外预查是两种开销。日志能定位调用，不能证明哪句提示决定了模型选择。 [ACP](D:/CodeBuddy-v1/.local/readback-start-20261202/model-results.json)

组合候选的平均耗时 19.07→14.26 秒，平均 Token 35,658→37,980。它仅留在实验目录。更早的 12 月 1 日两次旧版 JSON 为 13.21 秒／27,359 Token 和 16.38 秒／27,639 Token，跨日期和源码，不作为本轮配对结果。

## 保留的工具提示修改

仅在已有文件探测命中时，报告相对路径和工具查找方式。移除了每一步重复出现的读文件要求。工具权限、真实校验和模型选择保持原有处理。将读、写、校验固定在原生 ACP 接口上回放，产物通过；四个主请求的工具声明各少 108 个 UTF-8 字节，共 432 字节。这个较小改动没有单独使用真实模型额度，不能把组合实验的实际 Token 或延迟归给它。 [ACP replay](D:/CodeBuddy-v1/.local/readback-start-20261202/verified.json)

## 启动与长会话

下面是被撤回的两个启动候选。A 并发读取开发预览源码指纹。B 把通知身份轮询与开窗并行。B 三组内部开窗阶段都缩短，完整启动和刷新未稳定变快。表中均为旧→候选秒数。每个窗口均用 2,514 条消息验证首开、刷新、重开、首轮、中段和末轮；预览关闭后核对了退出状态。

| 轮 | A 完整启动 | B Electron 就绪至构造窗口 | B 完整启动 | B 刷新 | B 跳至首轮 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 63.71→81.97 | 1.60→1.46 | 25.62→27.23 | 2.99→3.27 | 0.82→0.84 |
| 2 | 26.85→29.97 | 1.60→1.53 | 26.69→26.69 | 2.96→3.33 | 0.92→1.06 |
| 3 | 25.61→25.83 | 1.62→1.50 | 25.17→26.60 | 2.74→3.07 | 0.77→0.83 |

另测提前加载原生模块。在空档案和 32 个历史队列的服务启动均出现慢组，因此没有采用。另一个 CSP 实验的逐字策略测试通过，但该回调属于默认 Electron 分区，主窗口使用 persist:profile-local，已撤回。 [AB/BA](D:/CodeBuddy-v1/.local/readback-start-20261202/verified.json)

最终无探针的 Windows 预览启动 25.95 秒，长会话刷新 3.38 秒、重开 1.73 秒、直接跳首轮 0.92 秒。此前首轮超过 40 秒的历史记录仍留存。此项是开发预览，安装版冷启动不在这些数据内。长会话渲染代码本轮未改。 [Electron](D:/CodeBuddy-v1/.local/performance-balanced-20261202/desktop-e2e-readback-shipped.json)

## 源码与验收

工作区 D:/CodeBuddy-v1，main@77db4b63cb9bdef191d3ba9bb60142bf36373adb，含既有未提交改动。使用现有 Node 24.20.0。原 600 次评测未重跑。本轮没有提交、推送或发布。

- `node --test --test-concurrency=1 runtime/harness/test/tool-discovery.test.mjs runtime/harness/test/skill-discovery.test.mjs runtime/tests/comfyui-skill.test.mjs` — 37/37, exit 0. [Log](D:/CodeBuddy-v1/.local/readback-start-20261202/discovery-tests.log)
- `node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/utils/previewShortcut.test.ts src/components/ProgressiveMessageList.test.tsx src/components/ConversationTimeline.test.tsx` — 77/77, exit 0. [Log](D:/CodeBuddy-v1/.local/readback-start-20261202/ui-final.log)
- `node .local/readback-start-20261202/run.cjs` — 6/6, exit 0. [ACP](D:/CodeBuddy-v1/.local/readback-start-20261202/run-exits.json)
- `node .local/readback-start-20261202/desktop.cjs`, `node .local/readback-start-20261202/notify-desktop.cjs` — 12/12. [A](D:/CodeBuddy-v1/.local/readback-start-20261202/desktop.json) · [B](D:/CodeBuddy-v1/.local/readback-start-20261202/notify-desktop.json)
- `node .local/performance-balanced-20261202/navigation-e2e-final.cjs readback-shipped` — exit 0.

SHA-256 · tool-discovery `6829d658ae0c0e4055a478e7bf2db071bb52d5c4bc0c90e510ed4628fe354e52` · ProgressiveMessageList `60bf919f5d0d1eb1f0ade687a8b64c73074a2caf8bf2a8a95caea2cc5c861c91`.

## 开发预览的 SDK 编译

对现有 SDK 的相同源码、编译器和输出目录进行交错测量，30 个输出逐文件哈希一致。全编译与已建立缓存的增量编译如下。首次建立缓存用了 4.58 秒。单独编译翻译为 0.70 秒。这些时间只覆盖开发预览的准备阶段。独立故障测试保留原文件并移走夹具输出，原生增量编译退出 0 却没有补生缺件。正式采用需保证产物缺失、变更、编译失败和中断均可恢复。 [TypeScript](https://www.typescriptlang.org/tsconfig/incremental.html) · [SDK](D:/CodeBuddy-v1/.local/readback-start-20261202/sdk-times.json) · [Fixture](D:/CodeBuddy-v1/.local/readback-start-20261202/incremental-fixture/result.json)

| # | Full (s) | Incremental (s) |
| --- | ---: | ---: |
| 1 | 4.56 | 1.40 |
| 2 | 4.30 | 1.38 |
| 3 | 4.50 | 1.49 |

## 最终源码的长任务压力复测

`node --expose-gc .local/readback-start-20261202/native-soak.mjs after --soak` 退出 0。使用本机模型夹具，512 轮对话和 480 个真实文件读取回执均通过。重开恢复 5,129 个历史事件。活动执行、审批、临时回执和子任务关联均归零，最后的回调已回收。保留历史时，强制 GC 后的 JS 堆从 47.13 MiB 到 68.62 MiB，空闲时 68.60 MiB，和前一版测量按两位小数一致。多日运行的内存上界仍待验证。 [JSON](D:/CodeBuddy-v1/.local/readback-start-20261202/extended-after.json)

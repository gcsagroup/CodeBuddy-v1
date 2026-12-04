# WBD 专家实验的采集口径

`measure.mjs` 只读取已存在的实验文件，默认向标准输出返回 JSON；不写归档、不触发模型、不导入产品运行时、不修改夹具/profile，也不进行质量评分。

## 使用

在仓库根目录运行：

```powershell
node .local/research/wbd-specialists-20261204/measure.mjs
```

也可只读采集另一个具有相同元数据结构的目录：

```powershell
node .local/research/wbd-specialists-20261204/measure.mjs --base C:/path/to/experiment
```

模块导出 `collectMeasurements(base)`，其他整理脚本可以接收对象后选择所需字段。输出文件如有需要由调用方明确保存；本采集器没有隐式写入操作。

## setup、pending 与真实运行分别统计

- `setupFailures`：必须同时满足没有有效 `startedAt`、runner 的 `capturedProviderBodies` 为0、实际 provider 日志为0、原生无 `turn/start`，并且存在结构化 `result.error`。保留原始错误对象和 result/history 路径、SHA-256，不根据错误文案猜测类别。
- `rows`：具有有效启动标记、实际 provider 请求和原生 turn/start，且有已落盘、可读、原生各会话 turn 已闭合的证据。`naturallySettled` 与 `recordedFailure` 区分 runner 正常收尾和记录的失败；**二者都不是产品质量判定**。`recordedFailure` 不自动等于模型能力失败。
- `noTaskExecutionEvidence`：已写 result，但不满足真实任务执行证据，且不符合上述 setup 合同；不放进模型分母。保留缺口，避免猜成模型失败。
- `pending`：没有 result、result 写到一半、配套证据缺失/变化、实际 turn 未闭合，或 provider 计数与归档日志不一致。只列身份/原因/必要读取错误；不读取活跃运行的实时 session、provider 消息或生成中产物，不把它们混进归档。

目录仅遍历 `runs/` 的直接子目录；不扫描日志根目录中类似名称的文件。没有 result 的目录不能变成已完成 attempt。每份读取文件核对前后 size/mtime，读完配套资料后重验 result 的 SHA-256；不以 `events.jsonl` 中的自然语言或“finished”文案替代归档边界。

T05 三组 r1/r2 共6个预检记录，首次本地采集均被分到 setupFailures：r1 原错误为技能不可发现，r2 原错误为读取 undefined.path；六次均0 provider请求、无 startedAt、无原生任务 turn。这六次不计入 `archivedModelAttempts`，不计作角色/模型失败。记录保持原样，不把修正后的 r3 隐形覆盖成原次数。

## 模型、usage 和审批等待

- `provider.modelEffortCounts` 直接统计归档 `provider-requests.jsonl` 的 `body.model`、`body.reasoning_effort` 与是否携带工具；`null` 保留为未知。它不从 result 的期望模型反填实际值，也不根据提示文本猜“主工作/标题”。首个带工具请求另记录工具名与 schema hash，供对照工具条件。
- 原生每个 session 的 `requestHeaders` 单列 header.config 的 provider/model/reasoningEffort，binding 的 memberRequest 和 creationThinkingPreference 另保留。请求、配置与绑定是不同证据。
- 首次采集的3个已落盘真实运行都观察到工具请求为 `deepseek-v4.1-flash:1017/high`，各有1个无工具、effort=none 的请求。不能将所有请求概括为 high；标题/辅助请求也不能代表任务成功。此处只是当时快照，后续运行按实际记录更新。
- `native.usage` 只累加原生 `assistant/message.data.usage` 数值字段；不从模型文案、tool output 或 provider 请求数估算 token。每会话保留 usage 与消息数。fork 的 `inheritedEventCount` 前缀排除，避免父历史再次算入子 agent；该切片语义与 `runtime/harness/driver.mjs` 当前 inspect 消费方式一致。原生后台标题等未落入该消息 usage 的消耗不会凭空补入。
- 审批按 session 内 id 配对 `approval/asked` 与 `approval/decided`，记录 seq、时间和 outcome。所有会话的已闭合等待区间合并取并集，重叠等待不相加；同 id 在不同 session 分开配对。缺决定的审批单列 `unresolved`，不假造结束时间。
- `wallMs` 从 result.startedAt 到 parentReturnedAt/真实 turn/end 的较晚者；扣除已闭合审批等待后的值也包含读取、调度、工具、网络等时间，**不是纯模型耗时**。存在未闭合审批或配对/时间缺口时不输出这个扣除值。

## 主用角色、全部子会话与库调用

- 主用身份以 result.selection 中实际 profile 为准，期望的 selectedMain 放在 requestedId/requestedRole；缺实际 selection 时显示 unknown，不能用期望替代回执。
- 角色来源优先按该次 result.builtinProfiles、role-design-manifest.roles 的 ID、该次 result.customProfiles 判断：`builtin`、`WBD_adapted`、`original_saved`；没有 saved profile 的普通子 agent 为 `generic`。有 persona 却缺 binding 的子会话保持 unknown，不按标签或人名猜 profile。
- `profiles-common.json` 提供当前公共库元数据，WBD适配 ID 来自 `role-design-manifest.roles`，不会错误读取旧实验的 `.added` 字段；两个元数据文件的 hash 随快照保留。
- 原生 history 中每个 session 都收集，包括普通、保存角色、nested child 和 failed-history 里的子会话。不能只遍历非空 bindings；不能把整个父轮失败归给已经闭合的 child。
- 各 session 给出真实 turn/start、turn/end、原始结构化 reason、仍开放的 turn、工具计数与异常。自然语言“我已完成”不会产生 turn/end。
- 直接从本地原生 tool/call 收集 list_agent_library/read_agent_catalog 调用，以及普通/专用 subagent 创建调用。保留 query/结构化参数、callId、seq；任务 prompt 只记字符数，不复制全文。一次尝试调用不等于成功创建，实际 child 与 binding 另列。

## source、输入变化与工具失败

- `controls` 保留 revision、依赖、prompt/runner/library/provider 配置 hash、启动 sourceHashes 及 runner 收尾时记录的 `sourceDriftAtEnd`。本脚本不重新用“现在的源码”否定历史运行，也不把其他 checkout 当验收来源。
- 原输入 `inputHashes` 与最终 `result.files`（或 final-project/snapshot-hashes.json）对比，列出 changed/deleted/added。另对比 result 与两个冻结快照 hash 表是否一致。新增产物只记录，不评分；没有最终快照时返回 null，不把未知写成“未改”。
- 这里消费的是 runner 已记录的文件 hash 表，不重读全部字体/二进制资产重算哈希，也不扫描仍在生成的 live project。需要事后逐字节审计时应另立明确任务，不能把本采集器说成已完成该审计。
- 工具失败只依赖原生 data.error 或 message.isError=true，保留 session、seq、callId、工具名、结构化错误及限长文本。输出文字“FAIL”、审查结论或测试文案不改变工具控制状态。没有结构化进程退出码的文本回执不被自行解析为进程事实。
- 不读取 backend/state.json、凭据或原始网络 header；不输出 provider messages/完整 role prompt。原始错误对象按实验已脱敏的 result 保留，便于追查预检失败。

## 本轮实际验证

以下均为纯本地采集器检查，退出码0：

```powershell
node --check .local/research/wbd-specialists-20261204/measure.mjs
node .local/research/wbd-specialists-20261204/measure.mjs --self-check
```

内存自检覆盖四类角色来源、fork usage 去重、跨会话重叠审批并集、只认结构化工具错误、0请求预检排除、开放 turn 不归档、未决审批不伪造结束、原输入 hash 差异。未创建测试夹具或调用产品。

还实际调用了 `collectMeasurements()`：当时12个目录，6个 setupFailure、3个已落盘自然收尾真实运行、3个 pending；原始 r1/r2 错误完整保留，已结束会话的普通/保存 child 和原生 usage/approval/library 字段均可读。后续状态会变化，这不是最终统计，也不是业务验收或角色有效性结论。没有给任何运行打分，没有触发新模型请求，没有停止或修改正在运行的任务。

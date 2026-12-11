# Mac 表单速度与流连接复验（2026-11-20）

本轮完成了 Provider 元数据与流连接修复，整轮平均和中位耗时均下降，填写与保护回归通过。**总输入 token 未下降，成功的任务模型调用数也未下降；不能称为所有性能目标全部解决。** 这是对上一份 `mac-forms-latency-2026-11-20.zh-CN.md` 的后续记录，旧记录不覆盖。

## 修复了什么

1. 已知 Ollama 云端的 OpenAI 兼容配置，仍先请求未知服务的 `/openapi.json`，随后才调用 `/api/show`。现在直接使用 Ollama 的能力来源，省去冗余探测；能力检查、缓存期限和 high 思考强度保留。缓存到期后的真实 `/api/show` 仍会等待，本组一次约 2.4 秒。
2. 锁定的 OpenAI SDK 在 `[DONE]` 后取消响应体，破坏 HTTP 连接复用。本地 Windows/Mac 复现均为四个流请求建立四条连接，而消费完整响应体只需一条。采用现有 SDK 兼容补丁入口，只在 SDK 已识别真正结束标记后，后台排空最多 1 秒或 64 KiB；提前退出、异常和用户取消仍立即取消。未修改 node_modules 或依赖版本。
3. 只修 SDK 后，真机连接仍为 0/16 复用。追踪发现 Harness 适配器在正常完成的 finally 中再次 abort。现在仅对成功且已正常耗尽的 `openai-completions` 流省掉这次多余 abort，其余路径保持原行为。边界参考 [openai-node #3050](https://github.com/openai/openai-node/issues/3050)，并以本地复现和集成测试确认，未将上游讨论当成已合入修复。
4. 增加结束标记、最后内容、finish、消费者等待、响应体结束时间点。中文旧慢请求共 28.272 秒，最后工具参数到块结束之间有 26.338 秒；旧日志不能区分服务端迟发结束标记与客户端收尾，不能全部归因于 FORMS。最新六轮最后内容至 finish 最大 130 ms，消费者累计等待最大 40 ms。
5. 工具描述说明 FORMS 已内置，无需另外搜索；恢复首个观察明确提供 `window_title`。补充中文观察后一次传入字段/实体投影的流程，以及简洁结果回执。仍有一轮漏传实体投影后重新观察，未用猜测、自动翻译或放宽绑定替代模型决策。

本地 FORMS 实际推理很短，例如 `cn-lean-1` 两个目标分别 3.83/2.27 ms。增加 FORMS 后的主要额外成本是主模型决定映射、观察往返和反复携带上下文，并非这几个毫秒。每轮保留真实推荐值、控件索引与原生回读证据。

## 同条件对照

同一 Mac、Safari、本地表单、Ollama `deepseek-v4.1-flash`、`high`。中文标准、英文、中文口语三种固定指令各两轮，每轮恢复相同空目标值及已知账单邮箱/备注。普通轮由运行中的 CodeBuddy ACP 发起真实原生操作，并在 RustDesk 核对；接管的发起和恢复从 Mac CodeBuddy 可见聊天框执行。

| 指标，每组 6 轮 | 基线 base | 最终 lean |
| --- | ---: | ---: |
| ACP 整轮平均 | 41.180 s | 17.000 s |
| ACP 整轮中位 | 40.181 s | 17.021 s |
| 中文标准平均 | 39.581 s | 17.021 s |
| 英文平均 | 40.181 s | 16.796 s |
| 中文口语平均 | 43.779 s | 17.183 s |
| 轮次外等待平均 / 中位 | 2.117 / 0.652 s | 0.907 / 0.519 s |
| 输入 token，含 cache read | 578,195 | 585,580 |
| 其中非缓存输入 token | 117,855 | 95,212 |
| 输出 token | 8,436 | 7,960 |
| 任务请求尝试 / 成功请求 | 44 / 42 | 42 / 42 |
| 工具调用 | 39 | 37 |
| 连接复用次数 / 发送请求数，含标题 | 2 / 48 | 36 / 48 |

总输入增加 1.3%，非缓存输入减少 19.2%，输出减少 5.6%；缓存比例不能单独归因于代码，也不据此估算费用。标题辅助请求另列于 `verified.json`，不在任务 token 表内；最新六轮标题尾部等待均为零。轮次外等待定义为 ACP 整轮减 Harness turn/start 到 turn/end，包含准备和结算，不是操作员换表/输入指令的时间。

基线保留了两次约 10 秒建连超时及成功重试，以及一次约 32.5 秒响应头等待；不能将平均下降 58.7% 全归功于修复。中间版本 fast/final/lean 的平均分别 18.575/20.055/17.000 秒，说明模型/网络波动仍存在。更直接的改进证据是：无超时的 fast 六轮请求发送前等待合计 19.496 秒，完整修复后的 lean 为 6.047 秒，并实际复用了连接。

共 26 个普通轮（base 6、fast 6、SDK-only 2、final 6、lean 6）全部公司/工作邮箱 2/2 正确、账单邮箱与备注逐字保留、提交 0；最新六轮目标共 12/12。两次窗口未正确关闭导致第二标签页的准备失配单独保留，未用于同条件统计；产品真实网络慢请求没有剔除。

## 保护与真实产品验收

- 同名邮箱：只填公司，两个旧邮箱保留，明确报告无法区分。
- 聚焦抢走控件：原生层拒绝写入；表单和弹窗均未改，模型只重新观察；任务结束后才人工清理弹窗。
- 公司已输入、回执前终止隔离原生 worker：返回 `DESKTOP_STOPPED`，本轮不再操作；同一会话恢复后重新观察，只补邮箱，公司没有重放。
- 物理 Esc：可见聊天会话 `b675dcf7-ecd6-485e-98db-1cbe7ac53b78`，控制执行中按 Esc，之后没有输入；新一轮明确恢复后重新观察、填写每个目标一次，保留参考代码并取消临时弹窗。首次恢复观察包含 `window_title`，无旧版声明遗漏拒绝。
- 额外弹窗轮 `5c6ee73d-a109-473c-9ff4-0d26825adab9` 正确完成；Esc 晚于最后一次写入，**不算接管证据**。

Windows 按键时间与 Mac 日志约差 1 秒，验证器用三次 SSH 往返的实测时钟边界对齐，未直接比较未校准时间。断线覆盖原生执行器回执丢失，不代表所有 Wi-Fi、RustDesk 或休眠场景。此次未重跑 Preview PDF 全套或 CUA 识图 API 性能，不将此前结果冒充本批重测。

## 文件、构建与检查

Windows `D:\CodeBuddy-v1`，`main@ccde4f8e512cdd4dd0bbf28c5ee07c0f0ca31ba3`；Mac 同步工作区 `/Users/erjinyi/Desktop/work/CodeBuddy-v1`，Git HEAD `732113504de3601ab087a609ce20827b814db2c2`。两边有既有未提交改动；本轮未建分支、提交或推送。此前 Windows 2,477 文件清单的无关路径无漂移，本轮 12 文件逐字节一致；不能只用 Mac Git HEAD 表示运行源码。

本轮涉及：`runtime/providers.mjs`、`runtime/tests/providers.test.mjs`、`runtime/harness/computer-skill.mjs`、`runtime/harness/tool-discovery.mjs`、`runtime/harness/transport-observation.mjs`、`runtime/harness/test/transport-observation.test.mjs`、`runtime/harness/sdk-budget-contract.mjs`、`runtime/harness/sdk-budget/stream-completion-patch.mjs`、`runtime/harness/sdk-budget/adapter-patch.mjs`、`runtime/harness/test/stream-completion.test.mjs`、`runtime/harness/test/request-fit-integration.test.mjs`、`runtime/harness/skills/computer-use/SKILL.md`。这些文件包含先前工作，整份 Git diff 不全属于本轮。

通过既有 `start-preview.sh` 启动的 Mac runtime PID 56596，启动时间 `2026-11-20T01:37:50.483Z`，source/current hash 均为 `dac91d8d0dd737069adfb6543ba94dd1b42e5e5dc38d3542d67cbcb8377b661c`，无需重启。技能单独 hash 为 `18027a72927ef1e92de22db8f327e47f280cea02f72050e47bfff964095f0491`。原生 helper hash 保持 `fad15ef85ce0d3eda9d55834bff34ad3cacb233ebaf8ab52ba8cd692326dda29`。这是开发预览，不是新安装包。

以下 `node --test` 组均退出 0；Windows 使用已有 Node 24.20.0，Mac 使用已有 Node 24.21.0，各组存在重叠，不相加为独立用例数：

```text
Windows: runtime/tests/providers.test.mjs runtime/harness/test/computer-skill.test.mjs runtime/harness/test/tool-discovery.test.mjs — 68/68
Windows: runtime/harness/test/request-fit-adapter.test.mjs runtime/harness/test/request-fit-llm.test.mjs runtime/harness/test/request-fit-integration.test.mjs runtime/harness/test/stream-completion.test.mjs runtime/harness/test/transport-observation.test.mjs — 128/128
Mac: runtime/harness/test/request-fit-adapter.test.mjs runtime/harness/test/request-fit-llm.test.mjs runtime/harness/test/request-fit-contract.test.mjs runtime/harness/test/request-fit-integration.test.mjs runtime/harness/test/model-response-validation.test.mjs runtime/harness/test/stream-completion.test.mjs runtime/tests/desktop-coordinator.test.mjs — 180/180
Windows + Mac: runtime/harness/test/computer-skill.test.mjs — 各 5/5（最终技能修改后）
```

Mac Provider/发现/计时组另有 71 通过、1 平台凭据测试跳过。新增测试覆盖结束后的连接复用、排空时间/字节上限、提前返回、结束前后取消、错误流与完整 Harness 四轮复用。`verify.py --final`（26 轮）、`verify-safety.py`（四组保护及额外弹窗轮）、12 文件 parity、相关 `git diff --check` 均通过。未改 Rust，未新建 DMG。

两机证据目录 `.local/mac-forms-latency4-20261120`：`verified.json`、`detail-summary.json`、`transport-summary.json`、`safety-verified.json`、`delivery-parity.json`、`final-identity.json`、`sessions/` 与测试日志。夹具网页已关闭，服务器 PID 54456 已停止；保留候选预览及本地证据。剩余优化项是偶发漏传实体映射、冗长最终回复和能力刷新等待；本轮没有通过降低准确率、取消投影校验或弱化停止保护来换速度。

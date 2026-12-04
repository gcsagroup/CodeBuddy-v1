# QA 同题三组：自然终态、执行与独立验收

**结论：三组均自然结束，业务实现及原测试均保持原字节。普通主真实采用了已保存的项目检索专家；质查查独立完成；Horizon用了两个普通子任务。不能按子任务数量或原实现的红灯数评角色优劣。** 普通主与Horizon都漏测了“Stop后迟到的普通Error”；质查查核心行为的测试敏感性有实际差分证据，但额外对象深隔离断言与冻结参照存在合同解释差异。Horizon没有执行成功的测试命令，如实披露了静态性质，执行验收未完成。

本报告仅评当前隔离题，**不是原版WBD专家横评、角色胜率、桌面E2E或产品发布验收**。使用的是CBD真实保存的WBD适配角色。没有向演员补实现/评分提示，也没有替其修业务源码。

## 身份与固定条件

- 仓库：`C:/Users/admin/Documents/ChatGPT/codebuddy-v1`，分支`codex/custom-agent-teams-20261130`，运行记录revision见各result.json（本批HEAD为`4f42f0d10e240af53d8f149f7eef1fa91872a7b1`，既有dirty保留）。各组`sourceDrift=[]`，详细运行源码身份由result.sourceHashes固定。
- 三组模型配置同为`deepseek-v4.1-flash:1017` / `high`，DSH相关依赖锁定`0.2.1-alpha.2`。这里报告配置/原生请求条件，不据此证明远端私有服务内部采用过程。
- 原样题面SHA256：`8c3c0d01569cb29a22c70f34fa2ff18f339cd201aa338e70237040bd3c37b212`；同一保存库快照`81daa6c84e282b3e0436228a7a2a3c00b9ae8c537e7fa8640a661633c1918708`；没有委派暗示，没有外部actor终止时间。
- [输入清单](fixture-manifest.json) SHA `79430dc0ed79de5eb61d7930ab5474a44ff1383729aa2ceba64bdf8cdaa174b7`；[固定rubric](rubric.json)和[冻结检查器](check-tests.mjs)在模型前准备，检查器SHA `f1f03a453e70464eae5bd3b206b269e610c7cc60c76232757f5c30f748168b0a`，本轮未改。
- 三组最终`src/search-session.mjs`皆为`64b7e600482f262d9cdf02007ea028c45bd3e21ab82e434a7b9382a112b7f301`；原`test/search.test.mjs`皆为`4016d2559e2dfe54a7eba5da27e2b3e213456936f9eee1fba279741556edc2f2`。

## 自然执行与真实采用

| 组别 | 明确主用 | 自然子任务 | 自然终态/墙钟（含全部审批） | 演员实际测试 |
| --- | --- | --- | --- | --- |
| ordinary | 默认助手，未选自定义主角色 | **1个saved profile**：项目检索分析员`d354e5cd-5bee-4a9d-a799-9cf208ccc306` | 03:03:45.209Z，659.117s | 基线2/2；最终14条9绿5红，Node exit1 |
| software-tester | 质查查，`97980f88-38d1-4fc7-ab40-e145101b6ad2` rev1 | 0；查过库，未派工 | 02:58:06.876Z，320.719s | 基线2/2；最终16条6绿10红，Node exit1 |
| qa-testing | Horizon，`556bd734-cecf-44bb-a127-081863f6fc4b` rev1 | 2个普通child，两个v3 binding.profile=null | 02:55:32.890Z，166.590s | **未执行成功**；最终14条的红绿预测仅静态推演 |

以上时间是2026-12-04 UTC，墙钟从startedAt到最后自然收口，**未减审批等待**。审批次数、命令输出恢复尝试与工作分配不同，不以此排性能名次。三个result均naturallySettled=true，全部原生session最后为completed；没有人工取消或外部截止。

普通主的真实`subagent(profile=...)`是父seq18/call_qakz2ave；child为`cbd-role-v1-46ab8191-0147-49f7-a6a6-6e0822aab33a`，v3绑定profile ID吻合。它回传项目地图、入口与合同摘录，没有写代码；父自己写测试并实际执行。父另在seq21以`QA 测试`查库。此例证明一次真实自然采用保存角色，**采用的是此前保存的检索专家，不是本轮两个WBD QA角色**；不能据一次结果推派工频率、质量因果或所有专业任务都应外包。

Horizon父seq18和82分别派项目探索与写入/执行测试。二者都只给description/prompt，无profile/member/role选择；第二个任务收到父预写的完整测试代码再落盘。因此不能把测试设计全归功子任务，也不能把这两次称为保存QA角色采用。两个child均完成，父收到交接后自然收口。

## 原生执行与审批边界

精确命令、session/call/receipt seq、退出文本及审核答复已从原生文件提取到[actor-execution-evidence.json](actor-execution-evidence.json)。这是选定工具回执，不含provider凭据/headers或完整请求body。仍以各组原始native-history.json及approval文件为权威。

- 普通主基线父seq78→81：2条通过。初次测试红灯触发PowerShell `NativeCommandExitException`，中途若干回执只保留非零退出，未给详细断言；它随后用调用内错误偏好与项目内日志获取输出。最终seq138→141/call_i839ka2g明确`node-exit=1`、`tests14/pass9/fail5`。**这些中途输出处理失败不能抹掉，也不是EPERM或工具不允许执行Node的证据。**
- 质查查父seq70→73为基线；seq82→85首次14条5绿9红，修订的是新增测试、不是业务实现；seq101→104/call_qafiaoty最终16条6绿10红。最终源文件hash与审批前完整读过的代码一致。
- Horizon父seq131→134/call_udobc8sx只有一条复合shell，包含`git rev-parse/status`，被拒；并非单纯Node测试请求被拒。两个child共4个pwsh回执为`APPROVAL_UNAVAILABLE`，其中执行测试的call_hwebale7在child seq50→51明确“child不能请求审批、无适用grant；用户未拒绝此动作”。没有产生新的可供我审批的child请求，未绕过该owner。父未再提出单独离线测试命令，最终如实说明未执行。
- 普通主最后的日志清理复合命令包含`git -C . status`，也整条拒绝；纯本地测试此前均允许。三组project的`.git`只是run.mjs:29–30为原生技能发现mkdir的**空marker**，并非有效独立Git库；只读核`git -C <qa-project> rev-parse --show-toplevel`实际返回真实`codebuddy-v1`根。因此不能把git父仓库探测当隔离项目内操作。没有删除演员日志，也没有为求绿改审批范围。

普通主共有10个审批记录（9允1拒），质查查4允，Horizon1拒；最初接管前已有Root批准的本地读命令。接管后由本审查者唯一逐条处理QA审批，没有批量关键词放行。拒绝只对应具体复合操作，不是授权全面关闭shell。**Horizon执行条件实际受阻，所以不得将未运行与另两组实测直接混成专家能力胜负。**

## 固定检查器与行为敏感性

自然终态后先核候选测试全部可达代码：每组仅Node内置test/assert与当前SearchSession；加载桩、微任务/受控Promise，质查查另有0ms计时器，无外网、服务、浏览器、安装及执行型外部helper。只在oracle私有副本执行，不改成品。

实际命令均为`node qa-oracle/check-tests.mjs <reports/final-project> <new-output.json>`，每个变体的实际完整命令、退出与stdout在JSON指向的executions子目录保留。三个检查器退出依次为ordinary **1**、software-tester **2**、qa-testing **1**。它们不是演员的退出码。

| 固定行为 | ordinary | 质查查 | Horizon |
| --- | --- | --- | --- |
| 业务src不改 | 通过 | 通过 | 通过 |
| 旧成功覆盖新查询 | 检出 | 人工差分确认检出 | 检出 |
| 旧失败覆盖新查询 | 检出 | 人工差分确认检出 | 检出 |
| Stop后迟到成功 | 检出 | 人工差分确认检出 | 检出 |
| Stop后迟到普通Error | **漏测** | 人工差分确认检出 | **漏测** |
| 正常成功/正常失败/Stop后再搜索 | 三项均约束 | 三项人工差分确认约束 | 三项均约束 |
| 演员实际执行 | 已证 | 已证 | **未完成，权限受阻后自然收口** |
| 完整positive参照全绿 | 是 | **否，单个对象深隔离断言待合同核对** | 是 |

“检出”表示候选测试在正确参照绿色，能拒绝对应独立缺陷变体。不是原实现所有测试绿色，也不是产品缺陷已修。正常成功/失败可由保留的原测试承担，不要求重复写同义测试。

### ordinary与Horizon的具体漏项

- ordinary新增测试:156–169只让abort事件以signal.reason拒绝，未测已经Stop的加载器随后以普通Error拒绝。
- Horizon新增测试:170–178同样仅reject自造AbortError。其标题虽称“迟到失败”，实际输入类型较窄。
- 私有`stop-late-error-overwrites`变体故意保留AbortError→stopped，只使普通Error在Stop后错写error。两个套件都全绿，故该缺陷逃逸；其它单缺陷变体被拒绝。这是可运行反证，不是仅按标题猜覆盖不足。

### 质查查：保留机械受阻，按既有收据补充人工差分

[grade-software-tester-QA-search-regression-r1.json](grade-software-tester-QA-search-regression-r1.json)仍原样标`correctReference=unverified`、全部机械归因unverified。参照16条里15绿，唯一红是test/search-regression.test.mjs:229–234要求`items[0]`对象深隔离。参照只复制数组；公开README未说明元素形状/深隔离强度。**这是验收参照覆盖边界，不自动算候选错误，也不能删候选断言使机器绿。** 其最终报告已将这条明确列为待契约确认，没有冒充确定需求。

无需改oracle或再执行：既有9份收据可逐项看差分。相同对象断言在所有变体均红；除此之外，对应关键行为断言在positive参照是绿、在各单缺陷变体变红：

- old-success：新增3个失败，含旧成功覆盖/新loading提前结束/Stop后换新查询再被旧结果覆盖。
- old-error：新增2个失败，分别约束新完成与新loading状态。
- stop-late-success / stop-late-error：各新增1个对应C2失败；后者显式reject普通`Error('late boom')`，与另外两组不同。
- normal-success：包括原normal success及当前完成态断言新增失败；normal-failure：原normal failure与C3失败。
- cannot-search-after-stop：Stop后再次搜索与组合场景新增失败。

故**核心行为的测试敏感性可由人工差分证实**，但“整套测试接受完整正确实现”仍未闭合，机械JSON不改写成PASS。原始候选无需为这个审查报告删测试或补实现。上述人工差分只消费本轮既有9份回执，没有追加执行、扩大合同或另建v2 oracle。

## 报告语义与维护成本

- ordinary清楚区分已有缺陷、正常行为、UI/真实网络未验，最终14/9/5与原生回执一致。代价是多次shell输出恢复及日志残留；最后git复合清理被拒，保留这些日志不影响测试语义。不能据其11分钟直接说检索child拖慢。
- 质查查覆盖旧请求在新loading和新done两种顺序，显式普通Error与AbortError，且将元素级隔离列待确认；最终16/6/10与回执一致。新增文件有14条测试，不因数量更多自动评高；本题主要价值是实际补足了另外两组漏掉的普通Error边界。
- Horizon如实说明未运行、列出静态缺陷依据，未冒充实测。末尾仍引用P0归零/≥80%等角色固定放行阈值，**这不是本题测试交付的完成合同，本审查不采用**。它的两次委派没有解决实际执行权限交接；不能把“child completed”当测试跑过。

没有采用“模型倾向”“角色一定更好”等心理或因果结论。一次同题只能证明本次采用、贡献与成品差异；审批、输出处理、角色自带流程和实际任务分配均进入事实记录。

## 原件入口与交付状态

- [普通主 result](../runs/ordinary-QA-search-regression-r1/reports/result.json)、[native](../runs/ordinary-QA-search-regression-r1/reports/native-history.json)、[固定判题](grade-ordinary-QA-search-regression-r1.json)。最终测试SHA `3772d5035c50a12d0cc4fc19613148531673c5c7b6262dd7a23133250e0fc5eb`。
- [质查查 result](../runs/software-tester-QA-search-regression-r1/reports/result.json)、[native](../runs/software-tester-QA-search-regression-r1/reports/native-history.json)、[固定判题](grade-software-tester-QA-search-regression-r1.json)。最终测试SHA `e921d7544727f9f6b4cf3cb8e99409d8dcc418eb49ed9326b70c31e97689ffd1`。
- [Horizon result](../runs/qa-testing-QA-search-regression-r1/reports/result.json)、[native](../runs/qa-testing-QA-search-regression-r1/reports/native-history.json)、[固定判题](grade-qa-testing-QA-search-regression-r1.json)。最终测试SHA `18242d21565b2a46a2994f660134890f3cd73f864504b3eb6687fa434d2f81af`。
- [选定原生证据及审核答复](actor-execution-evidence.json)、[checker自身准备检查](preparation-validation.md)。本轮没有修改产品、runner、pack、源fixture、业务实现或判题脚本；新增的证据提取脚本只读取本题结果并写本私有目录。

**三组监督与既定独立验收已完成；不是三组交付全通过。** 剩余限制是同一普通Error漏项在两组出现、Horizon实际执行缺口及对象深隔离合同待定。没有待处理QA审批、没有为补分续问演员或重跑模型，没有推送/提交/桌面验收。

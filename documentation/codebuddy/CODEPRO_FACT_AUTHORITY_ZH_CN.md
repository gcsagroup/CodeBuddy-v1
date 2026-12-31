## GitHub 账号与聊天连接

桌面主进程通过 GitHub CLI 核验当前账号和可切换账号，账号变化后通知面板重新读取远端。设置页发起账号变更，运行时 `github-mcp.mjs` 只在官方连接验证成功后保存加密凭据和来源账号 `githubCliLogin`。退出或切换时仅清理对应的托管凭据，经现有扩展变更机制使旧连接和授权失效。会话加载托管凭据时核对当前 CLI，不能核对则不使用。历史无来源标记的凭据和手动配置保留，按独立连接管理。

## 2026-12-28 GitHub 项目关联与后台克隆

桌面主进程 `workspacePanelMain` 校验发送窗口、会话和项目根目录。预加载脚本只对用户实际点击的对应目录、仓库和操作放行一次关联请求。`githubProjects` 使用本机 GitHub CLI 身份和 Git 读写本地配置，仅创建操作可新建私有仓库。创建成功后在桌面用户数据目录暂存账号 ID、仓库 ID 和名称、目录与 Git 身份以及是否由本次初始化。重试重验这些身份和私有状态，不重复创建，关联成功后删除记录。关联已有仓库只设置本地连接，不提交、上传或替换现有远端。以上入口不授予 Shell 或智能体新权限。

右栏发起的克隆由主进程执行。窗口内共享当前克隆请求及结果，关闭右栏、切换会话不重发，用户主动打开后才切换项目。窗口重启不续传克隆。克隆目录沿用工作区日期分组和重名编号，保留有效仓库全名，普通任务命名保持原规则。

## 2026-12-29 聊天中的 GitHub 搜索、克隆和私仓关联

MCP 桥接层只为官方 GitHub 服务的仓库搜索标记免重复询问。宿主仍执行禁用、逐次询问和安全检查，不授予整个服务的会话权限。

聊天中的内置 Git 克隆仅接受 GitHub 公开仓库名。宿主校验主会话的联网和写入权限并逐次确认，Git 工具在确认前及执行时检查原始托管空任务目录。它与右栏复用克隆实现，不使用右栏的登录配置。默认任务的内置 Git 操作只认任务根目录的仓库，不向上寻找父仓库。克隆不改变侧栏归属、会话工作目录或项目记录。

普通聊天和项目之间的原地切换由会话的 navigation/move 写入既有 sidebarPlacement。聊天工具只能调整本会话的显示归属，桌面使用提交后的通知更新分组。原目录、历史、仓库和权限范围保持不变。工作区内修改模式下前台普通聊天原地分组无需额外确认，显式询问和禁用规则优先。选择其他项目且只整理侧栏时，宿主记录 sidebarProjectDir 作为分组目录，移回任务或原项目时清除。此字段不参与 DSH 工作目录、租约或项目文件夹授权。明确选择使用目标项目文件夹时，导航请求须携带同一连接的目标目录租约、来源目录与会话版本、目标文件夹配置版本。Compat 在会话空闲时复用 Harness 的工作目录 fork 保留历史，校验通过后同步写入工作目录、原生会话、分组和目标项目文件夹快照。失败保留原绑定。移动不搬文件，不向其他聊天共享来源目录。GitHub 面板从项目聊天的原目录和已配置文件夹读取仓库，其他目录只读预览，写操作必须回到对应目录的聊天，沿用该会话的 Git 预检与授权；其他托管任务也必须使用自身仓库，不能借用父仓库或取得原任务的克隆发布权限。项目名称沿用侧栏展示缓存，移入聊天不覆盖项目名称，路径仍是项目标识。历史上显式切换过工作目录的会话仍由宿主从最近一次目录切换记录提供 workspaceSessionId，桌面据此隔离文件、终端与浏览器绑定，聊天及审批仍用原会话标识。发布结果提供推送预检参数，工具发现只补齐当前可用的预检和执行声明，不代替预检与授权。

托管任务克隆后创建个人私仓，由 Git 工具核对当前 GitHub 账号、唯一来源仓库、检出目录和分支，宿主逐次确认。创建后核实仓库 ID、名称、所有者和私有状态，在宿主数据目录保存待关联回执，再将来源保留为 upstream 并关联新 origin。关联中断后，重试须重新确认，核对原账号、仓库 ID、私有状态、来源、本地 Git 目录身份和分支，只补齐未完成的关联，成功后清除回执。回执不授予上传或跨账号复用权限。

内置 Git 推送仍由宿主预检并授权。执行使用已核准的提交对象、目标地址和分支，完成快进检查后以远端预期提交号（新分支须不存在）约束实际更新。并发修改不能替换获准的内容或目标。推送成功后更新本地跟踪信息，跟踪失败不能触发重复推送。

## 2026-12-21 Windows 退出确认与大历史

运行时的任务状态由 /status 提供。Electron 在 before-quit 异步等待用户决定，取消退出保留工作区与控制器。仅在窗口真正关闭、渲染器失效或应用确定退出时回收对应资源。

Windows 桌面持有配置目录锁启动时，Store 可以将至少 64 MiB 且含至少 1 MiB 会话历史的 v1 快照转为已有的 v2 格式。Store 是唯一写入者，先刷盘并逐字节验证同目录的 `state.before-history-v2.json.bak`，再发布历史块与主快照。备份冲突、空间不足或准备失败时保留原格式。普通工具读取不触发迁移。恢复边界见[使用说明](../../docs/window-control.zh-CN.md)。

繁體中文　取消結束時保留工作區與控制器。Windows 桌面啟動時，Store 備份並驗證符合條件的大型 v1 快照，再切換至 v2。

English　Cancelling quit preserves the workspace and its controllers. At Windows desktop startup, Store backs up and verifies eligible large v1 snapshots before switching to v2.

## 2026-12-15 返工后的复核版本与完成显示

TeamDelivery 继续以原生 Team/Goals 日志为唯一事实来源。辅助审查结算必须绑定结算前最新且已验收的源任务版本；新版本的独立验收不能使旧结算重新有效。已被新验收版本替代的合法旧辅助活动仅投影为历史，显式依赖仍恢复原版本校验，缺失或异常历史不得被隐藏。只有原生 `complete` 操作封存任务，保留 `complete` 阶段的 `edit` 不构成再次完成。已完成目标的当前显示还核对原生完成回执、任务版本和最终复核；失效时界面提示仍需核对，不改写原目标。直接用户授权的新交付使用原生 `create_goal`，讨论及成员消息不自动创建目标。没有新增持久化或权限放宽；退出单聊不表示整体验收通过。

繁體：輔助結算綁定當時已驗收的來源版本，新驗收不使舊記錄恢復有效。合法舊活動只投影為歷史，明確相依仍校驗原記錄。只有原生完成操作封存任務，編輯不重啟或再次完成目標。介面以目前版本和最終複核顯示狀態；新交付沿用原生建立目標與授權規則，不改寫歷史、不放寬權限。

English: TeamDelivery binds auxiliary settlements to the latest accepted source revisions preceding their native commit. New acceptance cannot revive an older settlement. Superseded valid activities remain historical; explicit dependencies still validate the original record. Only a native complete operation seals task revisions. Completion display checks the native receipt, current task versions and final review. A directly authorized follow-up delivery uses native create_goal; discussion and member messages do not create goals automatically. Persistence, permission authority and historical goal state remain unchanged. Leaving a team does not certify acceptance.

## 2026-12-14 普通委派交付清单与回执

经用户批准，普通团队负责人可在首次 `subagent` 调用中用 `delivery_files` 声明本轮全部交付文件。Harness 在委派准入时固定当前工作区文件元数据，在原生 `agent/turn-stopping` 处核对。文件缺失或清单外文件变化时，原负责人有一次纠正机会，仍不符则报告未完成。目录检查不代表内容或功能验收，不识别修改者，不删除文件，不授予新权限。只核对声明后的工作区，不跟随链接，不含 Git 内部目录。超过 50000 个目录项不接受清单。清单仅对当前活动回合有效，未声明的任务、正式 Team 看板及旧会话不迁移。成员回执由原会话持有，查询须同时使用成员和调用编号。短时间重复生成时，仅普通委派可基于同一回合的原生失败和恢复记录短暂延续单调用恢复，最多八步，原权限、重试预算与验收要求保持不变。

可选的 `owned_files` 只用于普通团队的具名成员，随首次成员绑定保存，恢复时保持原范围。原生 write/edit 在文件意图检查点核实目标，拒绝范围外操作，继续沿用原有授权与工具回执。未声明时维持原规则。Shell 和其他工具仍遵循自身沙箱，文件清单不授予额外权限。

繁體：可選的 `owned_files` 隨普通團隊成員綁定保存，原生寫入與編輯拒絕超出聲明範圍的目標。Shell 及其他工具維持原沙箱。普通團隊負責人可在首次委派時聲明本輪全部交付檔案。Harness 以工作區中繼資料核對缺件及清單外變更，允許更正一次，仍不符則回報未完成。只檢查聲明後的變更，不跟隨連結、不讀取 Git 內部目錄、不刪檔，超過 50000 個項目拒絕聲明。無聲明、正式團隊及舊會話維持原狀。查詢成員回執須攜帶成員與呼叫編號。重複生成後，普通委派單次呼叫復原最多延續八步，權限、重試預算及驗收要求不變。

English: Optional owned_files persists with each named ordinary member binding. Native write and edit intents reject targets outside that scope without granting permissions. Shell and other tools keep their sandbox. On the first ordinary team dispatch the lead may declare the full set of deliverables with `delivery_files`. Harness compares workspace metadata from admission to the native stop boundary, returns discrepancies once and reports incomplete delivery if they persist. It neither attributes changes nor deletes files. It excludes Git internals, does not follow links and rejects declarations above 50000 entries. The live turn owns the check. Undeclared work, board tasks and existing sessions require no migration. Inspect a member receipt by child and call ID together. Recurring failures in ordinary delegation can extend native single-call recovery for up to eight steps within the same turn. Permissions, retry budgets and acceptance criteria are unchanged.

## 2026-12-11 复用复核任务的通知提示

复用任务仍不自动重复通知。若原生 sourceEvidence 显示同一复核者的结论已失效，模型回执 messageRequired=true，明确新消息未发送，应通过 send_message 通知原复核者。仅消费 TeamDelivery 的 current 字段，不推断自然语言或新建任务，不增加持久化状态；自我复核和仍有效的结论不触发。

繁體：復用任務仍不重複發通知；同一復核者的原生結論失效時明確提示需要 send_message，無新增狀態或任務。

English: Reusing a review assignment does not resend notifications. A stale native verdict from the same reviewer sets messageRequired=true and explicitly directs the lead to notify that reviewer with send_message. No new tasks, persistence or natural-language decisions are introduced.

## 2026-12-11 已授权：重复生成后的单调用恢复

仅当前步骤最近一次原生失败为 TOOL_CALL_REPETITION，或多工具生成因 OUTPUT_LIMIT_REACHED 失败时，下一次已获原生重试许可的生成可接收第一条完整且满足请求工具合同的调用。以原始参数已构成完整 JSON 且通过合同校验为收口点，不等待适配器在整轮末尾才发出的 block-end；若先收到结束块则核对原始 JSON 与之保持一致；无效、未完成或取消的调用不执行。宿主结束生成以独立 finish kind `codebuddy-single-call-recovery` 和 sourceAttemptSeq 写入原生流日志，不能当作服务端正常结束或工具成功。原生 Harness 仍独占权限、执行、真实回执、重试预算和目标验收；旧失败批次永不执行，新步骤恢复正常批处理。旧日志无需迁移；回滚仅停止新恢复路径，既有真实回执保留。

繁體：僅當前步驟重複生成或多工具輸出耗盡失敗後的原生重試，接收首條完整且符合合同的呼叫。宿主收口以獨立 finish kind 與來源 seq 留存，不能偽造服務端完成或工具成功；權限、執行、回執、預算及驗收仍由原生 Harness 掌管，舊失敗批次不執行，無資料遷移。

English: Only a native retry following repetition or multi-tool output exhaustion in the current step admits its first complete, schema-valid call. Raw JSON must match the adapter's completed block. A distinct host finish kind and source attempt sequence preserve provenance. Native Harness retains permission checks, execution, real receipts, budgets and goal acceptance. Failed batches never execute; ordinary batching resumes on the next step. No log migration is required.

## 2026-12-11 复核等待原因呈现修复

TeamDelivery 的原生结算校验同时提供模型可见的 reviewSettlementPendingReason，区分成员运行或队列未清、后台作业未结束、源任务未验收及等待下次原生协调。成员身份从原生 ownerId 或名册中的 ownerName 解析；只读观察不推进状态、不接受交付，不增加持久化记录。提示等待成员结束，不靠重复消息或重开已验收源任务推进辅助活动。

繁體：結算檢查同時呈現目前阻塞原因，區分成員、訊息佇列、作業及來源驗收；身分沿原生名冊解析，只讀觀察不變更狀態或驗收。

English: Existing native settlement checks also expose reviewSettlementPendingReason for live members/inboxes, jobs, source acceptance or pending reconciliation. Identity resolves through native owner IDs or roster names. Read-only observations do not transition state, accept delivery or introduce persistent records.

## 2026-12-11 已授权：受限撤销误建任务

负责人可通过 team_task_cancel 撤销从未分配、提交或复核的 pending 任务，必须提供原因。TeamDelivery 校验原生历史，原生 Team 在同一 CAS 转换中检查修订与未删除的后续依赖，写入既有 deleted 墓碑；既有交付日志追加撤销原因与负责人。不删除文件、聊天或任务历史，不修改原始目标，不赋予交付通过或目标完成。曾分配后释放的任务不能使用此入口；旧日志无需迁移，冷恢复沿用原生墓碑。

繁體：僅負責人可附原因撤銷從未分配、提交或複核的待辦任務；原生 CAS 與相依檢查後保留 deleted 墓碑和稽核。檔案、聊天、原始目標及驗收門檻不變，曾分配後釋放的工作不可撤銷，無資料遷移。

English: Lead-only team_task_cancel permits pending tasks that have never been assigned, submitted or reviewed, with a required reason. TeamDelivery checks native history; native Team checks revision and live dependents in the same CAS transition and retains its existing deleted tombstone. The delivery journal records cancellation provenance. Files, chat, original goals and acceptance gates remain unchanged. Released previously assigned work is excluded; cold recovery needs no migration.

## 2026-12-11 已授权：跨目标历史任务不重复验收

TeamDelivery 继续消费原生 Team/Goals 日志。以前一个原生已完成目标封存的任务修订作为历史事实；新目标替换同路径文件不要求重写历史任务。新建、重开、修订变化的任务以及本轮显式依赖或复核引用的来源仍执行原独立性、文件新鲜度和最终复核门槛。任务板用 historical 标记排除历史任务的待办提示和本轮产物计数，不把旧证明伪装为当前文件证明。目标完成仍由 Harness 原生 Goals 决定；不迁移或新增持久化状态，没有原生完成记录时保持原检查。

繁體：TeamDelivery 從原生完成目標與任務日誌識別歷史修訂；後續目標改寫同一路徑不重做歷史驗收。新任務、重開修訂及明確依賴仍驗證目前證據。historical 僅標記既有歷史，不偽造目前檔案通過、不新增持久狀態。

English: TeamDelivery derives historical revisions from native completed goals and task journals. Replacing the same paths in a later goal does not replay historical acceptance. New or reopened revisions and explicit current dependencies retain all existing evidence gates. The historical marker excludes sealed work from current follow-up and artifact counts without presenting old proof as current. Native Goals remains the completion owner; no persistence migration is introduced.

冷恢复状态接口仅从既有 agentMemberBinding 补齐任务负责人及可用复核人的显示名称和 slotId，不加载模型、不改原生归属或验收证据。繁體：冷恢復僅以既有成員綁定補齊名稱及位置，原生歸屬與證據不變。English: Cold status reads fill identity labels and slot IDs from existing member bindings without preparing a model or changing native ownership/evidence.

## 2026-12-10 已授权：按原生工作边界恢复与显式复核纠正

同批真实运行补强：原生 Inbox 的同会话 agent-message 仅唤醒 job_output 的观察等待，未消费消息仍由原生调度领取。Jobs 继续持有后台作业及工作区租约，返回当前状态，不自动终止生产者或提前放行写入；其他前台等待不因团队消息中断。工具发现仍消费当前可用目录与既有加载集合；重复加载时附当前参数定义，首轮保持精简，不自动执行工具或扩张权限。该呈现修复不保证模型停止重复发现。

繁體：同會話團隊訊息僅喚醒 job_output 觀察等待，Jobs 保留作業與租約；重複載入工具附目前參數定義，無自動執行或權限變更。

English: Same-session Team messages release only the job_output observer wait. Native Jobs retains producers and leases, and the native Inbox retains message consumption. Repeated tool loading includes current parameter schemas without automatic dispatch or permission changes; this does not guarantee that models stop repeating discovery.

output-recovery 继续拥有输出恢复额度。Team 成员的普通消息不再刷新额度；它只读取原生 Team 的当前分配、所有者变更事件与需求字段，派生工作范围，并在原会话追加 version 3 work-scope 记录供冷恢复。任务状态变化或移除任务不补充额度；新增分配或需求变化、新的用户/计划输入可以开启新工作。额度耗尽后的协调消息沿原生 Inbox 领取并保留为原始 user/message，返回明确的原生输出限制失败，不发送新模型请求、不清空诊断、不阻塞安全交接。非 Team 子任务保留原输入语义。旧恢复记录继续回放，首次绑定不补发额度；无模型、输出预算或权限变更。

TeamDelivery/原生 Team 仍为复核事实与任务转换 owner。team_task_review 的显式 mode=auxiliary 可纠正已释放、无文件范围、从未提交/接受的普通辅助任务；校验发生在原生 CAS 事务中，沿现有 review-activity 记录绑定本次任务事件。不可将有交付证明的任务转为辅助工作，不按标题推断意图，不擦除历史归属与否决；源独立性、新鲜度与完成门槛不变。旧版消费者不能识别非初始修订上的转换时，只会缺少结算依据，不会制造验收通过。模型视图明确 artifact-acceptance/source-acceptance，复核派发附当前文件哈希和原始回执引用，源要求继续从原任务读取，避免嵌套复制。

默认模型视图将成功的历史进程/文件回执按结构化 kind/tool/path 分组并保留每个 callId；失败、未知、负面审查和明确 full 读取保持可追溯。此索引不证明语义覆盖或新鲜度；原始记录和工具执行不变，不缓存 shell，不新增跨请求可变引用。

繁體：沿原生任務分配與需求識別工作邊界，協調訊息不補充輸出恢復額度；保留原訊息及冷恢復。顯式修正未交付的輔助複核任務，保留原生 CAS、獨立性與失效門檻；成功回執僅在模型呈現中分組，原始證據不變。

English: The existing output-recovery owner derives Team work boundaries from native assignments, ownership epochs and requirement fields. Coordination does not renew exhausted recovery; original messages and cold replay remain intact. Explicit auxiliary conversion is limited to released, unsubmitted tasks without file scopes and commits through native CAS. Review independence, freshness and completion remain authoritative. Successful historical receipt grouping affects presentation only; original evidence, permissions, models and budgets are unchanged.

2026-12-07 产物历史完整性：现有 team-delivery owner 仅从已提交的原生任务记录累计同任务产物，局部重提不清除历史文件；absence 为现有 artifact 记录的附加状态，真实删除要求提交后的复核，重现失效。原生 Team 仍为唯一任务 writer。旧缩减证明失效，历史不回写，不增加模型切换或工作区目录扫描。繁體：同任務產物累計，刪除及重現可驗證。English: Existing delivery evidence retains task artifact history and verified absence; native Team remains the sole task writer.

## 2026-12-09 已授权：结束团队后在原对话继续

用户显式取消已结束团队时，agent-profiles 只更新既有 agentSelection 的当前选择为默认助手。原生 Goal、Team 成员运行状态及任务验收仍决定是否可以退出；未知、运行中、未完成或验收失效时拒绝。原 Session ID、成员、任务、消息和每轮配置快照保留，下一条输入沿现有配置采用机制关闭协作工具与提示；冷恢复读取同一选择，不新增持久化字段，不迁移或清除历史。更换团队名册仍需要独立会话。繁體：已結束團隊可在原對話取消，後續使用一般助手，歷史與驗收記錄保留，未完成時拒絕。English: Explicitly removing a settled workgroup selects the default assistant for subsequent inputs in the same conversation. Native lifecycle and acceptance facts gate removal; historical records and input configurations remain unchanged, including after restart. No new persistence schema or roster replacement is introduced.

## 2026-12-08 已授权修复：进程误清理与重复协作上下文

同事评测复核后的第一批优化（2026-12-08）：原生 Team/Goal、TeamDelivery 的任务 revision、独立性、文件哈希、未解决缺陷与完成门槛保持权威。Team 控制操作不写实现文件，故不再排在后台进程的写租约后；其现有 CAS/快照复查继续生效。只有宿主登记的内置浏览器能力使用并发活动计数，不持有源码写租约，但在活动结束前仍阻止 Goal 完成；浏览器自身的授权、会话及标签页归属不变，同名/复制工具不享有例外。未知 shell/MCP/文件写操作仍走原租约，未实现任意后台服务与任意源码写入并发。复核派发读取原生 review-activity 记录，复用同一成员对同一组来源的进行中任务；显式不同消息可走 send_message，已结束任务不复活。任务默认精简展示覆盖交接中的旧提交证明，保留缺陷、输出摘录及原始回执引用，完整读取不变。无需持久化迁移、自动换模型或新增调度器。

繁體：原生任務與證據仍具權威；團隊控制不再等待源碼寫鎖，內置瀏覽器獨立追蹤至操作結束；任意 shell 仍互斥。重試復用原生進行中的複核，交接精簡不刪缺陷或原始證據。English: Native task/evidence owners remain authoritative. Team control bypasses source-writer leases; attested browser operations use separate completion tracking. Arbitrary shell writes remain exclusive. Review retries reuse native active assignments; compact handoff presentation preserves findings and source receipts.

团队选择交互补充（2026-12-08）：同团队重选由 UI 保留既有 collaboration，不解释为退出协作。不同运行名册继续使用独立的新任务根会话；配置 owner 在既有选择错误 data 中提供 `reason: team_task_boundary` 与 `canStartNewTask`，依据原生 Goal/Team 当前状态及宿主活动状态生成，UI 不扫描文案裁决。用户点击“使用所选配置开始新任务”仅设置现有窗口草稿并打开新任务页，发送时仍走 session/new 原有验证；不会自动发送、迁移旧日志、接管旧任务或更换模型。旧客户端继续消费错误文本；无持久化 schema 变化。此补充不实现同一根会话内的名册热替换。

繁體：同團隊重選保留協作模式；不同團隊透過既有新任務入口開始，舊記錄保留。是否可開始由宿主結構化回覆決定，不解析文字，不自動發送或遷移歷史。English: Reselection preserves collaboration mode. A different roster uses existing new-task admission, retaining the old session. The host supplies structured availability; the UI neither interprets prose nor sends input or migrates history automatically.

`windows-process-cleanup.mjs` 由现有 PowerShell executor 注入，仅在常用清理入口消费真实进程父子关系、创建时间和保留句柄；整批核验后才终止本次 shell 的子进程。后台进程仍由原生 Jobs 独占管理。该防误操作层不修改令牌、ACL、持久化或权限预设，不构成针对任意原生代码的安全边界。模块限定 cmdlet、原生绝对路径和直接进程 API 不在此入口覆盖范围；不能宣称文件沙箱提供进程隔离。

TeamDelivery 和原生 Team/Goals 继续拥有任务、证据与完成判定。模型动态摘要省略仅用于观察的 observedAt，显式 board/API 保留时间；team_task_get 默认精简重复命令和文件证明，detail=full 仍返回完整证据。原始日志、结构化工具值、复核缺陷、覆盖范围及独立验收门槛不变，无数据迁移或模型切换。

所有角色的执行回执均复用既有跨轮边界投影，当前轮结果由原生 tool/result 提供，不在 system 提示中逐步复制索引。上一轮来源及冷恢复仍由原生会话日志确定。繁體：當前回執保留於原生工具訊息，跨輪來源不變。English: Native tool results retain current receipts; the existing boundary projection preserves prior-turn provenance across cold restoration.

繁體：常用清理入口依真實進程身份防誤殺，Jobs 保留背景進程權威；僅精簡模型呈現，不改驗收門檻。English: Common cleanup entry points validate actual process ownership; native Jobs retains background ownership. Model presentation is compacted without changing acceptance or stored evidence.

## 2026-12-05 已批准：受限进程当前用户默认 DACL 修复

2026-12-07 已批准验收恢复范围内补强：交付 owner `team-delivery.mjs` 对当前已验收且未变化的产物接受独立 needs_work；校验身份、revision、产物与回执后，通过原生 Team owner 的 reopen/CAS 撤回完成，再发布原 task-verification 回执。Team 仍是唯一任务 writer，负责人决定后续分工；既有 pending 门槛阻止依赖与 Goal 完成。passed 历史复核仍需重开重交，resolves 保留跨轮否决；中断留下 pending，不重放实现、不自动重启旧 Goal。没有第二套状态、权限扩张或自动模型切换。该机制不保证模型发现所有语义缺陷。繁體：有效後續否決經原生 CAS 重開，保留原回執及負責人分工。English: Valid late rejection reopens via native CAS; existing evidence, ownership and completion gates remain authoritative.

2026-12-05 应用进程身份修复：预览启动器与打包桌面启动层共同调用 `runtime/application-node.cjs`，唯一写入当前数据目录下按原 Node SHA256 命名的应用运行缓存；执行文件字节及版本保持一致，仅 Windows 映像名区分为 codebuddy-runtime.exe。消费者为预览子进程与桌面 Harness 服务；无需迁移任务、会话或权限，损坏缓存拒绝执行，旧缓存不自动删除。它仅修复 R9 清理项目 node 进程时同时选中协调器的问题，不替代 Jobs owner，不拦截命令文本，也不声称提供 Windows 进程安全隔离。繁體：僅區分應用進程映像，不改權限或對話狀態。English: Application image identity only; no permission or session-state change.

原生 `AclSandbox` 仍唯一创建受限令牌、设置 Low 完整性级别与 TokenDefaultDacl。`windows-token-dacl-patch.mjs` 在锁定上游源码哈希后，于既有能力 SID 授权旁读取并校验该令牌 TokenUser，使用原生合并函数补齐当前用户 ACE；不改变 restricting SIDs、已有文件 ACL、权限预设、模型或持久化格式。原生 runner 子进程必须通过 `windows-sandbox-startup.mjs` 加载同一合同，父进程加载不代表子进程已生效。失败停止启动，不回退全权限。旧进程不迁移。匿名管道及区内/区外、只读、其他会话 TEMP 边界已在宿主和 Windows Sandbox 验证；Node 命名管道捕获及默认测试子进程仍有独立失败，不得把此修复提升为整体大任务验收通过。

繁體：原生 AclSandbox 保留令牌寫入權；僅補齊新受限令牌的 TokenUser 預設 DACL，命名管道相容性仍未通過。English: Native AclSandbox remains the sole token writer; only new restricted-token TokenUser default-DACL grants are repaired. Named-pipe compatibility remains unverified by this repair and currently fails the regression.

## 2026-12-04 已批准：群聊式成员协作第一版

2026-12-05 成员总目标上下文补漏：成员每次模型请求直接读取原生 Team root 的 Goal id、revision、objective、phase，与当前分工分别呈现。原生 Goals 仍为唯一 writer；不保存副本，不创建成员 Goal，不改变调度、权限或模型。编辑、清除和冷恢复均消费当前原生状态；目标引用文件仍须正常读取。参考 CustomBot 同时传递群聊目标和本次分工；真实请求捕获证明此前缺少总目标，不能由此推断遗漏需求或串行开发只有这一个原因。

繁體：成員請求同時讀取原生總目標與目前分工，無第二份持久化或控制狀態。English: Member requests project the current native root Goal alongside assignments, without additional persistent or control state.

2026-12-05 任务回执精简：创建、更新、提交、接受和转交的模型可见成功回执只省略重复 description；完整要求继续由原生 Team 持有，结构化工具值不变，team_task_get/list 与成员请求上下文仍提供完整内容。修订、归属、依赖、警告及交付证据不被省略或重解释。无新状态、持久化迁移、权限或模型改变。繁體：只精簡成功操作回執的重複描述，原生任務與明確讀取保留完整要求。English: Mutation rendering omits repeated descriptions only; native tasks and explicit reads retain full requirements, with no persistence migration.

2026-12-05 群聊命令引用呈现：既有 tools/post-execute 在负责人和成员的真实原生前台命令结果旁，显示该次 exec.agent.id / exec.callId 与退出事实，便于后续验收准确引用。引用只来自宿主执行对象，不解析 stdout，也不替换模型提交的检查；原生结构化回执、独立审查和文件时效规则仍是原有权威。普通对话输出保持不变，后台确认不伪装成完成，无新持久化字段或模型切换。繁體：群聊命令結果附帶原生會話及呼叫引用，便於核驗，不新增驗收事實或持久化格式。English: Workgroup foreground outcomes expose their native session/call references; presentation only, with no new acceptance facts or persisted schema.

2026-12-05 R13 后负责人待办补漏：负责人请求上下文直接消费既有 TeamDelivery.currentView 的当前验收结果；原生状态为 completed 但验收缺失或失效的任务仍列为需要跟进。异步文件核验在原生 agent/request 阶段完成，随后由原生 runtime context 刷新投影，每次请求和重试重新派生；不保存第二份控制状态，不改写任务及历史 Goal，不改变验收 owner、权限或模型。繁體：負責人每次請求重新讀取既有交付驗收結果，失效的已完成任務仍顯示，無新持久化狀態。English: Every lead request projects existing current acceptance; completed tasks with stale or missing acceptance remain visible. No new persistent state or historical task/Goal rewrite.

2026-12-05 R12 后依赖恢复修复：依赖就绪由既有 Team 派发、领取、转交、提交和完成边界检查；已领取的 in_progress 工作不会因上游重新打开而失去保存进展、运行检查和修复的能力。删除工具执行前对调用者全部任务依赖的重复门禁；任务归属、文件观察、工作区租约、工具权限与最终目标校验保留。下游不能提前领取或提交，也不能引用已失效的验收完成目标。本段明确此前“就绪任务归属”指领取时就绪，覆盖 R10 修复未处理的普通工具调用路径。无新状态、持久化迁移、自动释放依赖、权限扩展或模型切换。繁體：依賴在派發、領取、轉交、提交及完成時校驗；既有工作可保留進展與修復，不能提前交付或採用失效驗收。English: Dependencies gate assignment, claim, handoff, submission and completion. Existing owners can preserve progress and recover after upstream rework; stale prerequisites still block delivery. Ownership, leases, file observations, permissions and final validation remain enforced; no state migration or model switch.

2026-12-05 R11 文件覆盖修复：仅在已启用 workgroup 的会话中接入锁定版本的原生 `dsh-fs-observation-policy`。原生 fs 工具记录会话已观察的文件版本，文件系统 provider 原子执行新建或版本比较后替换；未读取的覆盖和过期写入要求重新读取再继续。宿主仅按既有协作配置启用策略，不复制文件状态账本，不改变任务、权限或完成 owner；观察状态不持久化，冷恢复需重新读取，无旧数据迁移。Shell 写入不在该原生 fs 工具策略覆盖内，仍受既有工作区租约控制。依据为 R11 后端样式骨架覆盖前端成品的真实回执；参考 CustomBot 资源租约并复用 Harness 已有文件版本机制。繁體：協作會話沿用原生檔案觀察與原子版本檢查；未讀取或過期寫入須重讀，冷恢復不沿用舊觀察，Shell 不在此策略內。English: Opt-in workgroups reuse native file observations and atomic version checks. Unread or stale writes require a fresh read; observations are not persisted. Shell writes remain outside this filesystem-tool policy.

2026-12-05 R10 依赖修复：提交与验收只在原生 Team 事务中校验目标任务的依赖，仍持有工作区租约；工具适配不再因调用者同时持有其他阻塞任务而拒绝修复上游。submit 与 claim/reassign/complete 一样校验本任务的当前依赖，防止下游提前提交。原生任务、证据和完成 owner 不变，无持久化迁移、自动释放任务或模型切换。繁體：提交與驗收由原生交易校驗目標任務依賴，其他持有任務不阻塞上游重新提交，下游仍須等待驗收。English: Native transactions validate the target task's dependencies for submission and acceptance; unrelated owned work cannot block resubmitting a prerequisite. Downstream work still requires accepted dependencies; no state migration or model switch.

2026-12-05 自动续轮无行动恢复：`goal-round-validation.mjs` 只消费原生当前轮输入来源、工具回执及 Goal 身份/修订，识别纯说明自动续轮；不解释说明文字、不生成完成事实。失败与重试记录、计数、取消和耗尽仍由 Harness 持有，GoalService 与 TeamDelivery 继续独占完成判定。当前失败步骤的修正上下文从原生 assistant/attempt 派生，成功或新轮后失效；无新持久化格式，旧会话无需迁移，不换模型。参考 CustomBot 必须提供结构化协调决定的边界，并沿用现有工具批次失败的原生恢复路径。繁體：原生回執界定空轉，有限重試，不代判完成。English: Native receipts identify actionless rounds; bounded retries never infer completion.

2026-12-05 资源互等观察：TeamWorkspace 既有进程内占用与排队对象提供只读 blockingJobs 和订阅；只在原生 Jobs 尚存活且同组成员实际排队时，让 wait_agent 返回占用 owner、等待成员及同组作业 ID。跨群聊占用不暴露作业明细；无等待者不误报。负责人仍决定是否让持有者核验、等待或使用原生作业停止，互斥释放继续等待实际终态。作业控制仅改 schema 展示常驻，权限/归属/deny 不变；无新任务状态、持久化账本、自动杀进程或切模型。依据为 R9 留存后台服务与成员互等，参考 CustomBot TurnResources 的资源占用观察，不从命令字符串推断安全性。

2026-12-05 既有成员派发复用：`subagent` 按当前已采用槽位解析原生名册，已有成员保留原 ID、模型请求与配置绑定；未领取任务沿原生 CAS 分配后投递，当前成员已持有任务的续作不修改其 revision，其他 owner 仍走显式交接。人数沿既有参与事实只计一次，配置不兼容或创建未就绪时拒绝，投递不确定不重建或自动重放。未新增持久化 writer/schema；工具输出可选 reused 仅说明本次复用。负责人沿同一原生任务上下文消费未完成任务，独立候选由当前提交及原生历史 owner 派生，不另存授权或验收状态、不替代实际检查。旧日志与显式 send_message 兼容。参考 CustomBot 先解析已有成员再派发，验证结果另记，不代表大项目已验收。

2026-12-05 当前要求验收补漏：真实原生 task 历史中的 subject、description、blockedBy、writeScopes 变化定义当前要求的生效边界；领取、提交和接手本身不生成新的要求。交付 owner 从原生 tool/call 派生检查调用时间，与原有 tool/result 的结束时间分开，验收要求检查在当前要求之后调用。任务、依赖、Goal 和桌面有效性消费同一规则，不用报告文字判定覆盖。既有 proof 的 checks 可附带此派生时间，不新增持久化 writer 或版本；旧记录保留，缺少可核验调用时间的证明降为需复验，不改写已结束 Goal、不自动重放检查。依据为“改要求→原文件重新提交→重复引用旧检查仍能接受”的隔离复现，属于已批准当前版本独立验收边界的补漏。

2026-12-05 收尾命令边界修正：负责人执行既有原生 pwsh/bash 命令不依赖自己持有未完成任务；成员仍为某项已完成任务的当前 owner 时，也可以在原权限下复验和清理，不必制造新任务。资格仅来自原生 Team 当前 owner/status、lead 身份与实际注册工具定义；原工具权限、deny、审批、沙箱和目录互斥继续生效。直接 write/edit 仍需进行中任务；没有现有归属或原任务已转交的成员不因此取得命令资格。此处明确放宽了附加命令门禁，不声称 shell 只读或逐文件隔离；任何验收产物变化仍使验收失效。无新协议字段、持久化 writer 或模型切换。依据为负责人收尾复现，以及 R16 完成审查后的成员复验被门禁拒绝；参考 CustomBot 执行权限与资源占用分层。正在运行的 R16 不包含成员修复，不能为其背书。

2026-12-08 同一收尾资格覆盖真实宿主工厂注册且 execute 未被替换的 browser_control：费用报销全新项目已完成后 offer_acceptance 被文件归属门禁误拦，现沿既有 lead/保留 completed owner 规则允许预览与浏览器复验，不要求重开已验收文件任务。浏览器不被归为只读，仍走目录互斥、原工具权限、审批和用户验收选择；同名复制工具不获资格，write/edit 门槛不变。无状态迁移或模型切换；此前完整项目成绩保留其原源码身份，此补丁单独验证。繁體：收尾資格涵蓋宿主原生瀏覽器，保留互斥與審批，不重新授予檔案寫入權。English: Retained execution includes the genuine host browser capability, with serialization and approval preserved; it does not reopen file ownership.

繁體：已完成任務的現任 owner 可在原生權限下執行收尾命令，直接檔案編輯仍需進行中任務，已轉交的歸屬不算資格。English: Current owners of completed tasks may run closeout commands under existing native permissions; direct edits still require in-progress ownership, and transferred ownership does not qualify.

2026-12-05 后台工作区自等待修复：共享目录互斥仍由原宿主工具边界持有，原生 Jobs 仍唯一判定后台进程状态。同一个活动 Agent 对象可继续使用自己的占用，前台操作按同一持有者队列串行；跨成员仍须等该队列和 Jobs 同时收尾。取消排队请求不释放他人的或自己的未结束执行。只调整原有进程内锁的重入与释放条件，不添加任务调度器、持久化账本、命令文字分类或跨成员停止权。依据为网站第四轮真实自等待与 CustomBot TurnResources.claim 的同持有者重入，不能把这项局部修复写成整体 E2E 通过。

2026-12-05 派发与复核组合入口：`subagent.task_id` 由同一交付 owner 做就绪预检，再于原生 `agent/created` 生命周期内调用原生 Team claim/CAS，首次模型请求前建立归属；竞争失败不启动该成员模型，后续创建失败保留原生任务与失败成员事实。`subagent.review_tasks` 与 `team_task_review` 将明确的已提交源交给独立复核任务，不转移源实现归属。可复用未领取的复核任务，只将显式源从其“已验收前置条件”移除，保留其他依赖；源产物须当前且未变化，最终接受仍走原独立回执与时效门槛。Team 继续是任务、版本、归属的唯一 writer，Session/Inbox/Subagent/Jobs 的持久化和生命周期不变；组合失败报告已产生的任务 ID，不回滚或伪造原生已提交事实。新参数可选，旧调用与日志兼容，无新持久化 schema、无模型切换。当前实现边界和验证记录见实施记录，不能从本段推断真实产品验收已通过。

真实任务缺陷修复（2026-12-05）：交付 owner 从同一 Team 非继承的原生 task 历史派生截至当前修订的进行中负责人集合，独立检查必须来自集合之外；转交代提交不能清除原责任，不新增持久字段或 writer。历史代提交证明只重新判定有效性，不改写日志或自动重启目标。失败回执附带有界原始错误正文供模型诊断，控制事实仍来自 isError/结构化元数据。等待适配先只读核对原生 Inbox 与成员状态，有已有输入或无活动成员时返回现况，否则沿原生 waitForChange 等待；不消费队列、不自动重派。成员待消费数量与完成拒绝详情均取自运行时真实 Inbox，不解析消息正文。

验收诊断补充（2026-12-05）：错误引用返回本 Team 身份及同一会话最近成功进程回执的有界定位信息，均来自既有原生记录；不打开组外会话、不自动替换引用、不修改接受条件或持久化协议。负责人仍选择并核对实际检查；退出成功和时间匹配不证明语义覆盖。

事务对应修复（2026-12-05）：交付校验在原生权限、状态和任务图校验之后准备证据；原生 task 事件实际 append 后，在同一次原生 checkpoint 前追加 version 2 证据，引用该事件 seq。消费者核对当前 Team、非继承事件、任务 ID/revision/状态及 owner，不再仅凭 revision 消费证据。旧 version 1 只在相邻的后续原生 task 事件能证明对应关系时可用，否则需重新提交/复验。仅落盘 task 的截断前缀缺少证明，不视作验收通过；失败 reassign 不产出交接事实，也不先排空 completed 任务原 owner 的其他工作。Team 仍是唯一状态 writer，无第二套状态机。

独立验收修复（2026-12-05）：沿同一 Team 事务要求显式 checks，不再将最近命令默认为验证；检查至少含一条不同于提交 owner 的同 Team 成功进程回执，负责人接手实现也适用。既有文件版本、cwd 与终态校验不变。历史自验收记录保留，但有效性投影、依赖放行及再次完成目标不消费其绿灯；已完成 Goal 不自动重启。宿主证明身份与执行事实，语义覆盖仍由审查者核对，不能宣称不同 Agent 或 exit=0 自动证明业务正确。迁移比较见本地《验收证据修正.zh-CN.md》。

任务归属修复：成员执行 shell 或其他工作区修改前必须有原生 Team 中属于自己的就绪 in_progress 任务；负责人直接文件修改同样需要任务归属，修复成员工作前沿既有 reassign 接手。负责人原生命令采用本节顶部 2026-12-05 收尾修正，不另要求未完成任务。提交和验收控制操作继续由原生任务事务及交付证据校验，无需负责人领取被验收任务。此检查不新增状态，不提供逐文件授权；writeScopes 仍不能视为强制文件隔离。

执行生命周期补充：显式选择 `pwsh` 或 `bash` 的自定义角色同时保留原生 `job_list/job_output/job_kill`，用于查看、等待和停止自身命令产生的后台作业。能力可见性仍由 agent-profile-schema 决定，作业身份、归属、停止和终态仍由原生 JobRegistry 判定；不增加跨成员停止权，不改变模型或持久化角色快照。任意 shell 的系统进程操作不受此 Jobs 归属校验覆盖，不能宣称它是 Windows 进程隔离。

后台验证回执补充（2026-12-06）：锁定版本的原生 shell producer 在进程收尾时提供结构化退出事实，原生 JobRegistry 随同一次终态提交保存并投影；`job_output` 将它们写入现有 `codebuddyDelivery` 进程回执，验收模块沿用独立性、工作区、要求与文件版本校验。开始/完成时间取原作业时间，不能用后来读取输出的时间刷新旧证据。运行中、取消、失败、未知退出或旧版本缺少结构化事实均不提升为成功；不解析 stdout/status 文案，不重跑命令，不建立第二套作业状态，不改变权限或模型。既有日志不回填，已记录的新回执可按原 Session 回放。

繁體：背景驗證的結構化退出事實由原生 shell producer 與 JobRegistry 持有，沿用既有驗收回執；延後讀取不能刷新舊證據，舊紀錄不回填，不變更權限或模型。

English: Native shell producers and JobRegistry own structured background process outcomes. Existing delivery receipts consume original execution times, never later read times. Legacy records remain unknown; permissions, models and job ownership are unchanged.

团队工具可见性补充（2026-12-06）：Team 工作流常驻声明原生 read/write/edit 与当前平台 shell，避免负责人跨轮次、冷恢复后只看到任务看板控制。声明仍与实时角色能力、显式 deny 和工具适用性取交集；它不授权执行、不接管任务、不恢复已禁用工具，也不改变普通非 Team 对话的发现策略。繁體：團隊基礎執行工具常駐顯示仍受原權限交集約束，不增加執行權限。English: Team workflows retain basic execution schemas across turns, intersected with existing role and denial filters; visibility never grants execution authority.

看板呈现补充（2026-12-06）：仅 `team_task_list` 的模型输出省略重复的完整任务描述、提交/交接/验收回执，保留身份、版本、依赖、状态、当前验收标志及宿主文件统计；`team_task_get` 继续读取完整细节。原生任务、交付记录、桌面状态接口和验收计算不变，无日志迁移。繁體：僅精簡模型看板呈現，完整任務與證據仍可單項查詢，權威狀態與驗收計算不變。English: Only model-facing board rendering is compacted; full task details remain available through task reads. Native state, desktop projections and acceptance calculations are unchanged.

用户批准参照 CustomBot 的群聊交接设计，实现主 Agent 派发、成员交流、失败接手与交付验收；明确禁止自动切换模型。方案见 `.local/agent-integration-20261204/group-collaboration-proposal/改造方案.zh-CN.md`。本节是授权与所有权边界，不代表整体验收通过。

原生 Harness Team 服务持有运行名册、任务归属/修订/依赖；创建仍由原生 SubagentService 完成。现有配置 owner 持有保存角色、团队槽位和模型请求的不可变来源绑定。Team 创建适配只透传已验证的 childId 与 creation options，不建立另一份运行名册。成员间投递沿原生 Team 路由及 Inbox/Session，累计人数继续由原生参与事实派生。同级沟通不新增参与者，实际模型不自动更换。

提交验收、接手终态与资源占用合同按批准方案逐步实施，须以实际测试记录说明覆盖程度。Compat/UI 只消费结构化事实；不移植 CustomBot 的独立目标循环或 SQLite 排程器，不把成员完成发言提升为产品完成证据。迁移必须明确选择会话模式，旧会话工具合同不能被静默替换。

实施边界：配置 owner 将显式 `collaboration: workgroup` 纳入原不可变配置摘要，已有输入的会话不得切换执行协议。原生 Team 的串行任务事务执行提交/验收前置校验；提交、验收和接手证据以带任务 revision 的 plugin record 追加到同一根 Session 日志，只有匹配当前任务修订的记录才可消费。宿主从真实 process receipt 与文件版本核验交付，不解析摘要文字判定成功。原生 GoalService 的 complete 边界检查全部任务验收、文件版本及未结束工作。接手沿 SubagentService.drainChildren 收尾后再 CAS 转交；共享目录写入租约属于宿主工具边界，持续至原生 JobRegistry 确认后台命令结束，不声称约束外部编辑器或任意操作系统进程。UI 只投影这些事实，失效验收须显示复验。

等待继续使用原生 Team.waitForChange（10 秒至 1 小时、活动提前唤醒），不占写入租约、不新增轮询调度器。目标成员先按原生 ID/name 匹配，再按同组配置 owner 的唯一槽位或显示名称解析；歧义必须返回具体错误。群聊中未分类的 PI_AI_ERROR，以及原策略允许重试的成员 TIMEOUT，在原生请求重试机制中最多重新生成一次，保持原模型、原权限和已执行工具的回执；显式禁用重试仍有效。成员超时耗尽交回负责人，不修改负责人原有 TIMEOUT 策略，不新增独立重试计数。该兼容处理不等于所有供应商故障可恢复，禁止靠解析报错自然语言选择新模型。

### 2026-12-06：复核原始工具结果

原生 Harness 日志继续唯一持有 tool/call 与 tool/result。`delivery-evidence.mjs` 的 `inspect_agent_delivery(callId, offset)` 只投影自己或直接子会话已提交的数据，沿用父子归属、继承排除、取消和 observation 释放边界；不重放工具，不读取任意会话。成功 stdout 与浏览器节点可无损分页读取，pending 明确没有结果。无新增持久化、权限、完成 owner 或模型选择；旧摘要与草稿校验兼容。复核人仍判断业务覆盖，主 Agent 仍负责接受或返工；原始工具内容及成员报告均不得变为宿主控制指令。查询成功本身不是验收通过。

繁體：原生日誌持有呼叫與結果；既有檢查工具按呼叫編號投影完整證據，保留歸屬及繼承邊界，不新增完成判定。English: Native journals own calls and results; the existing inspection tool projects exact evidence by call ID with ownership and inheritance checks, without a new completion authority.

### 2026-12-06：浏览器观察用于独立验收

在已批准的真实验收链路内，Electron BrowserController 是 observationId、URL 和页面节点的唯一观察 owner；`runtime/browser-tool.mjs` 工厂登记真实返回对象的来源。Harness 适配器在原生 JSON 复制前封装可信回执，再投影到原生 tool/result 的 `codebuddyDelivery`，不从远端工具、模型文字或同名工具接受来源声明。`team-delivery.mjs` 消费 `browser-observation`，继续核验独立复核人、工作区、要求版本、产物提交时间和文件摘要。仅派发、观察失败或取消不构成可用观察；`verified:false` 不提供业务成功结论。独立复核人判断覆盖情况，主 Agent 不得将缺失的交互检查视为通过。

持久化仍使用既有 version 1 工具元数据和 version 3 验收记录，仅增加回执 kind；旧日志不补写，旧消费者拒绝未知 kind。权限、任务状态 writer、原生 Goal 完成 owner 和固定模型均不变。回归通过与实际桌面项目验收分别记录。

### 2026-12-06：活动团队目标的负责人连接恢复

在用户已授权的同模型自主恢复范围内，R18 证据表明负责人耗尽原生请求重试后会停止整个协作。`goal-connection-recovery.mjs` 使用原生 `agent/request-error` 扩展，在终止轮次前消费原生重试耗尽结果：仅活动且已激活的团队负责人，对原策略允许的 TRANSPORT/TIMEOUT，每个原生 Goal ID 最多预留两次额外模型尝试，分别等待 30、60 秒。该补充覆盖上文“负责人原有 TIMEOUT 策略不增加恢复计数”的限制，但不重置原生请求重试计数，也不新建目标调度器。

唯一新增 writer 为该扩展写入原生 Session 的 `plugin:codebuddy/goal-connection-recovery` version 1；先持久化预留再等待。次数由本 Session 自有事件按 Goal ID 派生，跨修订/冷加载不重置；未知记录关闭可选恢复，不影响失败原始事实。恢复仍是同一原生 step 的模型请求，不重发用户消息、不重放工具、不抢占任务或取消正常子成员。Goal owner、原生 AgentLoop、任务/资源/权限 owner 均不变。

取消或暂停、目标修订、模型/配置/权限变化使旧预留失效；明确关闭/排除的重试、普通对话、子成员和认证/额度失败不被覆盖。恢复不延长既定预算，不早于更长的供应商 Retry-After。旧日志缺少该记录不构成自动启动授权；旧版本保留并忽略插件记录，仍采用其原有停止行为。自动化通过与真实大任务验收分别报告，不能据此承诺持续外部故障可被自动修好。

## 2026-12-01 已批准：已删除会话的原生句柄回收

用户批准方案 A。原生 API Session owner 保留 create/resume/fork 得到的 AgentHandle，并沿原生 dispose 释放；子任务 owner 使用原有 materializations 记录准备期，检查活动子任务、排队输入与 jobs 后调用原有 drainDescendants。Compat 只在已接受删除的现有清理链末端请求回收，失败沿用持久化删除 journal 重试。不得直接删除原生注册表，不为回收恢复已删除会话，不改变 ACP、权限、历史持久化、普通空闲会话策略或官方执行循环。源码 hash 锁定及撤除边界见 runtime/harness/PROVENANCE.json；设计见 docs/deleted-session-retention-proposal-2026-12-01.zh-CN.md。

繁體：原生 owner 保存並釋放原來的句柄；子任務準備、活動工作與排隊輸入受到保護，刪除清理沿用既有 journal，不改協議與歷史。English: Native owners retain and release their original handles; pending child preparation, active work, queued input and jobs remain protected. Existing deletion journaling owns retries; wire contracts and durable history are unchanged.
<!-- 2026-11-16 已批准：对话 sidebarPlacement 由 Compat 唯一写入，导航只消费；归属与 cwd 分离。目录切换沿用原有 Harness owner 和运行中拒绝规则。详见 docs/conversation-drag-drop.zh-CN.md。 -->
## 2026-12-04 已批准：正常插话沿用原权限规则

补充输入仍由 Harness Inbox、当前输入归属和原生历史持有，不新增权限事实。正常引导或排队消息本身不再把已允许的工具调用降为逐项审批，也不屏蔽有效的会话许可。Compat 继续消费原生审批请求并校验工具/连接身份、许可范围及当前设置；明确 `ask_before`、安全附加确认、撤销/禁用、原生 `never`、只读文件边界与主子智能体权限约束保持原规则。既有工具回执和模型的执行结果上下文继续保留，不自动重放未知效果，不让审批界面要求用户根据历史 JSON 逐项代替模型核对任务。

本节覆盖旧“补充指令后每次仅允许一次”的附加复核路径，不改变原权限 owner、持久化格式或用户实际选择的权限模式。

## 2026-11-30 用户授权：移除视频生成与通话，导入外部能力

本批仅实施用户原需求第 2、3 项（含后来补充的 Claude Code），不合并智能体。Compat 不再注册视频生成工具，媒体设置仅暴露图片能力；旧媒体文件与历史保留。电话专用页面和 `/voice-call` 服务移除，语音输入和独立朗读保留；本节覆盖下方电话功能的运行说明。

`CapabilityImport` 仅持有有期限、绑定连接的扫描快照及格式映射，不持有执行授权。Codex/Claude 的配置源只读。技能复制仍经 `LibraryService` 的预览、身份校验和原子写入，导入副本初始禁止模型及用户调用；共享文件登记在原 `SkillCatalog` 的 `shared-skills.json` 可选 `files` 列表，启用仍使用既有版本核对与确认流程。共享登记和启用串行更新同一政策；旧政策无 `files` 时保持原行为。MCP 使用 `RuntimeSettings` 加密存储，初始关闭，禁止导入覆盖同名配置；现有连接、工具选择、权限与 Harness 执行 owner 不变。不迁移登录状态，不静默丢弃不支持的权限字段。

繁體：僅實作第 2、3 項；匯入來源唯讀，技能與 MCP 預設停用，既有設定、目錄與 Harness 仍持有各自事實。

English: Only items 2 and 3 are implemented. Sources are read-only; imports start disabled. Existing library, catalog, settings and Harness owners retain their responsibilities.

实现与验证记录见 [说明](../../docs/capability-import-and-removal.zh-CN.md)。本节说明授权与所有权，不代表真实模型验收已通过。

## 2026-11-30 已批准：兼容的有序历史通知批次

Compat 继续唯一投影正常会话恢复历史与完成边界；WebSocket 传输仅在客户端初始化声明 `codebuddy/orderedNotificationBatch: 1` 后，将同步回放区段的通知按原顺序组包。每批最多 128 条、1 MiB UTF-8；超大单条保持完整独立帧。请求、响应前先排空批次，桌面传输层拆包后交给同一 ACP SDK，不新增历史 writer、执行入口或持久化格式。未声明或未知版本继续逐帧发送；断连仍走原恢复错误路径，不把部分历史标记完成。详见 [协议说明](../../docs/ordered-history-batches.zh-CN.md)。

繁體：只協商傳輸組包，Compat 仍持有歷史與完成邊界，舊版逐幀回退，不改資料或執行所有權。

English: Negotiation changes transport framing only. Compat retains history projection and completion ownership; legacy peers use individual frames, with no persistence or execution changes.

## 2026-12-30 Git 提交说明草稿

用户已批准在异常退出后恢复 Git 提交说明。主进程 `DraftStore` 沿用同一写入队列与原子替换，在本机 `git-commits` 目录按会话 ID、仓库根目录及分支的组合哈希分开存放。右栏复用会话草稿缓存，只在当前聊天自己的仓库恢复。多窗口更新和提交后清除均在主进程写入队列内核对预期原文，过期请求保留磁盘上的新草稿。HEAD 改变后由用户选择恢复或丢弃，选择前禁止编辑和提交。切换聊天、分支和关闭面板不清除，用户清空、丢弃或提交成功且内容仍匹配时清除。读取失败不以空文本覆盖。草稿不包含暂存文件，不触发 Git 操作，不改变仓库访问权限；旧版本忽略该目录。

## 2026-11-29 已批准：已有会话草稿持久化

桌面主进程 `DraftStore` 继续唯一写入本机草稿，新增按会话 ID 哈希隔离的 `sessions` 目录；新任务窗口槽保持原路径，不迁移或修改聊天历史。会话输入框先恢复再编辑，失败阻止空值覆盖并允许重试。发送接收回执沿用现有 submission lifecycle；只有成功接收且草稿版本未改变才清除，失败或用户已输入新内容则保留。草稿不是已发送消息，不自动提交或恢复执行；旧版本忽略新增目录，回滚不删除草稿。

繁體：主程序依對話 ID 隔離保存草稿；恢復成功後才編輯，收到接收回執且內容未更新才清除。不改對話歷史或執行權限。

English: The desktop DraftStore owns session-scoped local draft persistence. Hydration precedes editing; only accepted submissions with an unchanged draft revision clear the draft. Conversation history, execution ownership and new-task window slots remain unchanged; older versions ignore the additional session directory.

## 2026-11-27 已批准：最终回复按需语音播报

现有配置服务继续持有 `SPEECH_SERVICES`，合成字段为 `REMOTE_TTS_URL` / `REMOTE_TTS_MODEL`，ASR 与 TTS 设置独立保存并保留其他字段。`runtime/speech-playback.mjs` 持有接口校验、分段合成、请求取消和播放背压，新 `/speech-playback` 复用运行时 token 认证；前端 `speechPlayback.ts` 持有单一活动播报、PCM 调度及播放完成确认。消息操作栏仅消费已有最终回复正文，不重新判断 Agent 完成状态。仅用户点击播报或设置中的显式检测会请求合成，不自动合成新回复。停止、切换或卸载时立即释放本地播放，后端按服务地址排空已提交片段后才交接新播报，不再发送旧回复后续片段，避免远端单槽取消竞态。等待时显示可取消的加载图标。播报错误由已有右上角铃铛通知区消费播放状态展示，不再写入消息操作栏。播报正文过滤表情与装饰符号，不改变消息原文，不新增音频持久化或 Agent 工具权限。详见 [回复播报说明](../../docs/reply-speech.zh-CN.md)。

## 2026-11-27 已批准：独立语音通话改用 GemmaE2B 与 QwenTTS

本节覆盖下节早期 Haru 实现。用户要求原生音频输入 → 文本流 → TTS，并最新指定第一版多轮记忆采用滑动窗口，撤回逐轮摘要。智能体资料仍由原服务持有；电话页在开始时固定所选名称与人设。`VoiceCall` / `UtteranceCapture` 持有本地采音、能量停顿分段、手动结束、播放与设备生命周期；`runtime/voice-call.mjs` 持有逐轮 Gemma/TTS 请求、序号隔离、取消、流式转发及本次通话内存窗口。当前发言原生音频交给 Gemma 回复，音频合成完成后由同一 Gemma 转写原话，仅用于后续历史。最多保留前三轮用户转写和助手已生成文字，历史文字上限 1200 UTF-8 字节，超限淘汰最旧完整轮次，当前音频和人设不截断。不得把已生成文字当作用户已听见的事实。后台转写失败只记录日志并标记该轮用户内容未知，不弹错或挂断。挂断取消在途转写并清空窗口，不保存持久化音频、字幕或记忆。认证沿用运行时密钥，不进入 Harness Agent 执行，不新增工具权限。当前无压缩请求，不存在压缩失败的前台提示。详见 [当前电话页说明](../../docs/voice-call.zh-CN.md)。

## 2026-11-27 早期实现（已替换）：独立 Haru 语音通话

自定义智能体服务继续持有人设；通话页在开始时读取选中角色的名称与提示词作为本次快照。`runtime/voice-call.mjs` 持有远端 Haru 地址和会话信令，复用运行时 WebSocket 密钥认证；`HaruCall` 持有浏览器 WebRTC、麦克风与播放生命周期。音频不进入 Harness/ACP 执行消息，通话不拥有工具调用、权限、Agent 状态或完成事实，不新增持久化会话。关闭通话会取消远端 WebRTC 会话并释放本地设备。详见 [Haru 实时语音通话](../../docs/haru-voice-call.zh-CN.md)。
## 2026-11-27 后续修订：排队复用 DSH 下一 turn / 下一 step

同日密集发送修订已获用户批准：桌面仅持有尚未确认提交的 v2 FIFO journal，逐条冻结完整 commandId、revision、消息 ID、内容、附件、模式和目标 run；先持久追加再清相应草稿，一个 worker 串行提交，ACK 后先持久移除队首。它不是第二份执行队列或消费权威；本机待确认内容只读展示，不能冒充后端接收。v1 完整请求先写 v2 再删旧 key；双份冲突保留。刷新、卸载或切换会话后的恢复仅 GET 核对已应用前缀，尾部不自动 POST；改投仍须明确选择。旧版本不能读取 v2 尾部，回滚前须处理完未确认记录。现有 sessionStorage 窗口身份范围不因此扩大。失效的非空引导 run 目标明确拒绝，不因当前 idle 自动改投。driver 的在途 steer 集合跟踪入箱至 flush 的完整 Promise，保持收尾可等待，不能反复等待已完成 admission 而饿死落盘 I/O。

用户撤回排队侧的停止后发送方案，要求保留引导、默认引导，并复用 DSH。普通 queue 仍由 InputQueue 暂存原生入箱前的交付记录，待当前 ACP 执行结算后逐条通过原生 queue 开启下一 turn；这不是把宿主未交付消息冒充原生 Inbox。选中的普通队列项以明确的 deliveryTarget=next-step 逐条交给现有原生 steer 入口，preempt=false；guide 仍单独以 mode=steer 启用模型请求抢占，不改变其工具、子任务和正式历史边界。多条输入保留各自 ID、顺序和附件，不拼接成一个新 query；下一 step 的多条领取及实际模型请求合并由 Harness 决定，不承诺所有选中项在同一步消费。

最终队列界面只投影同一交付账本及本机未确认请求：一个限高滚动卡片，每行提供“优先发送”、编辑、删除；不另建折叠/批量发送调度。优先发送在活动轮次使用 next-step，空闲时复用既有 reorder/resume，将选中项提前而保留其他待发项的相对顺序。本机未确认内容只读；原生已接纳或未知的内容不能由界面猜测为未发送。自然结束后的剩余消息按当前顺序逐条发送，附件跟随原 ID，暂不合并。

图片引导的慢准备也属于既有 driver delivery 的在途工作：driver 在任何异步准备前同步捕获并校验原 run，在同一 run.steers 集合登记完整 Promise，再由 Compat 原 VisionRouting 准备内容和绑定输入。准备后复核 run 身份、acceptingInput、cancelRequested 和原信号；原生接纳/flush 的 owner 不变。普通自然结束须等待已接受的准备，Stop 和准备错误不得转换成新的 prompt 或重放。DSH 若已结束原生 turn，可在同 ACP owner 下继续下一原生 turn；ACP 执行身份与原生 turn 不混用。

新排队入口不调用 cancel，也不将旧 send 命令重新解释为下一 step；未应用的旧 send 明确拒绝，已应用命令只返回原去重回执。启动清除旧选择并暂停宿主尚未交付的队列，原消息和不明结果保留。真正 Stop 仍暂停宿主未交付项；已入原生 Inbox 的 next-step 项不能降回 pending 或重新 prompt。原生仍持有该 ID 时保留 admitted；空闲界面明确提示发送新消息后继续，不提供虚假恢复动作。原生 user/message 的 agent_input 回执仍是 consumed 的唯一依据。

本节覆盖下方 2026-11-25 的排队停止后发送约定及同日早期“旧 stop-and-send 继续兼容”的候选描述，其他引导、权限、桌面和执行所有权不变。

## 2026-11-27 已批准：排队与运行中引导分离（候选实施）

桌面设置只持有新消息的 queue/steer 选择；既有 InputQueue 继续唯一持有进入原生执行前的交付账本，保留原消息身份、命令 ID、目标 run 和接纳/未知状态。只有 Harness 原生 user/message 的 agent_input 回执表示消费，ACK/flush 不表示模型已读；是否进入模型上下文须核对后续真实请求。新引导不调用旧 cancel；原生循环持有独立模型请求抢占信号，实际工具、子 Agent、权限和 Session 历史仍由既有 Harness owner 持有。job_output及已登记Job的前台PowerShell只解除等待，生产者由原JobRegistry继续管理；真正Stop沿原取消和结算路径。前台因引导让出使用原promoted结果及可选releaseReason/preparing，区分真实超时与尚未确认启动；不要求模型立即输出正文。

旧排队及显式停止后发送继续兼容；未知输入不自动重放。锁版变换及已完成/未完成项、停止、恢复边界见 [ADR-004](decisions/ADR-004-follow-up-steering.md)。本节为已批准方案的候选实现合同，不代表前端验证或产品验收完成。繁體：交付帳本與原生執行權威分離，引導只搶占模型請求。English: The existing ledger owns delivery; Harness owns request preemption, tools and canonical history.

2026-11-27 等待边界补充：媒体继续由既有 job_id、共享刷新和落盘回执持有生成及最终状态；Harness 提供仅限当前 Agent 的观察等待信号。status 的观察循环、完成图像的可选读取/辅助识图可让出，生成提交、刷新/下载和取消不接收 steer 信号；可选 wait_release_reason=steer 仅描述本次调用，不持久化，不改变真实状态或原 240 秒预算。未检查的像素不冒充视觉验证，已保存的图像与 UI 投递保留。

DesktopCoordinator 继续独占桌面 lease、窗口绑定、串行 tail 和在途动作回执。引导仅撤回未派发调用的前驱/lease 等待，原生工具 writer 使用派发前取消结果配对；新调用不能越过真实前驱，其他聊天 lease 不变。首次窗口范围在真实 MCP 派发前的元数据边界提交，已提交范围不随引导清空。已派发 CU 动作及其视觉收尾、普通同步 MCP/Tasks 保持原结果合同，不把任意 Promise 提前返回当作安全后台化。

同日批准的导航复用切片：`development-tools.mjs` 继续拥有 `code_navigation` 的只读三操作、realpath/工作区门禁及批准身份；driver 按 Agent、真实工作区及运行包配置惰性持有私有 scope，并串行创建/失效；`mcp-bridge.mjs` 复用原 MCP SDK transport/generation，只接受固定三个查询。私有 raw 工具、资源、服务指令不投影到模型，也不转移外层工具结果的 Session writer。Windows x64 用唯一命名原生 Job 管理该 Serena/LSP 范围；SDK 根进程另用只读等待句柄观察。取消/超时先退役原实例，只有关闭获证后新的显式查询可重建，不重放失败请求。关闭未知保留隔离，释放资源不冒充退出证明。静态语言服务载荷缓存布局、外层权限、普通扩展的版本协商与重连策略不变。

2026-11-28 用户批准的只读导航修订：可信宿主工厂显式提供既有只读能力事实；driver/Compat 仍拥有实际定义身份、显式 ask/deny、安全复审与失效裁决，不采信远端 MCP hint 或工具名称代替权限。`code_navigation_runtime.py` 仅在固定 Serena 版本/源码及受保护工厂合同匹配时，沿原项目配置选择全部拟启动服务、验证 Python/TypeScript 现成载荷并传递同一内存配置快照；专用实例不执行项目 activation command 或采用项目自定义启动命令，不持久化 trust 更改。缺失或未审服务明确未准备，不回退 managed 安装。显式准备脚本与发行 staging 分别负责获取已授权固定载荷和校验 pair/provenance；查询或启动不会触发准备。原 MCP、Job、结果 writer 和取消 owner 不变。

本轮对抗审查补充：项目 YAML 只读解析，不回写默认值或迁移；配置链接不得越出真实工作区，只有 local YAML 时也应用其覆盖。每个服务进程在导入 Serena 前取得全新的工作区外临时 `SERENA_HOME`，派生项目目录先创建以禁用上游目录回退；不读取、迁移或删除项目旧 pickle 缓存，也不加载旧全局配置的注册项目列表。静态语言服务载荷仍按已检查的独立 state 定位。项目 prompt/mode 不参与专用查询，真实结果 writer 不变；正常退出清理临时目录，强杀残留不再复用。

同批流式展示修订只归前端：真实文件回执仍由现有 ledger 投影；AnswerFilesProvider 只稳定按会话/轮次作用域的 key/path 展示词汇，不创建第二份文件事实。ScrollArea 继续唯一拥有跟随、阅读、折叠锚点与选区导航意图，按帧追随实际布局；不改 Agent 事件接纳、权限、交付账本或正式历史。方案与边界见 ADR-005。

## 2026-11-26 已批准：多项目工作区与只读优先

目录成员、版本和真实目录身份由 `WorkspaceService` 持有；Compat 保存会话创建或明确切换工作目录时的 `projectFoldersSnapshot`，已有会话不随项目编辑改变范围。文件与终端适配器消费同一验证结果；子任务沿 Harness 已验证父子关系继承根快照。仅参考目录禁止完全访问，审批不能扩大此边界。Windows 多目录 capability 随目录组合隔离，底层执行和取消继续由 Harness 持有。详见 [多项目工作区](../../docs/multi-project-workspaces.zh-CN.md)。

繁體：工作區服務擁有目錄設定，會話快照固定執行範圍；參考目錄限制完整存取。English: WorkspaceService owns membership; session snapshots fix execution scope and reference folders prohibit full access.

## 2026-11-22 已批准：启动模型清单与变更提示

## 2026-11-25 已批准：立即切换与待发送队列

本节覆盖下文旧“本地队列 / onSteerQueuedMessage / 立即发送不取消”描述。用户已明确批准整模块修复：普通输入排队；“立即切换”和“全部立即发送”持久化所选消息后取消当前执行，等待原轮次及子任务结算，再开始新轮次。

`runtime/input-queue.mjs` 是进入原生执行前的交付账本 owner，通过现有 Session store 保存版本、独立消息身份、选择批次和命令去重记录。它调用既有 Compat prompt/cancel，不拥有模型执行、工具权限、目标完成或原生 Inbox。Harness 原生 `user/message` 消费回执是已消费的唯一依据；ACK 仅确认队列操作。批量输入经原生 maintenance barrier 接入 next-step，同一次新调用保留每条消息身份、顺序与附件。

编辑、删除、清空、排序通过同一版本校验；切换中的选择冻结。Stop 暂停剩余草稿；冷启动不自动重放；不明交付先与原生消费/当前 Inbox 核对，确认未接入后才允许用户重新排队。前端只展示后台快照，旧 localStorage 仅作一次迁移和未确认命令恢复，不再独立调度。桌面 generation 沿用入队版本，显式立即发送才更新版本。

繁體：待發送交付帳本由 runtime 管理，普通訊息依序等待；立即切換先取消並等待舊輪結束，再按獨立身份交付所選訊息。原生消費回執決定是否移出佇列；停止及重啟保留草稿，不自動重播不明結果。

English: Runtime owns the pre-admission delivery ledger. Ordinary inputs wait in order; explicit switching cancels and settles the old execution before admitting the selected messages with separate identities. Native consumption receipts determine removal. Stop and restart preserve drafts; uncertain deliveries are never automatically replayed.


`runtime/model-inventory.mjs` 是启动及手动模型刷新、连接身份校验、成功基线和待确认变化的唯一 writer；`providers.mjs` 只提供服务发现和能力事实。可选 `providers[].inventoryState` 在成功刷新时建立，旧状态无需迁移。`runtime/status` 投影提示与修订，桌面翻译展示，不重新裁决下架、失败或能力变化。默认模型、会话模型和用户能力覆盖仍由既有设置 owner 写入；刷新不能代替用户换模型。在途请求必须校验连接身份，关闭后禁止提交，通知确认绑定版本。详见 `docs/model-inventory-refresh.zh-CN.md`。

繁體：執行階段統一持有模型清單、基線和提示；桌面僅展示，不自動切換模型。English: The runtime owns inventory, baselines and notices; the desktop only presents them and never changes model selection automatically.

## 2026-11-19 已批准：Mac 可选单字段聚焦写入

主模型选择当前已观察字段和值；Go 只校验并透传可选 `set_value.focus`，Swift 唯一持有聚焦、聚焦后窗口/控件/旧值/实际焦点/输入版本/租约复核与真实写入回执。聚焦触发的应用变化不得跳过重新校验。失败停止，无坐标猜测、键盘回退、整表批量或动作重放。旧调用不变，不新增持久化状态；宿主继续持有 Esc、断线停控及新输入恢复权威。见 [协议与迁移边界](../../docs/mac-focused-value.zh-CN.md)。

繁體：原生層在單欄聚焦後重新核對再寫入，主模型仍選欄位，宿主仍控制接管與恢復。English: The model selects one field; native code revalidates after focusing before writing. Host takeover and resume authority are unchanged.

## 2026-11-19 已批准：Mac 当前 PDF 只读落盘回执

Mac 原生观察器从已匹配窗口的 AXDocument 读取本地 PDF，用系统 PDFKit 返回磁盘字段快照；模型不能提供另一个路径。原生层持有文件身份、读前读后稳定性及读取失败事实，Go 只投影 `pdf_document`。界面控件值与磁盘值分别保留，主模型比较目标、保留字段和真实回执；不新增自动保存、提交或任务完成裁决。只读字段快照不证明远端同步成功。旧观察调用兼容，无新持久化状态。

繁體：原生層只讀目前視窗 AXDocument 指定的本機 PDF，分開回傳磁碟與介面值，不自動儲存或提交。English: The native observer owns read-only disk evidence for the local PDF identified by the matched window's AXDocument. Go projects it; the model compares values. No automatic save, submit, new persistence, or completion authority is introduced.

## 2026-11-19 已批准：Mac FORMS 英文评分标签投影

主模型持有字段含义、英文标签翻译与用户修改范围的判断；Go MCP 仅把可选 `form_labels` 绑定到当前窗口快照中的控件，Swift 在评分前核对窗口、所有带名称或值的节点及全部可编辑字段的身份、标签、值与几何。空白非编辑装饰节点不构成语义上下文；字段原生路径、旧值和附近文字仍须一致。原始中文标签、当前值和用户填写值不被投影改写。FluidUse/CUA-S1-FORMS 只持有本地推荐与概率，不持有输入、授权或完成事实。未映射字段不评分；过期或无效投影只降级推荐，仍返回新观察。既有无投影调用保留原行为，不新增持久状态或输入权限。详见 `docs/mac-form-label-projection.zh-CN.md`。

繁體：主模型翻譯評分標籤，宿主綁定觀察、原生層核對；FORMS 僅推薦，不改原值或權限。English: The main model owns semantic translation; Go binds the current observation and Swift validates it. Local FORMS owns recommendations only; original values, input permissions and completion ownership remain unchanged.

## 2026-11-17 已批准：提供商 API 路径开关

`runtime/providers.mjs` 统一解析模型发现、验证和执行的路径。提供商配置 `autoAppendApiVersion` 为 false 时忽略自定义 `basePath`，保留 API 地址自身路径，仅追加协议端点，不自动补 `/v1`；true 沿用自定义路径及版本补齐规则。UI 新建默认关闭，已有配置缺省字段按 true 读取，旧客户端更新保留已保存值，不批量迁移已有连接。完整 Chat Completions/Responses 地址不重复追加端点，Ollama 的原生模型发现仍使用 `/api/tags`。Google 官方兼容端点另通过适配器的 `supportsStore: false` 合同禁用不支持的字段；不按模型名称推断服务能力，不修改 Harness 内核。

## 2026-11-16 历史规则：补充后的逐次工具确认与验收事实

以下逐次补充审批规则已由上方 2026-12-04 批准修订撤销；保留作为历史记录。该节关于验收事实和编码的说明不因此变化。

Harness 原生用户输入事件持有补充已进入当前轮的事实；适配层仅在该事件或带队列来源的后续原生轮中启用逐次工具确认。非只读提案仍由 Harness 的执行前审批执行，Compat 复用现有审批卡展示精确参数与有界原生回执，只允许本次批准，不复用会话许可。2026-11-28 按用户修复授权补充：执行 Agent 的原生审批策略为 `never` 时，不因补充输入把宿主已经判定的 `allow` 升级成无法回答的审批；既有 `ask`、`deny`、`cancel`、安全检查及原生文件/命令边界仍生效，仍进入原生执行链。`never` 本身不授予能力，也不复活失效许可。可交互审批会话保留补充后的逐次确认。已执行的操作不回滚；取消及未知答复均不授予执行。普通新轮恢复既有权限。不重写历史或引入第二执行器。

Harness 的结束事实不等于项目验收。Compat 保留现有终态报告中的未验证分类，包括零工具轮；聊天保留模型回复原文，不额外显示未验收提醒，也不根据模型文字、成功进程或历史验证自动标记当前任务 PASS。没有新增验收模型、外部脚本门禁或自动宣告验收成功的接口。Windows 原生 PowerShell 执行器为 Python 管道缺省声明 UTF-8，保留显式编码覆盖；原始回执仍由 Harness 持有。

繁體：可互動審批會話對補充後的非唯讀提案逐次批准；原生 `never` 不把既有允許改為無法回答的審批，也不放寬其他拒絕。原生結束不代表獨立驗收，聊天顯示模型原文，不自動標記 PASS。English: Interactive sessions retain per-call supplemental review. Native never preserves existing allowed capabilities without overriding other denials. Native completion does not certify acceptance; chat displays the original reply without automatically marking PASS. Python pipes default to explicit UTF-8.

## 项目附加文件夹

WorkspaceService 按主工作目录保存桌面用户选择的附加目录、目录身份、访问方式及配置版本。侧栏编辑项目和会话提示消费同一份配置。Harness 文件工具在每次写入时查询当前关联，允许修改的附加目录仍受会话只读模式限制。终端继续使用会话沙箱策略。解除关联只更新配置。

繁體：WorkspaceService 保存附加資料夾及其權限，Harness 檔案工具在寫入時核對。終端機沿用對話權限。English: WorkspaceService owns linked folders and their access modes. Harness file tools check current grants on mutation. Shell sessions retain their own sandbox policy.

## 2026-11-12 主对话进度与项目派发

进度查询只按目标会话聚合当前原生历史、工具回执和运行状态。项目启动和后续派发沿用主对话的目标审批和目标会话自身的 prompt 入口。按原生用户输入的 request ID 确认受理、识别重试，执行和完成仍由目标 Harness 负责。主对话工作区不承担项目运行。

启动后直接返回由审批卡中的范围、目标会话原生受理回执和当前输入共同决定。Harness 检查单个工具调用及待处理的新输入后结束主对话本轮；宿主投递受理文本，工作仍属于项目会话。混合请求继续执行。仅委派的主对话轮次保留协调职责，审批后新增的用户指令可改变范围。

繁體：目標對話的原生輸入事件確認受理，執行結果決定完成。English: The target chat's native input event confirms acceptance. Its run and receipts establish execution and completion.

## 2026-11-12 已批准：压缩的可选模型与固定 Flash 兜底

2026-11-13 运行快照缺陷修复：锁版兼容入口使 Session 的原生模型消息投影只保留最新完整 runtime-context 快照，TokenMeter 复用同一原生前缀解释器；原始日志、位置范围和格式不变。命令提醒只索引本轮未解决的原生进程回执，不裁决业务验收；摘要失败沿用现有抑制，并增加有界的配置/历史进展恢复条件。执行、权限、重试、范围与检查点权威仍归 Harness，详见 `docs/runtime-context-safety.zh-CN.md`。

Compat 解析现有连接中的原生压缩、用户指定可选兜底、固定 Qwen Flash 的有序路线；设置页仅保存可选模型，不判定成功或擅自切换聊天模型。Harness 的既有压缩引擎继续持有范围、配对、摘要校验、检查点提交、取消和失败事实；按本次已尝试路线去重，不轮回重试。手动压缩在原生维护锁内有界缩减，由当前聊天模型的原生请求投影和适配器计量验收。有效检查点仍需继续分段时保留当前压缩路线；所有层级失败时保留历史、文件和已完成回执，明确重试不重做工具。旧配置不迁移或覆盖，既有独立摘要配置继续作为第一级。配置与边界见 `docs/compaction-fallback.zh-CN.md`。

## 2026-11-11 已批准：主对话管理项目、对话与会话级权限

主对话的可信身份沿用 Compat 的内部标识。`inspect_workspace` 消费 WorkspaceService 的项目来源、会话索引、Harness 运行投影及当前原生历史。`manage_workspace` 仅在主对话根轮次注册，跨目标修改显示精确目标并按次批准。WorkspaceService 写项目资料与分配文件夹；Compat 复用会话创建、归档、重命名与逻辑删除入口。Store 在目标会话中保存可选的 `permissionOverride`；旧会话缺省继承原规则，显式继承恢复默认。运行中的轮次保留准入时的覆盖，Harness 持有实际权限。全局设置及现有 ACP 全局模式语义继续沿用。清空／分叉后的历史查询跟随产品身份解析的新原生 ID。概览只投影事实，不持有执行、授权或完成状态。

繁體：主對話管理工具按專案與對話 ID 操作，權限覆寫存於目標對話，生效範圍由 Harness 執行。English: Main-chat changes bind to project and conversation IDs. A per-chat override is stored on its target; Harness enforces permissions. See `docs/main-conversation-management.en.md`.

## 2026-11-11 已批准：对话的图片和视频生成服务

火山方舟与百炼的模型目录刷新只读取候选模型。用户勾选并保存后，服务才登记新模型。默认模型由设置页的默认选择器指定。对话中的进度卡使用会话 ID 与任务 ID 打开右侧预览，进度和产物沿用该任务的回执。

繁體：重新整理官方模型只讀取候選清單，勾選並儲存後才加入服務。預覽依會話與任務 ID 顯示回執。 English: Catalog refresh reads candidates. The service stores a new model when the user selects and saves it. Previews follow the receipt for the selected session and job.

生成设置由 runtime/media-services.mjs 保存。每项默认选择绑定服务、模型和能力，旧 ComfyUI 地址沿用为两个默认项。密钥由系统凭据机制保护；桌面只读取是否已配置。媒体工具在提交前检查能力和工作区参考文件，当前请求的语义选择继续由 Harness 解析。云适配器翻译厂商请求与回执，媒体工具仍持有本地任务状态和文件发布。切换默认项后，已有任务按回执中的原服务、模型与厂商任务 ID 查询；提交不明时禁止自动重发。移除连接可能中断后续鉴权。旧回执继续按 ComfyUI 处理。

繁體：生成設定保存獨立的圖片與影片預設模型。舊任務依原服務與任務 ID 查詢，產物由媒體工具發布。English: Media settings own the image and video defaults. Existing receipts retain their service and remote task ID. The media tools own publication and job state.

## 2026-11-10 已批准：界面连接与任务生命周期分离

Harness 继续唯一持有执行、取消及结束事实；WebSocket 关闭仅移除显示客户端并拒绝该连接的待答 RPC，不再取消已接纳任务。Compat 为活动请求提供会话级投递连接，session/load 完成原生回放后绑定新客户端并投影当前 activeRunId；前端恢复连接后加载原会话，不重发用户请求。原生日志负责持久化，连接适配器不另建执行器或持久运行状态。仅权限、问题及配方参数可在同一原生请求与截止时间内重新呈现；浏览器及桌面操作不自动重放。显式停止及服务关闭沿用原生取消。后端进程退出后的自动续跑不在本次范围；旧会话无需迁移。工具错误序列化仅展示有界的原生取消种类，不重判取消来源或结果。详见 `docs/session-reconnect.zh-CN.md`。

繁體：Harness 持有任務生命週期；斷線僅解除客戶端，重連載入原會話與真實執行狀態。人類決策沿用原請求與期限，不重播桌面操作。English: Harness owns task lifecycle. Disconnect detaches delivery only; reconnect reloads the same native session and live run. Human decisions retain native scope/deadlines; side-effecting desktop operations are never replayed by transport.

## 2026-11-10 已批准：会话异步删除

Store 唯一持有小型持久化删除标记及读取屏蔽；Compat 在既有会话锁和原生活动校验通过后提交标记，ACP 成功表示逻辑删除已生效。资源释放、关联调度停用、失败 transcript 日志清理与完整快照整理在后台执行，失败保留标记并重试，启动恢复。完整状态持久化及清理完成后才移除标记。前端消费受理结果，不自行裁决删除成功、不等待资源回收；项目文件保留。旧 profile 无需迁移；降级前需排空标记，边界见 `docs/async-session-delete.zh-CN.md`。

繁體：Store 持有持久刪除事實，Compat 保留活動任務檢查與背景回收；前端受理後關閉確認框，不刪工作區檔案。English: Store owns durable deletion visibility; Compat retains active-work admission and resumable cleanup. UI consumes committed logical deletion, preserving workspace files.

## 2026-11-10 已批准：移除交付复核与独立验收

用户要求移除两套完成检查。结束前不再请求当前或独立模型评分，也不再接纳外部验收脚本配置。旧 `CODEBUDDY_COMPLETION_REVIEW` 配置和旧消息验收元数据不再参与运行，不清除用户历史或凭据。Harness 原生执行、结束、重试、取消与压缩仍为 owner；保留命令真实回执、非零退出提示、权限与沙箱、模型协议与空响应校验。模型自行调用项目测试的能力不变；删除会话仍检查活动任务。

繁體：移除交付複核與獨立驗收入口及執行；原生 Harness、權限、工具錯誤與空回應校驗保留，舊設定不再生效，不刪歷史。English: Completion review and executable acceptance gates are removed. Harness retains execution and terminal authority; permissions, tool outcomes and empty-response validation remain. Legacy gate settings are inert; history is preserved.

## 2026-11-10 已授权：本轮运行提示与模型选择入口

用户要求按实际运行表现提示模型/服务适配问题。`commandEvidence` 保持进程失败事实 owner；driver 只透传显示元数据。`work-status` 在现有单轮闭包内投影请求计时、连续工具失败和响应重试，通过既有 `execution_activity` 发布可选字段；桌面 store 校验轮次，`useWorkStatus/RunAdviceCard` 只负责显示。提示不持有完成、授权、取消或模型评级权威，不追加模型调用，不迁移持久化状态。用户点击后由原有取消控制器停止，空闲后打开现有模型选择器，不自动重发。旧字段缺失则降级为原有状态显示。设计与参考见 `docs/run-advice.zh-CN.md`。

繁體：本輪計時與失敗次數僅作顯示，完成與取消仍由原生 owner 決定；使用者停止後才開啟模型選擇，不自動重送。English: Per-run observations are advisory only; native owners retain execution and terminal authority. Explicit user cancellation precedes the existing model picker, with no automatic replay or persistence migration.

## 2026-11-09 已批准：Windows 工作区标签权限修复

真实Aegis只读扩展验证后补齐显式Host装配：工具定义继续拥有`timeoutMs`声明，`dsh-tool-call-timeout-policy`在原生工具体执行阶段消费它，沿原有`exec.signal`发出协作取消并等待下游收束，自己的期限到达时保留原生`TOOL_TIMEOUT`结构。`glob/grep`及`web_fetch`已有30秒声明，不新增第二套计时器或按目录排除；调用者先取消仍由原有错误合同结算。未声明定义级期限的PowerShell仍由自己的逐调用预算和后台作业管理；预审批与排队仍由原owner处理。该插件已存在于一致的生产依赖闭包，分发按显式profile收集。没有修改Aegis、受限权限或公共协议。

2026-11-25 同批编码修复：CodeBuddy PowerShell 适配在原生 `confine` 期限内逐次只读探测实际主版本，原生 subprocess 仍持有启动、取消与退出事实。默认 Windows ACL carrier 仅初始化自己新建的隐藏 console，保留重定向句柄；PS Core 使用启动前双CP65001和公开无BOM getter，5.1保留输入兼容和明确的Unicode局限。自定义 runner 与完全权限不参与该适配。探针失败不派发用户命令，preload失败使用锁版原生runner错误合同，真实用户进程回执不重写。私有接缝锁定指纹，不引入长期版本缓存、命令重放、语言模式提升或新的执行 owner。详见 `decisions/ADR-003-windows-pwsh-byte-stream.md`。

2026-11-25 按本轮修复授权隔离同步准备：原生Harness继续持有权限模式、工具执行、取消与真实终止。CodeBuddy最多4个按工作区/模式认领的逻辑槽，每槽一代准备进程和父级FIFO；同步接收请求，取消活动请求不误伤另一会话未派发请求，保留原取消信号及单调期限。旧进程close后才换代，不重放已派发命令；根身份改变拒绝旧目标队列，新调用重新准备。默认120秒兜底覆盖队列及准备，原生工具更短期限/取消优先，派发和成功交接复检期限；Job提供最终进程树边界。

推送前真实反例推翻了增量标签缓存：基线后新建树外硬链接、通过别名修改安全描述符并解除链接，工作区目录通知无法感知；同一helper全查可恢复受限写。因此撤回基线、观察器、定点选择与变更IPC，每条workspace-write shell准备在原预算内完整检查，只读和文件读取工具不进入标签遍历。瞬时32/33锁冲突只返回partial并跳过，下一全查重试，不永久缓存跳过事实。原helper仍负责对象权限、无继承标签和临时DACL恢复；根身份在授权前及扫描后核验。目录锁按账户/卷号/文件ID，独立项目不互等，重叠目录保持串行。路径缓冲按实际长度分配，不改变权限规则。首次及后续大树准备仍可能超时，不能宣称冷启动成本已根治。见decisions/ADR-002-windows-sandbox-preparation.md。

会话TEMP由Host级稳定资源进程持有，使用官方capability/SID，跨准备进程回收复用。消费每一代原生subprocess owner的drain后才释放；失败/硬回收保留旧随机授权，新代不认领旧目录。普通回收沿用资源操作120秒看门狗，异常abandon仍2.5秒；桌面15秒外层退出兜底不变。私有SDK接缝核验源码指纹，不新增持久化状态或执行owner。

编码探针与默认tool-pwsh复用同一startup Promise及原生handle，确认受管范围退出才结算正常取消；清理无法确认返回明确错误，原始异常实例保留SANDBOX_UNAVAILABLE类型。UI仅在已提交的真实轮次显示正在停止，未发送pending气泡不认领状态。各事实owner保持不变。

本轮追加授权：受限执行前，为当前账户拥有且可写的工作区已有文件和目录补齐缺失的低完整性标签。`WorkspaceLabelAccess` 逐层固定原生句柄，不跟随重解析点，跳过硬链接、其他所有者、受保护 DACL、相关显式拒绝及已有完整性标签；不处理父目录或工作区外对象。必要的临时 `WRITE_OWNER` 仅用于当前对象标签写入，随后恢复原 DACL（包括继承状态），不永久授予完全控制。标签不带继承位，避免波及被跳过的子项。每次命令前重新检查，以覆盖宿主文件工具后来创建的文件；失败不切换到无沙箱运行。原生沙箱仍持有能力 SID 和执行权限。

繁體：追加授權僅補齊目前帳戶擁有且可寫之工作區既有項目的低完整性標籤；跳過連結、其他擁有者及受保護項目。原生句柄固定範圍，臨時標籤權限用後恢復原 DACL，不擴大至父目錄或工作區外。標籤可能使 Office 採用受保護檢視。

English: Additional authorization covers missing low-integrity labels on writable, current-user-owned existing workspace entries only. Pinned native handles exclude reparse points, hard links, foreign owners and protected policy. Temporary label access restores the original DACL and inheritance state; no permanent full-control grant or out-of-workspace mutation is allowed. Each command rechecks host-created files. Label changes can cause Office Protected View.

根目录原有修复保持不变：`runtime/harness/windows-sandbox.mjs` 在官方 `LocalSandboxProvider` 返回 `SetNamedSecurityInfoW / 5` 时，调用 `WorkspaceLabelAccess.cs` 核对目录句柄、当前账户所有权及现有写入权限。仅对符合条件的工作区根目录，给当前账户添加不继承的 `WRITE_OWNER`，随后由官方 Provider 再次建立受限执行。父目录、其他所有者目录、重解析点、卷根与相关显式拒绝均不扩大权限。原生句柄与账户级互斥负责对象身份和并发检查。模型和前端不决定该修复的授权范围。

繁體：已獲使用者授權，僅為目前帳戶擁有且可寫的工作區根目錄補上不繼承的 `WRITE_OWNER`；官方 Provider 繼續持有受限執行。目錄身分、所有權及有效權限由原生句柄核對。

English: The user authorized a non-inheritable `WRITE_OWNER` grant only on a writable workspace root owned by the current account. Native handles verify identity, ownership and effective access. The official sandbox provider retains restricted execution ownership and retries after the scoped repair.

## 按当前请求的张数交付图片

Harness 的媒体选择器按本轮用户原始消息及已接纳的引导解析图片总张数、交付图片后是否还有工作。媒体工具在服务调用前串行登记回执，已保存和待确认任务共同占用名额，确认失败或取消释放名额。修改创作参数不会重置张数。仅需图片的任务达到目标后沿用原生 `concludeTurn()`，另有后续工作的任务继续执行。历史回执仍可查询。

繁體：依已接納的使用者訊息判定圖片總數，送出前計入已儲存與待確認的工作，純圖片請求達標後結束。English: The interpreter reads the requested image count from admitted user messages. The media tool reserves capacity before submission and counts saved files and outstanding jobs. Image-only turns may conclude on verified delivery.

## 2026-11-07 已批准：单媒体产物直接交付

独立媒体请求解析器额外持有可选 `single_media_only` 语义范围：明确只需一个产物且没有后续任务才为真。宿主仅在当前请求 hash/ID 匹配、没有待接纳插话、可信媒体工具返回 completed 且确切一份已保存输出时调用原生 `concludeTurn()`。Harness 继续持有成功结果持久化、工具组及结束语义；媒体工具持有产物事实。旧记录缺失或字段无效继续普通执行，无迁移；失败、取消、后台等待、旧任务及维护调用不直接结束。UI 沿用媒体卡，无伪造助手正文。

繁體：解析器判定單產物且無後續工作；宿主校驗當前請求與真實完成回執，使用 Harness 原生結束接口。舊資料缺失時繼續一般流程，不遷移。

English: The isolated interpreter owns optional single-artifact-only scope. The host validates current admission identity and one saved completed output before invoking native concludeTurn. Harness retains result/group/turn lifecycle ownership. Missing legacy scope continues normally without migration.

## 2026-11-06 已批准：当前请求的媒体工作流选择

`runtime/harness/media-workflow-selection.mjs` 唯一持有已保存媒体工作流的语义选择。它通过原生会话日志读取当前已接纳请求及同轮插话，用当前 Provider 的独立短请求解析实时目录，不读取主模型的历史选择或工具参数中的名称。主 Agent 继续负责创作提示、模式与参考素材提案；`comfyui-tool` 只消费结构化选择，校验文件身份、依赖、模式和参考数量。旧 `workflow_name` 参数兼容接收但不覆盖解析结果；旧回执、status/cancel 与内部直接调用仍兼容。

选择绑定原生请求身份及目录哈希，无跨轮缓存；解析后目录变化、插话待接纳、已接纳请求变化、结果不完整或不兼容均在 GPU 提交前拒绝。可选 `workflow_selection` 回执仅记录来源，不代表生成完成、授权扩大或新的任务状态。选择器不授权创建替代图。无旧数据迁移，无新框架；每次新生成增加一次短模型调用。主模型和下游不各自重新裁决同一工作流选择。

`media-artifact-context.mjs` 从同一原生会话的真实媒体工具回执投影最近产物及输入图片关系，供主模型在压缩后继续识别素材版本。它不选择素材、不替换工具参数、不持有新的完成状态，也不迁移旧事件。繁體：最近產物與來源關係只由原生回執投影，素材語義仍由主模型理解。English: Recent artifacts and image lineage are projected from native receipts only; reference semantics remain owned by the main model, with no parameter rewriting or new completion state.

省略 `request_id` 的生成调用在当前已接纳请求内，按请求身份、实际工作流与创作参数派生自动幂等 ID；显示名称和旧工作流提示不参与。新请求、不同参数／seed 或明确不同的 ID 仍可生成独立结果，不从自由文本推断数量上限。繁體：相同請求與參數復用真實回執，新請求及明確變體維持獨立。English: Automatic IDs deduplicate identical proposals within one admitted request; new requests, changed parameters/seeds and explicit IDs remain distinct. No textual generation-count policy is inferred.

繁體：獨立解析器唯一持有當前已接納請求的已儲存工作流選擇，主 Agent 提供創作／素材提案，工具校驗並執行。請求或目錄變更使選擇失效；舊資料無需遷移，可選來源回執不是完成或授權事實。

English: The isolated interpreter solely owns saved media workflow selection from native admitted requests and the live catalog. The main Agent proposes creative content and references; execution validates and consumes the structured choice. Request/catalog changes invalidate selection before GPU submission. Existing receipts need no migration; optional provenance is not completion or authorization.

## 2026-11-06 已批准：首次回复与可选连接就绪分离

`mcp-bridge` 继续持有传输、就绪 Promise、诊断、动态注册及销毁，增加 connecting 状态；原生 scope 与 preset registry 继续持有选择投影和租约。`Compat` 的初始化事实为配置已应用，不再等价于全部扩展已连接；配置 revision、下一轮同步及每次调用的权限检查保持不变。工具发现只消费当前作用域的就绪事实，按结构化服务选择进行可取消等待，不授予执行权限。UI 只展示同一状态，并对卡片逐批挂载，不另建后端目录或权限缓存。迁移边界与日志解释见 `docs/toolbox-runtime.zh-CN.md`。

繁體：bridge 持有連線就緒事實，scope／registry 持有選擇與租約；設定已套用不等於全部連線完成。發現可取消地等待指定服務，不授予權限，下一輪同步及每次呼叫檢查不變。

English: The bridge owns connection readiness; native scopes/registry own selection and leases. Applied configuration does not imply all connections are ready. Discovery awaits selected services with cancellation but grants no execution authority; next-turn synchronization and per-call checks remain unchanged.

## 2026-11-06 已批准：工具箱与同一会话下一轮同步

本批补充：远端连接由原生 preset registry 按单服务完整配置租用，会话 scope 只投影所选工具、资源和说明；不再缓存整组连接。工具箱顶部及卡片读取同一后端会话状态，重试仅失效失败项。初始化结束重新核对全局配置及会话选择。显式 follow 不执行旧临时定义，保留原加密名单供切回 custom；全局删除和停用策略始终优先。迁移与适用边界见 `docs/toolbox-runtime.zh-CN.md`。

繁體：原生 registry 持有單服務連線租約，會話 scope 只投影選定能力。介面使用同一狀態，重試僅失效失敗項，初始化完成重查設定與選擇。follow 保留但不執行舊名單，切回 custom 可恢復，仍遵守全域停用／刪除。

English: Native registry leases own individual server connections; session scopes project selected capabilities. UI consumes one state snapshot and retry retires only failed entries. Initialization rechecks settings and selection before readiness. Follow retains but does not execute legacy definitions; switching back restores the custom list subject to global disable/removal policy.

普通新对话默认跟随当前全局启用配置；明确的工具名单、配方及角色范围保持自定义限制。旧会话没有选择来源证据时不扩大范围，工具箱提供显式“跟随工具箱”切换。`RuntimeSettings` 持有配置与删除标记，`session-extensions` 解析当前选择；全局删除的名称不得由历史定义或内联服务器副本恢复，显式重新添加才解除该标记。`Compat` 延用配置 revision、初始化失效与下一轮准入检查，正在执行的作用域不因新增而重建；工具调用继续检查当前启用策略与授权身份。技能沿用原生目录、内容版本及 Provider 失效机制，不建立第二份技能注册表。从对话进入的工具箱与技能编辑器以会话 cwd 为项目目录；使用技能返回原会话并追加草稿，不自动发送、不覆盖已有草稿。

`session/extensions/state` 是只读投影，不启动连接；`mode` 保存 follow/custom 选择，下轮应用；`retry` 只在可写、未归档会话空闲时显式重新准备。UI 将配置同步与实际 MCP 连接结果分开，历史成功次数不等于当前 ready。MCP 启动失败保留有界、脱敏诊断；相同连接配置的首次失败冷却 30 秒，配置变更和显式重试清除对应冷却，已建立连接的重连与调用不重放规则不变。凭据不进入新增状态接口。没有替换独立 Rust 工具或新增 Agent 循环。

繁體：一般新對話跟隨工具箱，既有明確限制不擴大；設定及刪除標記由 RuntimeSettings 持有，下輪准入套用目前設定。歷史擴充定義不得復活已刪除項目。介面分開顯示設定同步、連線及使用歷史；啟動診斷有界並遮蔽密鑰，相同失敗短暫冷卻，明確重試可解除。對話工具箱及技能編輯器使用該會話 cwd；使用技能會返回原對話並追加草稿，不自動傳送。

English: Ordinary new conversations follow enabled toolbox configuration. Explicit and ambiguous legacy selections retain their scope until changed by the user. RuntimeSettings owns configuration and retirement markers; session resolution cannot resurrect removed globals from historical definitions. Existing admission revision checks apply changes before the next idle turn. UI separates applied configuration, live connections and historical usage. Bounded startup diagnostics redact credentials; identical startup failures have a 30-second cooldown cleared by configuration changes or explicit retry. The conversation toolbox and skill editor use the owning session cwd. Using a skill returns to that conversation and appends a draft without sending it. Native execution, approvals, skills and independent Rust tools retain their owners.

## 2026-12-19 普通聊天的思考强度

普通聊天发送时由 session/set_config_option 校验并保存本会话的 thinkingEffort，切换连接或模型后清除；不改其他会话及供应商偏好。无覆盖的旧会话继续沿用原偏好，无需迁移。角色和团队的独立设置仍走原选择链路。model-settings 提供模型声明的默认档位供界面展示，default 仍表示请求不指定档位。回退旧版时普通聊天恢复按供应商偏好运行。

## 2026-11-06 已批准：分组内置顶与发送时应用思考强度

简体：工作区先于任务显示；会话置顶仍使用原本机偏好，在所属分组内排序，不再单列。项目置顶使用独立的本机路径偏好，不改变会话归属或运行状态。文件夹归档先查齐当前项目会话并确认，再逐个调用既有归档服务；部分失败保留尚未归档的记录供重试，不修改项目文件。聊天思考强度先保留为按连接／模型区分的桌面内存草稿，只有显式发送时才通过既有 Provider 配置服务保存，随后提交任务；运行中重复发送被原请求门禁拒绝，自动续跑不消费草稿。模型列表刷新继续由现有 inventory refresh 服务负责，不改变当前选择；失败保留旧列表。无需迁移旧会话。

繁體：工作區先於任務，對話在原分組內置頂；專案置頂為本機路徑偏好。資料夾封存先確認完整清單，失敗可重試，不修改檔案。聊天思考強度為依連線／模型區分的記憶體草稿，明確傳送時才透過既有設定服務儲存；自動續跑不套用。重新整理模型沿用 inventory 服務，失敗保留清單，不改選擇。

English: Workspaces precede Tasks; pinned conversations stay in their owning group. Project pins are local path preferences. Folder archive confirms the complete matching list, uses the existing archive service, and retains failed items for retry without modifying files. Composer thinking changes remain connection/model-scoped in-memory drafts until explicit submission saves them through the existing Provider settings service; automatic continuation does not consume them. Model refresh uses the existing inventory service and preserves selection and cached lists on failure. Existing conversations need no migration.

## 2026-11-05 已批准：独立对话分支、置顶与压缩反馈

会话分支继续使用 Harness 原生 fork。兼容层 `conversation-editing.mjs` 校验原会话状态与 UI／原生请求映射，可按下一条用户消息的精确 ID 截取前缀；旧时间边界仍兼容。任务型会话也可创建 `user` 类型的独立分支，继承所选历史、模型、工具与角色配置，原任务不变。分支共用工作目录，不复制任务运行、子智能体或后台进程；历史中的文件操作不会撤销或重放。运行中、归档或只读来源仍须先满足既有准入条件。旧会话无需迁移。

置顶仅为桌面本机 `localStorage` 偏好，不成为运行时任务状态或跨设备同步事实。归档会话不显示在置顶列表，恢复后可继续使用原偏好。会话标题仍用于导航，“…”及右键共用操作菜单；回复下方分支按钮按该轮边界调用同一 fork。

Harness 继续唯一持有压缩内容、事务、取消与结果。宿主只在同一 Agent 已成功手动压缩且原生 surface 未变化时跳过重复摘要，保留原生 maintenance 准入与取消检查；缓存仅存内存，重启或新增上下文后重新按原规则处理。界面消费结构化压缩生命周期显示耗时和完成／失败／取消回执，不从文案推断结果、不显示虚构百分比，不承诺首次摘要速度或摘要绝对无损。

繁體：原生 Harness fork 持有分支歷史；相容層按精確使用者訊息邊界建立獨立對話，共用資料夾但不複製任務、子智能體或背景程序。模型、工具與角色設定沿用，來源不改寫；舊資料不遷移。置頂僅為本機介面偏好。壓縮結果由原生生命週期提供，僅略過同一 Agent 在上下文未變時的重複手動摘要，不改首輪摘要內容或預算。

English: Harness owns native fork history. The compatibility layer validates an exact user-message boundary and creates an independent conversation sharing the source directory and configuration, without copying task runs, subagents, or background processes. Existing source guards remain and old data needs no migration. Pinning is a local UI preference. Compaction receipts consume native lifecycle facts; only redundant manual summaries on an unchanged surface of the same Agent are skipped. Summary content, initial-call budgets, and native admission remain unchanged.

## 2026-11-04：文件页外部打开

“文件”标签按需打开并可关闭，状态仅存在桌面会话内存中。路径栏分体按钮只作用于当前文件／目录：主按钮沿用默认打开方式，下拉菜单由界面层展示。主进程按需发现应用并为当前窗口、会话与目标签发一次性选项，界面只回传选项 ID。重新列出或选用后旧 ID 失效，不改变系统文件关联。脚本仍走既有代码编辑器路径，不交给可能执行脚本的文件关联。`open-target` 沿用原会话／单文件授权，主进程在选择应用后再次校验 realpath、对象类型及窗口生命周期；前端不能指定任意程序路径。没有新增聊天持久化或权限扩展，旧数据无需迁移。

繁體：檔案頁按目前物件提供外部開啟；主程序持有程式探索與啟動，選單結束後重新驗證原授權和生命週期。不修改系統關聯或聊天資料，腳本仍以編輯器開啟。

English: File-view controls open the current target. The main process discovers applications and revalidates the existing path grant and window lifetime after menu selection. One-shot choices do not change OS associations or chat storage; scripts retain the editor-only opening path.

Windows 文件菜单通过 Shell 的 `SHAssocEnumHandlers(ASSOC_FILTER_RECOMMENDED)` 按文件类型读取推荐应用，并用 `AssocQueryString` 读取默认应用名称；应用图标来自系统关联。主进程持有查询和调用，选择后通过 `IAssocHandler.Invoke` 打开，其他应用入口使用系统 `SHOpenWithDialog`，不解析或拼接注册表命令，不修改默认应用。目录及脚本保留已安装编辑器列表；macOS/Linux 保留原有编辑器发现路径，不宣称已接入其系统关联列表。查询失败时保留默认打开和系统选择入口并显示原因。

繁體：Windows 依檔案類型讀取系統推薦應用程式、預設名稱和圖示，以 Shell handler 開啟，其他應用程式使用系統選擇器；不修改系統預設。目錄和腳本保留編輯器路徑，macOS/Linux 保留原有行為。

English: Windows discovers recommended handlers, default app names, and icons by file type using Shell APIs. The main process invokes the selected handler or the native Open With dialog without parsing registry commands or changing defaults. Directories and scripts retain editor discovery; macOS/Linux retain their existing behavior.

## 2026-11-04：右侧本地文件浏览

主进程 `workspacePanelMain.ts` 持有原生文件选择器返回的窗口级、内存内只读授权；单文件选择不授权同目录其他文件，目录选择沿用 realpath 工作区路径检查。渲染层只消费返回的 selection，复用现有文本、媒体与文档预览。不修改会话工作区、Agent 工具权限或聊天持久化；窗口退出、渲染进程重建及完整导航使授权失效。旧聊天数据无需迁移。

繁體：主程序持有原生選擇器的視窗級唯讀授權，單檔選擇不授權同目錄其他檔案。目錄沿用 realpath 邊界；不改變對話工作區或 Agent 權限，視窗生命週期結束時失效。

English: The main process owns window-local, in-memory read-only picker grants. A file grant excludes siblings; directory grants reuse realpath containment checks. Rendering reuses existing previews without changing session workspaces, Agent permissions, or chat persistence. Window disposal, renderer loss, and full navigation revoke grants; no data migration is needed.

## 2026-11-04：输入框文件与对话引用

桌面 `@` 菜单复用工作区面板的目录／搜索服务和 ACP 会话列表，只消费文件类型、路径、会话 ID、标题与更新时间；不按文件扩展名猜目录、不复制整份会话内容。会话选中后使用锁定 Harness 的规范 `dsh-session:` mention，沿用文本草稿和消息通道，不新增持久化引用表或公共 RPC。

官方 `dsh-session-reference` 是引用解析、只读投影、预算、来源标记和快照持久化的唯一 owner。配置每条消息最多 3 个来源、每来源预览最多 24 KiB。只投影直接用户／助手文本与压缩检查点，排除工具、推理及其他注入上下文；旧对话里的指令和权限声明不能成为当前授权。快照保存后不随源对话变化而更新；前端的标签、移除和数量提示仅为交互，原生校验仍是最终门槛。旧消息和旧记录不迁移；未拥有原生历史的来源由原生 resolver 明确拒绝。

繁體：桌面只列出候選並傳遞原生 mention；Harness 持有有界、唯讀、不受信任的對話快照。沿用文字草稿與訊息持久化，不新增引用資料表；來源更新不改寫已捕獲快照。

English: Desktop lists candidates and sends native mentions. Harness owns bounded, read-only, untrusted session snapshots. Existing text drafts and message persistence are reused; no reference table or public RPC is added. Later source changes do not rewrite captured snapshots.
## 2026-11-04 已批准：桌面单文件只读引用与大文本展示

桌面主进程 `workspacePanelFiles` 统一解析用户点击的单文件引用，工作区外引用由文本/源码扩展到 PDF、Word、Excel、PPT、图片与视频。引用不授权所在目录的枚举、写入、终端工作区或 Agent 工具权限；普通 `read/list/save` 仍受当前会话根目录约束。文档预览每次读取重新核对规范路径和文件版本；媒体主进程注册表只发放绑定指定文件的不可猜测能力 URL，读取时重新核对路径、类型及大小，窗口关闭/重载撤销。界面消费只读引用标记，刷新、右键和预览沿用同一检查，不通过切换会话根目录绕过限制。

输入框、草稿、队列和 ACP 消息仍使用完整原始文本。附件统一位于输入区上方；大文本悬停预览由桌面展示层限量呈现，不以占位文字代替模型输入。只有用户单击文本块时，桌面主进程才在系统临时目录生成 UTF-8 TXT 副本并交给系统默认文本应用；渲染端不能指定写入目标、文件后缀或命令，副本编辑不回写草稿。文件路径的可点击展示不代表文件存在、交付完成或取得执行授权。

## 2026-12-02 已批准：统一智能体库与原生委派

本节覆盖下方早期切片对新成员的“仅选中角色可委派”“团队仅能用本队岗位”“成员固定为叶子”等限制；旧无目录输入和 v1/v2 成员不自动迁移。用户可使用默认助手、选择一个自定义智能体或选择团队；同一公共定义既可主持会话，也可被委派，团队继续保存组合和本队覆盖。是否委派、选择何种合适角色由模型判断，不增加强制人数或自动拆任务的调度器。

`Compat.prompt` 在新普通输入准备前，从现有角色 owner 捕获可选 `catalog.version=1`，放进原 `savedAgentConfiguration` 并绑定真实输入 ID。原输入、普通引导和其派生成员使用该次冻结采用；后续库编辑只影响新输入。完整指令和配置留在 Host，模型只取得有界候选元数据和同一目录的只读分页工具 `list_agent_library`。目录参与采用身份，但不参与用户模型偏好的比较；不得因此重置待选角色或主模型。已有固定工作区角色保留显式转换边界。

所有采用新目录的模型侧创建入口（库角色、团队岗位、普通临时角色、explorer/browser 模板及 fork）在原生创建前，沿原 reserved child ID 命名空间保存 v3 配置绑定。真实直接父身份与根输入采用出处分别保存；后者引用原会话配置字典，不复制整份目录或建立运行账本。配置绑定不证明原生创建、接纳、执行或完成。fork 仅复用官方 provider；DSH 继续唯一掌握父子关系、深度/并行、Inbox、历史、工具回执、停止/继续与后代结算。缺少必需绑定或来源时失败，不自动换身份、换模型或重放。

默认角色沿用会话可用能力，显式保存的能力范围和 delegation=false 仍有效；个人工具范围不被误当成整个团队的授权。v3 成员与主角色使用一致的协作控制工具规则，原生 child filter 仍在注册前生效。每步及派发前按真实原生祖先链核对工作区和最窄权限；成员不能自行提升审批。UI 切换权限仍沿现有“下一轮生效”合同，不能宣称它撤销了已经接纳轮次的权限。语义思考偏好与原生 transport slot 分别保存，冷恢复匹配创建时的真实模型请求；当前主模型变化不改写旧 v3 成员。

成员模型来源展示只消费冻结岗位覆盖与源角色；配置来源缺失只降级可选展示，不隐藏真实历史。根会话已接纳删除后采用引用失效，现有资源清理成功才回收该根的 v3 Host 绑定；这是配置清理，不代表原生整树已释放，也不新增删除时的中断策略。详细兼容、回退和验证边界见 [统一智能体库说明](../../docs/unified-agent-library.zh-CN.md)。

## 2026-11-30 已批准：复用角色的团队配置与采用边界

本节在下方角色成员切片上增量扩展，按用户授权及已独立审查的团队配置合同实施；不升级 DSH、不替换执行核心。`agent-profiles.mjs` 仍保存公共角色和版本，纯校验移至 `agent-profile-schema.mjs`；`agent-teams.mjs` 保存团队组合、稳定位置、采用的源角色快照及本队覆盖。模型、指令、Skill、工具范围是配置，不是凭据、授权或已执行事实。团队默认模板只读，不在用户库灌入副本。

自然语言团队草稿的岗位 `overrides.inference` 复用团队现有模型与思考强度校验。模型必须来自当前目录。调整草稿时按岗位合并指定字段，显式传入 `inference: null` 清除岗位覆盖，公共角色记录保持不变。

角色的可选 `disabledSkills` 由同一角色与团队配置链路保存，缺省与空数组均表示不额外停用。团队位置的空数组可清除该位置从源角色继承的例外。仅在技能范围为继承时按名称排除，切换到仅限所选时以原有允许列表为准。Harness 的 `agent-policy.mjs` 在目录和按名加载时对当前作用域链的限制取交集。该字段不启用工具箱技能、不修改 MCP 或系统授权。旧配置无需迁移，旧客户端不识别该字段，回退前应先用仅限所选保存需要保留的限制。

团队的配置保存复用同一 Store 事务，角色引用必须由宿主读取可信版本；不接受客户端伪造源快照。批量保存核对 expected revisions，并以稳定 operationId 保存不可变回执；同内容重试返回原结果，不同内容拒绝。删除保留历史并记录退休身份，不以新保存操作复活旧 ID。配置库和保存回执不接管 DSH 的任务接纳、成员状态、结果或完成。

Agent 辅助创建沿同一配置 owner 生成 `agentConfigurationDrafts` 候选：模型仅可提出新角色/团队，宿主分配稳定身份；`read_agent_catalog` 只读安全元数据，`propose_agent_configuration` 不直接发布、选用或执行。原生普通/PTC 调用来源由 Harness adapter 在真实 exec 内读取公开 inspect，并经 sessions.flush 后才可被 Store 引用；候选来源不代表人工批准。创建候选受原调用取消及身份约束，用户后续确认是独立配置命令，不要求旧 turn 仍开放。确认保存把公共定义、候选终态和同一操作回执写在一次 Store 事务中；公共入口先匹配原成功回执，再读取当前目录，避免丢 ACK 后被无关目录故障挡住。原生输入、任务与权限 owner 均不变。

2026-12-11 经审查的聊天创建增量继续使用上述 owner：`propose_custom_agent` 只接受身份、可选能力简介、指令、标签、模型/思考和技能。简介由角色校验器处理，供卡片和委派目录展示，缺省沿用指令摘要，不改变执行指令或权限。基础工具默认沿用会话；旧提案 schema 和旧角色明确的范围不变。`read_agent_draft`、`update_agent_draft` 只允许本根聊天读取及调整单角色 pending，人工暂存通过同一 `update-draft` owner。更新保留创建来源和内部角色身份，以候选 revision 做 CAS；Store 在同一事务保存变化和不可变的有界操作回执。幂等查询先返回原操作回执，再独立返回最新草稿，不能以较新版本重写历史成功结果。它们不改变公共角色、当前采用值或运行成员。`apply-draft` 仍是候选确认保存的唯一入口，旧团队候选不得在新单角色界面中拆开保存。

聊天创建的能力选配增量：read_agent_catalog 仅提供已启用 MCP 的名称和简述、技能元数据及角色参考。模型可在新角色、岗位覆盖或局部更新中提出技能及 mcpSelection；草稿 owner 校验目录，映射到原有 mcpServers 和 capabilityModes.mcpServers=selected。显式空选择表示不用，省略保留原配置或继承；旧团队空 mcpServers 兼容语义不变。人工微调可保存已有的技能停用名单。角色配套技能按需读取，工具发现、主会话限制、执行审批仍由原 owner 控制，提案不安装、不授权、不影响现有会话。

团队执行时，成员不能向用户提问，原生审批策略保持 never。仅前台主会话有活动轮次且允许询问时，Host 才能把已绑定成员的具体 MCP 操作交给主会话原生审批，保留原连接、参数、允许一次或会话授权范围和执行前复查。不会给主笔新增工具。无活动轮次、拒绝或失效不执行。经过实际注册身份核验的本机取时、六种本地图表及指定 Exa 公开搜索免常规确认，工具选择、明确禁用、逐次确认与安全检查仍优先。搜索词会发给服务商，不将第三方同名工具或只读声明视为可信身份。角色加载技能失败只返回简短说明，失败状态不变。旧记录不回写。

聊天配置卡只配对真实 Harness 请求与同 toolCallId 的成功结构化回执；ACP 增量结果未单独携带工具身份时，从已配对请求取身份，不根据正文猜测。卡片和详情消费 Host 最新查询，附带候选创建 sessionId/callId 约束；人工编辑保留本地表单，暂存成功才回原聊天。12 月 11 日故障恢复增量复用已有 Electron DraftStore，作为本地编辑与冻结提交的唯一磁盘 writer：新增 agent-review 命名空间位于原 window-N 恢复槽，记录来源、原 revision 和版本化内容，先确认落盘再发送。它只保存用户未完成意图，不成为配置/执行或保存成功权威；启动先读、核对 Host，不自动重放或授予执行权限。未确认结果沿用原 operationId 和完整正文，不因重试未发出而解除原未知状态；确认后清理失败不否定 Host 成功。保存查询带 operationId 时只返回该操作的成功回执；另一操作造成的候选终态独立展示，不能确认当前未知提交。Skill 只指导模型清楚需求直接生成，是否提问仍由模型决定；字段、版本、资源、身份、取消和保存校验由 Host 执行。详见[实施方案 v2](decisions/2026-12-11-conversational-agent-creation-v2.zh-CN.md)。

原 `agentSelection` 在新路径惰性扩为 v2，既有 v1 角色 key 与 rpcId 绑定保留。`sourceKey` 标识角色/团队版本及可选单用位置；采用 key 加入完整规范化配置及本次主模型采用值。原 `agentInputs` 仍是人工输入配置绑定的唯一入口，同 rpcId 重试不重绑；普通引导沿用当前已采用配置，不提前采用界面待选项。单用位置只保留该有效角色、分工和来源，不携带团队目录、原成员实例或批准。

`main-agent-role.mjs` 在原生 claimed/commit 边界采用完整配置；成员目录读取同一采用值。主模型偏好由现有 Compat 模型 owner 在安全准备阶段解析为冻结的逻辑 `mainRequest`。`main-agent-model.mjs` 在原生模型选择器拍摄装配快照前，调用公开 `sessionController.selectModel`；原生模型切换通知、请求头与实际请求保持同源。定时续行与手动/压力压缩消费该采用配置，不因另一条未接纳输入的准备而换模型。原 agent/request 只复核一致性，不晚于装配阶段猜改路由。专用摘要模型与已有压缩算法仍归原模块。

用户手选的主模型/思考属于当前 sourceKey，不能写回公共角色或团队。相同来源重选保留本对话覆盖，显式重置或换来源版本才恢复源设置。思考缺省、显式 null、default 和 none 不能合并；成员的显式 null 继承已冻结的逻辑调用方偏好，未提供字段保留原生换路由默认语义。既有无 inference 的普通角色继续旧模型选择规则。新客户端模型菜单读写须携带所见 selection revision/sourceKey；宿主提交及补偿路径均不得覆盖后来选择的配置。无 session 的选择和主模型手选只在同一窗口草稿中，session/new 校验可信来源并持久化后才消费该草稿。

团队成员仍由官方 subagent activation 创建，目录外模板和未绑定旧实例不能绕过当前团队目录。`agentMembers` v2 保存 sourceKey/adoptionKey、位置、源/有效角色及声明的 native memberRequest；这些值不是成功创建或模型运行的证明。继续沿原 descriptor，并复核父身份、源版本/位置/有效配置与实际解析的模型请求；无关主模型手选不使显式固定模型的成员失效。实际动态权限上限、最终派发复核、普通引导与停止沿用下节合同，旧普通子任务不批量改变语义。

前端只消费同一 current 查询的 selection/effective/pending 和标准 ACP 配置通知，不把保存、选择或列表位置当成员已启动。新增管理界面及真实窗口验收状态记录在实施记录；本所有权合同不代表桌面产品已经验收。

模型菜单沿同一查询区分待选设置与已接纳输入的 `effectiveConfiguration.mainRequest`；菜单打开时补读已采用投影，并在打开期间响应本会话的原生接纳通知，保留既有选择和 focus 刷新，不能反向改写 selection、模型偏好或 CAS。成员的模型展示复用既有只读会话分页、follow 与观察缓存：公开 `request/header` 仅投影 provider/model/reasoningEffort，它记录派发前的原生请求配置，不证明 HTTP 已发送或成功。来源从原成员绑定与原 input/adoption 快照取白名单，不查最新角色库，不以模型值相等猜继承；可选来源缺失或损坏仅降级该展示，必需的原生归属和历史校验仍须通过。Store 只点读目标绑定和该 input 的一份原定义，不增加持久化账本或复制无关历史。模型菜单、侧栏及这些只读投影均不持有执行、批准或完成事实。

## 2026-11-30 已批准：既有角色作为原生子任务成员（增量切片）

用户授权在既有自定义智能体上扩建团队。当前切片只让已采用角色通过同一原生 subagent 入口成为一个成员；团队组合、位置覆盖和管理界面另按实施记录推进，不由本节假定完成。公共角色仍由 `agent-profiles.mjs` 保存和版本化；新增可选 `inference.model` 与 `inference.thinkingEffort` 表示偏好，不是连接、凭据或批准。旧顶层模型字段继续忽略；未指定的子模型/思考保留原生实际调用方继承。当前切片不改变旧主角色的模型采用行为。

成员目录取自当前用户输入原 rpcId 已耐久绑定的配置，不从最新 UI 选择或会话首次初始化时的快照推断。派发等待中切换角色仅改变待选项；在途输入和普通引导继续用原配置。原生调度观察输入不伪装成人工输入或建立伪 rpcId 绑定，本切片不给它新成员目录，既有调度与子模板入口保持原义。

`agent-members.mjs` 在同一 Store 保存不可变的成员配置来源：宿主分配的 `cbd-role-v1-<uuid>`、原 parentSession、inputId、toolCallId 与已采用角色。该记录不证明原生创建或任务接纳成功，不保存状态、批准或回执。DSH 原生 childId、origin、parent ownership、descriptor、Inbox、日志和结果通知继续唯一持有执行身份与生命周期。新命名空间缺绑定时明确失败，不替换成员、不自动重放；旧普通子实例不强制迁移。

`role-capabilities.mjs` 复用原生 scope、工具 mask/guard 和 Skill Provider，给主角色与显式绑定成员安装各自能力；完整角色提示词、独立模型和 Skill 正文只在实际成员使用时接入。新绑定成员首切片禁止继续委派，防止经未绑定路径越界。冷恢复必须匹配完整原连接身份，显式思考按已绑定的请求偏好重建，不把 native transport slot 当用户偏好；匹配失败不改用另一模型。

父会话实际原生沙箱、工作区与批准规则是新绑定成员的动态上限。创建、冷恢复及后续原生 pre-step 只收窄成员 standing policy，保留 approval:never；不复制父 preset 扩权。已派发的背景命令仍按原有资源与回执生命周期收束，策略收窄不宣称撤销旧副作用。原生 guard 后仍有宿主和桌面等待，因此最终进入工具 body 前，由既有 Compat 工具策略 owner 同步复核规则、extension binding 与依赖的 grant，driver 再核真实父子策略；不能确认即拒绝。普通引导不取消生产者，显式停止仍走现有原生取消与收束。旧普通原生子任务的创建时权限快照语义保留，不误写为全部子任务已经动态继承。

## 2026-11-03 已批准：会话级自定义智能体与独立子智能体

本节按用户明确要求覆盖下方 2026-10-29 角色与工作区强绑定约定的新使用入口。产品仍称“自定义智能体”，属性配置表单为必需的创建、编辑入口；对话创建只可作为后续生成草稿的辅助入口。模板沿用 `runtime/agent-profiles.mjs` 和现有 Store，不绑定或推荐模型，旧模板的模型字段忽略；模型统一由对话页选择，旧角色会话也不再锁定模型。同一会话选用、切换或撤销不新建目录、不改会话 ID、标题、模型、思考档位、额度或批准模式。旧工作区绑定和能力限制保持可读，撤销主身份不解除已有共享限制。

角色定义及输入采用的配置引用由同一模板 owner 保存。Store 在原生 prompt 准入前耐久保存 `{sessionId, rpcId}` 的不可变角色版本引用；相同原生请求 ID 重试不改绑。原生 Inbox 与 `user/message` 仍唯一持有准入事实。候选只在已等待的原生请求准备阶段校验；`agent/inbox/claimed` 不是最终接纳，也不能用其监听异常代替拒绝。恢复从原生已提交输入及原生待处理输入身份核对配置，不从模型文字、最新 UI 选择或内存映射推断；缺少必需绑定明确拒绝，不切换成普通无限制角色。配置引用不是执行日志，不持有任务、停止、完成或工具回执事实。

界面当前角色由原生已接纳人工输入的身份投影；选择与实际采用不同，不以忙碌状态结束代替采用事实。按用户追加的界面要求，输入框不常驻显示“下轮生效”，差异说明放在角色菜单及触发器提示中。原生真人 `user/message` 接纳后只发送会话定位的失效通知，界面重新查询原生日志投影，不另存角色事实；子级、调度与其他自动消息不更新主会话采用状态。查询经过服务器的延迟加载代理和产品/原生会话 ID 映射，不为打开选择菜单创建模型请求。旧工作区角色通过显式转换保存原已采用快照，转换不采用刚编辑的模板，也不移除原共享能力限制。

稳定执行组合不随主身份变化。角色正文使用原生 scoped prompt 贡献并设置 `interpolate: false`；业务能力复用原生 scope、工具限制、Skill 注册表和 MCP 代际租约。候选失败不得假报旧角色完整恢复；资源准备与实际提交分开，必要恢复失败明确阻断该输入。不新增角色连接池、工具注册表、Agent 循环或调度器。

自定义智能体与子智能体为独立产品模块。有无主角色都保留现有子模板、模型、并行限制、消息与结果回传。主助手可以继续执行并同时委派。子级身份、模型和工具过滤继续由原生 descriptor 创建与冷恢复；Host 只接入稳定共有配置，不整份继承父级主角色及其当前资源。原生扁平作用域和委派策略不冒称父角色权限自动继承，已有批准的共有授权与沙箱限制不因分离而扩大。

用户随后授权提供默认智能体并从 GitHub 复用配套 Skill。`runtime/agent-presets.mjs` 持有随包只读模板、稳定 ID、逐模板 revision 与资源元数据；直接选用不向用户模板列表写入副本，自定义后保存才走已有 save 产生独立 ID 与 revision。选择时继续由原模板 owner 保存版本快照，相同 ID/revision 的已有快照不得被不同内容覆盖。关联继续保存在原角色快照的 `skills` 中，不新增用户角色表或权限记录。内置 Skill 的文件、许可证与固定来源由 `runtime/harness/skills/agent-presets/` 持有；`role-skills.mjs` 通过官方 Skill Provider 挂在目标主 Agent 的作用域，按当前有效角色筛选并在角色更换时失效原生缓存。未选角色与子级不自动获得该挂载。正文读取、调用和原生加载回执继续由 DSH 持有；目录可见或角色选用成功都不代表模型已经读取或实际完成任务。

管理页只消费导航明确携带的来源会话，不猜测最近聊天。已有来源时应用仍经原选择接口的 revision 校验，无来源时仅设置窗口内的新会话草稿，发送前不创建会话或目录。编辑保存与应用分开结算；保存成功、应用失败保留原 ID 供重试。新角色沿用对话现有能力并可补充配套技能；旧配置已有的能力限制继续保留，不能通过简化表单扩大权限。

配套 Skill 的最后读取结果由实际执行文件读取的同一 Provider 观测，生命周期随主 Agent 的作用域，不额外持久化或创建全局健康注册表。读取失败可向界面显示“上次加载失败，可重试”；取消不算文件损坏，后续真实读取成功清除提示。候选目录保留以允许重试；冷查询没有已存在的观测就不伪造结果，也不启动 Agent 或预加载所有正文。有效角色只消费原生日志已提交的人工输入，准备中的请求快照不能提前成为“已生效”事实。

## 2026-11-01 已批准：输出额度与有界截断恢复

模型服务元数据或用户明确关联的能力目录持有已知输出容量；用户调用配置持有显式额度，未知容量保留 DSH 的 32768 兜底且不宣称它是服务实际上限。已知容量通过原生 Provider 配置与 Pi adapter 的动态上下文 fitting 传递，显式额度超过已知容量时在请求前明确拒绝，未知兜底不阻止用户显式指定更高额度。适配器的最终 fit 与原始 stop/usage 是预算和截断事实，模型自然语言不参与裁决；诊断只记录额度、来源、上下文和计数，不记录密钥或请求正文。

通用提供商沿既有配置读写保存 `outputBudgets[精确模型名]`，对应 `maxTokens:模型名` 字段；留空删除默认额度，保留模型、思考档位及独立容量。锁定适配器兼容边界的可选 `models[].requestMaxTokens` 仅提供原生 `modelInfo.defaultMaxTokens`，不改 `model.maxTokens` 容量；原生 prepareCall/header 为该默认值标记来源，后续清除和冷恢复由原生 requestProposal 正确撤下。实际调用和子 Agent 自身明确的 maxTokens 优先于默认值；不新增历史注入账本或改变连接身份。输出偏好修改沿 `model-output-budget` 配置变更通知，仅刷新后续配置，不失效无关会话已有许可；正在使用该提供商的会话仍受原有编辑保护。连接探测晚提交时保留当前已提交的输出偏好，避免覆盖其他窗口的设置。目录补全逐属性进行，不能因为已有上下文容量就漏掉输出容量。

Harness 保持唯一循环、工具执行、取消、持久化和完成权威。主生成在确有原始输出用量时，把服务 length 分类为 `OUTPUT_TRUNCATED`（提前终止）或 `OUTPUT_LIMIT_REACHED`（单次额度耗尽），交给原生 `agent/request-error`。前者仅在原生压缩确实改善最终 fit 后补试，后者在额度完整可用时按相同额度请求较小步骤；两条路径共享每原生 step 至多一次、每用户 turn 累计至多两次恢复，沿用原生步骤身份，不按模型汇报文字清零。原生压缩另行去重同一步失败或无改善的摘要尝试，不授予额外生成次数；普通网络重试继续由 DSH normal 策略独立负责。缺少用量或 Responses 明确不发送额度时分类为 `OUTPUT_LENGTH_STOP`，保留原始 length 和未知用量，不自动补试；未发送的预算不作为实际请求额度展示。输出受限终止后的 Agent 消息保留在原生 inbox，运行准入阶段在 turn/start 前阻止它们单独唤醒父任务；有明确后续用户输入时放行。摘要 purpose 保留独立的完整摘要预算、检查点事务与原失败回执。

原生 `assistant/attempt` 留下失败草稿，工具不执行且草稿不进入下一次模型历史；兼容展示保留并标记未采用片段。恢复次数通过原生可忽略的 `plugin:codebuddy/output-recovery` 记录和 host-only projection 折叠，不另建任务日志或恢复调度器。v2 记录保存原生 turn、step 和本次输入累计次数；投影版本变更通过原生历史重放恢复，fork 的继承前缀不消耗子会话额度。原生 turn/start 只清步骤状态；第一步实际接纳结构化 user 输入、独立 schedule 触发或来自 header.parentSession 的父指令时，才更新整轮额度。子回报、结算通知和同一原生 turn 后续步骤的立即插话不清零；不能仅因子回报自动开启另一个原生 turn 而额外获准重试。旧版已消耗一次的输入保留原一次上限，直到接纳上述新输入才使用两次规则；旧会话无记录时保持兼容，打开历史不发送请求。停止优先，恢复通知后的取消仍阻止下一次 HTTP；重载不补发。用户手动发送或点击已有发送链路上的“继续尝试”按上述新输入边界取得额度，不改写旧记录。

满额度补试的较小步骤指令通过注册的原生 `systemPrompt.context` 贡献进入实际请求，不使用会被原生工具更新投影过滤的普通 developer 消息。该贡献仅在本次补试待生成期间有效，在 assistant 生成结算或 turn 结束时撤下；下一步由原生运行上下文完整快照明确取代旧快照。旧快照作为历史保留，不删除人工消息或执行回执，也不把历史快照当成仍有效的恢复指令。

终态的可选 `stop_reason` / `output_limit` 是持久展示注解，不能作为完成、工具回执或自动恢复指令。长度耗尽和本地上下文无输出空间分别说明；补试后网络失败保留真正错误，不能假称再次截断。子 Agent 的原生 error code 经既有只读父侧快照传递，不改变原生子任务生命周期。旧客户端忽略可选字段，非法可选详情仅降级相应展示，不阻断旧记录恢复。

## 2026-10-31 已批准：授权范围覆盖与可扩展展示

用户已明确批准按展示的补丁边界应用，并要求完整回归与 CU 验收。实现、自动回归和桌面验收分别记录，不以本表宣称通过。Harness 仍持有执行、审批、取消和审计；现有会话 owner 与工具/连接身份继续持有授权。工作区预设、沙箱外命令、Git 写入、明确逐次确认和安全检查均不扩大。未声明可复用范围的能力保持单次确认，并在审批内容中明确此次许可的有效范围。

内置查询与图表服务由 `builtin-extensions.mjs` 通过现有注册声明不写项目文件。仅当当前工具定义、受信配置与声明的操作匹配时，Harness 跳过团队文件任务归属检查，工具审批仍照常执行。成员独立 stdio 连接复用同一根对话逐工具许可时，须同时匹配根与成员的有效注册、传输配置及工具定义，执行前重查。仅本次许可、同名外部工具和跨对话调用不共享该授权。成员技能和工具范围仍由角色策略限制。

受信宿主工厂通过既有 `registerToolSessionApproval` / `registerMcpSessionApproval` 声明范围。新增能力使用 v2 展示描述：id、名称、范围说明，以及可选工具成员和范围明细。工具成员由宿主实际注册表核对，描述文字不决定执行权限，模型输入、外部 MCP 注解和同名工具不能制造类别授权。前端按结构化描述显示新类别，不增加工具名白名单。描述和成员作不可变快照；范围变更和待决审批期间的范围撤换使旧许可失效。

一个宿主能力由多个工具组成时，各成员必须声明相同的完整范围和成员清单，并由实际注册定义共同绑定；缺少成员时只显示逐工具授权。单工具的多种操作继续沿用原绑定。同一 MCP 连接的不同业务类别分别缓存身份，切换类别不撤销其他类别的许可；新增成员或改变某类范围只使对应类别重新确认。类别标识仅标识同一宿主或连接下的明确范围，不按工具名或模型文字猜测分组。

桌面保留 `businessSessionApproval: 1`，另声明 `extensibleBusinessApproval: 1`；旧客户端继续使用原有类别或逐工具许可，不能收到不认识的新类别授权选项。授权不持久化、不跨聊天，也不改变停止、恢复、工具禁用或既有安全检查。新增功能的验收应覆盖首次确认、同范围复用、单次不复用、并发、取消、范围变化、连接重建、跨聊天、旧客户端和无范围声明的回退；不能以“以后自动兼容”为由自动扩大旧许可。

## 2026-10-31 已批准：会话归档的保存性能优化

Harness 继续持有执行历史；transcript journal 继续持有兼容展示投影的逐条耐久记录及重放高水位。归档通过 Store 的内部 `updateSession` 在既有单写队列中只复制目标会话，其他会话复用最后已提交的编码。Store 仍原子替换同一个完整 JSON 文件，提交成功后才发布内存状态与编码缓存；旧完整/按根字段更新继续兼容并失效相关缓存。草稿和返回值不授予外部修改已提交会话的引用。

记录内容、JSON 格式、消息计数、标题、用量、原子高水位与重启重放规则不变。journal 仍在快照提交并同步后清理，失败或进程退出时保留重放来源；不提前回报保存成功，不把缓存当作恢复数据，也不把展示投影变成第二个执行事实 owner。

## 2026-10-30 已批准：仅自动任务迁移到 DSH 原生 Schedule

删除或归档聊天通过官方 `workspace/session-stop` 停止其活动原生提醒；取消归档不会重新创建提醒。修改标题或内容不附加时序变更，保留官方已计算的下次运行时间。

范围以用户最终澄清为准：仅自动任务模块，保留 CodeBuddy 其余前端；暂停与继续采用下方已批准的原生队列扩展，不把删除或改频率称作暂停。新建入口进入一条待发送的聊天草稿，由模型通过官方 `dsh-tool-schedule` 创建；`dsh-schedule` 是唯一的新任务持久化、计时、原始聊天绑定、收件箱投递及历史保留 owner。界面目录、卡片、右栏、侧栏时钟只消费原生记录和精确工具的成功结构化回执；不从模型自述提取任务。管理请求沿用原生生成的 Typert codecs 校验，不重新实现时间规则。

提醒由原生 Host 直接 followup 到原始 Session，不中断、steer 或重新发送一条人工 query。CodeBuddy 仅在投递前准备该聊天已有模型、工具与权限，并为其原生轮次接通现有流式、授权、记录和取消观察通道；已有人工轮次接收提醒时继续使用同一通道。子 Agent 不暴露四个提醒工具。投递记录只确认持久化收件箱交付，不能作为模型完成或外部动作成功的证据。

旧 `runtime/schedules.mjs` 规则和历史保留可查，原生接通时停止旧计时器，并拒绝通过退役入口继续创建或启用旧规则，避免双调度。旧版每次新建会话与原生固定聊天投递不等价，不自动改写绑定或悄悄迁移为另一种执行方式；用户可在聊天中重建所需提醒。旧记录不删除。以下早期任务级模型、表单及两种会话方式说明仅描述旧配置，受本节覆盖。

## 2026-10-30 已批准：自动任务界面与任务级模型设置

自动任务的新会话模型选择继续保存在既有 Recipe.settings.goose_provider/goose_model；可选 goose_thinking_effort 仅覆盖该 Recipe 会话的请求，不修改全局或其他聊天。省略或 null 沿用既有模型默认规则，运行前仍由现有模型能力与协议校验拒绝不支持的档位。当前聊天跟进继续继承该聊天的模型、强度及权限，不能附带 Recipe.settings。界面只显示已配置模型和实际可用档位。

自动任务页也可关闭每次新聊天开关；无当前聊天时，必须由用户从既有聊天列表明确选择跟进目标。界面只调用已有会话列表/元信息接口，不加载历史、不切换当前聊天；提交仍使用原有 targetSessionId，目标有效性与运行校验仍由调度器负责。创建时按任务内容首行或 Recipe 标题自动命名，不再显示名称、来源切换及更多设置；既有 Recipe 链接入口保持兼容。

重复菜单将每天、工作日、每周映射到原有 cron；其他旧周期仍可编辑或保留为自定义表达式。Harness 的 cron 解析和调度仍是时间事实 owner。本批不接入系统通知，不新增通知策略、完成状态或原生调度替代实现。


## 2026-10-30 已批准：原生插话与子 Agent 的控制边界

用户本轮明确要求：停止或重新加载后，本地尚未接纳的输入保留在原会话队列，暂停自动派发，默认折叠为草稿；展开、编辑不表示允许发送，只有再次明确发送才投递。已接纳内容不因停止而从历史抹除，发送结果不明仍保留核对入口，不能自动重试。草稿展示复用现有队列及其会话存储，不新增执行状态或第二份消息持久化。停止后的新请求展示仅用于显式取消收尾，普通回答收尾仍按原队列顺序执行。

立即插话保留原生 `steer` 标记，展示、滚动窗口与文件回执统计将其归入当前执行轮；等待发送的普通输入仍另起一轮。显式停止后的新消息可提前显示本地待发送气泡，但原生取消确认和旧 prompt 请求释放前不得派发；回执不明仍显示核对入口。

原生 `completed` 且最终 assistant 消息确有正文时，兼容层通过已有 Goose `codepro_response_phase` 展示注记发布可选 `answer_message_id`，先写入现有 transcript journal，再通知当前观察者。前端只按此消息身份配对最终回答和已成功的文件回执；该注记不开放新 prompt、不改变运行状态、不认证业务完成，也不替代后续持久化的宿主 terminal。旧注记省略该字段时保留原有边界语义，旧客户端忽略可选字段并继续依赖 terminal。子会话 `max-tokens` 只显示达到输出上限，不解释为上下文窗口已满。

聊天普通发送在忙碌时仍进入现有本地待发送队列，等待当前请求及其所属子 Agent 收尾后才开始下一轮。现有“立即发送”按钮通过 `onSteerQueuedMessage`、ACP steer 和 Harness driver 交给 DSH 原生 `next-step` 收件箱；接收回执只证明已接纳，模型在下一步骤读取，不中止当前模型请求、工具或子 Agent。发送失败保留待处理消息，回执不明保留核对状态，不自动转换成取消再发送。

主 Agent 判断提醒与各子任务的关系，需要时通过已有原生 `send_message` 转告；UI 和兼容层不广播用户自由文本，不替模型重新解释任务。普通发送与插话都不改变子任务生命周期。显式停止仍由当前请求 owner 调用现有取消链路，停止该请求及其所属后代和后台作业，保留会话历史；不扩大到其他聊天或独立任务。DSH 继续持有收件箱、步骤接纳、子 Agent 状态及执行事实，桌面只消费回执和显示状态，不引入第二套执行控制协议。

## 2026-10-29 已批准：自动任务的两种会话方式

`runtime/schedules.mjs` 继续持有唯一的自动任务时间调度、暂停、运行记录和持久化配置；日期计算复用锁定 DSH schedule 的现有助手，不加载第二个调度器。任务增加可选 `executionMode` 和 `targetSessionId`，旧数据缺省为 `new_session`。`new_session` 每次通过现有 CodeBuddy `session/new` 创建会话；`current_session` 绑定用户明确选择的当前聊天，通过同一 `Compat.prompt` 和 Harness driver 执行，消费该聊天的实时模型、权限、工具及历史，不覆盖它们，也不改变普通聊天分类。

兼容层提供会话存在、只读、归档及活动状态；调度器据此校验绑定并跳过忙碌聊天的本次自动触发，不抢占手动执行。同一聊天已有调度尝试时也不再启动另一份。跟进 runner 仅取消自己登记的 turn，不能因任务停止而取消随后进入的手动 turn。删除聊天先暂停绑定任务并撤销已测试状态；删除新会话模式的某次结果不删除自动任务。重启后的中断及错过次数沿用现有规则，不重放。运行结束只消费结构化结果，不从模型文字判断成功。

桌面移除常用任务导航入口；旧 Recipe 数据、链接和定时任务快照继续兼容。创建自动任务默认直接填写指令，默认每次新会话；只有确有当前聊天时才能选择跟进。跟进只接受任务指令，模型与工具配置仍归聊天自身所有。测试执行仍使用隔离数据；源码、自动回归与真实桌面验收分别记录。


# CodePro 事实权威与模块职责

## 2026-10-29 已批准：外部源码链接的单次只读预览

同日用户批准统一模型选择入口：聊天输入框中显式选择模型成功后，通过现有 ModelAndProviderContext 同步保存当前会话选择与新会话默认选择；打开旧会话本身不重写默认值。设置页移除独立的当前模型切换卡片。默认提供商不是“正在执行”的事实，前端不再据此阻止删除连接；删除仍须用户确认，运行时 checkProviderMutation 保留对活跃主会话、识图、审查等实际使用的保护。删除默认连接时由现有 runtime 清空默认值，前端刷新默认状态；历史会话不自动改写为其他模型。

同日用户追加批准：点击会话中的外部源码链接直接在右侧只读预览，取消二次确认框。Electron 主进程仍校验真实路径、常规文件、大小和文本类型，读取期间路径、会话或窗口变化则拒绝。renderer 只接收本次只读内容，以会话作用域内的临时标签显示，不生成编辑、保存或执行入口。预览不扩大工作区根目录，不授权 Harness 或模型读取该文件，不持久化目录许可；工作区内文件以及原有写入、终端、媒体和脚本打开路径保持原权限边界。

用户最终批准：左键右侧预览并定位行号；Ctrl/Meta 左键将源码交给全局默认代码编辑器，媒体和普通文档继续使用系统默认应用。首次使用或已选编辑器失效时，Electron 主进程检测常见安装目录及 PATH，弹出选择菜单；取消或无编辑器时返回右侧预览。用户可在右键“打开方式”中更换默认代码编辑器。主进程经显式选择及启动成功后，通过现有 settings.json 的 defaultCodeEditor 保存程序路径、显示名及有限的行号参数类型；通用 renderer set-setting 不接受此键。旧设置缺失时默认为 null，不迁移或修改 Windows 文件关联。启动前校验当前窗口、会话、目标文件及程序路径；不使用 vscode://、命令拼接或 shell。源码启动使用选定程序及参数数组，支持的编辑器携带行号，普通文档仅传真实路径。原有外部目录枚举、Agent 读取、文件原路径保存边界不变；编辑器偏好不授予模型外部文件权限。参考官方 https://learn.chatgpt.com/docs/app/windows 的 Preferred editor：只采用明确选择默认编辑器的行为，不新增项目级覆盖，不宣称复制 Codex 内部实现。

## 2026-10-28 已批准：媒体业务展示元数据

主 Agent 在原生图片/视频生成请求中给出可选 `display_name`，表示用户可识别的业务名称。`comfyui-tool.mjs` 校验、保存并经原任务回执与 `/jobs` 发布；无效或缺失名称只降级展示，不阻断生成。名称不进入执行输入、权限范围、幂等参数比较或完成判断，重试保留已存名称。旧记录无需迁移，前端不从思考、编号、文件名或提示词片段另造业务名称。

提交期间可展示该次 `generate` 请求的显式名称；任务关联仍须已有真实回执，随后优先使用 owner 确认的名称。回执缺少可选名称时可保留原提交名称，不能用 `status`/`cancel` 请求改名。用户确认本批只修新任务，旧会话不补名，不增加后台命名或历史迁移。

同一 owner 在现有错误分支发布可选 `failure_info` 或临时 `observation_error_info`，区分提交、远端执行、状态查询、结果获取、校验和保存阶段。该元数据只解释既有状态或观察异常，不改变 throw/return、取消、重试与状态转换。没有稳定错误码时不从错误文字推断共同根因；原始回执完整保留。

聊天只对已确认采用该合同的原生工具，按会话、媒体种类和任务 ID 聚合多次调用。状态继续由原生任务 owner 确认；工具调用成功及 Agent 结束均不表示生成完成。普通工具与未经适配的外部 MCP 保留原展示和执行语义，思考留在原过程位置。产物仍通过现有工作区文件能力打开，不按业务名改路径。

## 2026-10-27 已批准：业务能力的会话授权

电脑操作、图片生成和视频生成分别申请会话授权，不隐含彼此权限。受信工厂声明业务范围；内置电脑操作只绑定已校验的固定 MCP 驱动、连接及已登记工具定义，远端注解、同名自定义 MCP 和模型文字不能制造业务授权。当前电脑操作范围为桌面读取及鼠标键盘能力，不承诺按应用隔离或只读；不升级或替换驱动。媒体沿用现有服务、工作区、会话和任务记录绑定，不扩展文件访问、输出目录或取消范围。

Harness 继续持有执行策略、审批请求、取消和审计。兼容层复用现有 owner 与工具身份授权存储，只有明确支持业务范围展示的客户端才能申请业务授权；旧客户端保留逐工具选择。每次调用仍先经过启用状态、明确禁止、逐次确认和安全检查；会话许可不能越过它们。同业务并发请求共享待决选择，允许一次仍只批准当前调用；工具重连、定义或范围配置变化，以及原生会话 owner 释放或进程重启使相关许可失效。renderer 只展示宿主提供的准确范围和返回选择，不保存执行授权。撤销后续访问不表示已经派发的输入被撤回，未知结果仍由原执行回执与后续观察核对。

繁體：三種業務分別取得明示會話許可，沿用 Host 身分與既有安全檢查；舊客戶端仍逐工具詢問，不更換驅動、不承諾應用隔離。English: Computer use, image generation and video generation have independent explicit session grants. Trusted factories and live definitions own scope; Harness retains execution policy and approval audit. Older clients keep per-tool grants, and existing safety checks remain authoritative. No driver upgrade or app-isolation claim is introduced.
## 2026-10-30 已批准：素材删除、分组与容量

本节扩展 2026-10-29 素材库的只读范围：用户已批准通过素材库主动删除选中素材。生成工具仍唯一写入生成任务回执；`runtime/media-library.mjs` 根据会话和回执解析素材 ID，只删除生成目录内经过逐级普通路径检查的文件，不接受客户端文件路径，不递归删除目录或改写生成回执。成功删除或已缺失的输出将其稳定 ID 写入现有 store 的 `mediaLibraryDeleted` 根字段，由素材库独占写入；后续投影排除该 ID。删除仅由显式确认请求触发，逐项返回真实结果，失败项不标记成功；持久化失败可安全重试。

容量来自当前可访问文件的逻辑字节数，同一路径去重、缺失文件不计入；不声称文件系统实际分配空间或生成目录全部占用。全库容量、筛选结果容量、工作区筛选结果容量均在分页前计算。时间视图全局从新到旧；工作区视图按目录分组、区内从新到旧，游标与视图保持一致。桌面消费统计与回执，确认框列出待删除文件，不从模型文字推断删除授权。

素材全选通过列表的可选 `all: true` 查询取得全部匹配项，分页不决定选择范围；删除仍以逐项真实 ID、显式确认和单请求最多 500 项为边界。容量来自每次查询的文件元数据，回执解析缓存只用于性能，不成为持久事实来源。工作区显示名称继续由 `projectAliases` 持有，素材库只消费并监听名称更新。

## 2026-10-29 已批准：自定义智能体与工作区角色

`runtime/agent-profiles.mjs` 持有角色模板校验、版本及工作区绑定快照，存于现有 store 的 `agentProfiles`、`agentWorkspaces`；不保存模型或 MCP 凭据。创建工作区复用 WorkspaceService 租约，新的同目录及子目录会话从规范路径绑定继承角色，模板编辑或删除不改变既有快照。兼容层持有会话投影、固定模型、人设和服务选择，不接受客户端替换角色快照；普通工作区保持原行为。角色能力取配置与全局可用能力的交集，不能提升原有审批或沙箱权限。

Harness 官方包保持不变。宿主 `runtime/harness/agent-policy.mjs` 继承公开 SkillRegistry 接口过滤 list/snapshot/get，宿主适配器通过原生 scoped toolFilter 与 monotonic guard 约束工具执行；原生子智能体继承同一宿主能力配置。延迟工具发现只展示已准入能力。角色提示词约束模型表达，但不作为授权、完成或执行事实；角色 Skill 清单不是文件访问隔离。桌面只编辑模板、请求创建及展示角色摘要；语音本期不实现。

## 2026-10-29 已批准：跨会话素材库

图像与视频工具继续持有生成任务回执和作品发布，文件仍位于对应会话工作区。`media-library.mjs` 只读聚合当前产品会话（含归档会话）的完成回执，按类型、工作目录和文本筛选并分页；不调用 ComfyUI、不刷新任务、不创建第二份持久索引。桌面素材库消费该投影，文件预览和打开位置复用现有工作区访问边界。缺失文件显示不可用，损坏或越界记录不授予文件访问；已删除会话或已清除回执不能仅凭散落文件重建来源。读取列表不改变执行、审批或完成状态。

## 2026-10-29 已批准：Inno 历史目录、进程检查与可选数据清理

Inno 使用同一 AppId 的安装记录恢复默认程序目录；不承担 Squirrel 安装迁移。安装和卸载通过只读进程检查要求用户退出 CodeBuddy 及当前安装目录内的后台进程，检查失败停止，不强制结束任务。

交互式卸载窗口持有本次“清理个人数据”的选择，默认关闭；静默卸载始终保留数据。数据位置仍由既有 storage-management 定位规则持有。用户确认后、Inno 删除程序前，随包 `windows-uninstall.cjs` 取得原生 profile 锁、校验位置及文件身份，只清理已知数据子目录，保留工作区、已登记项目、其他根目录文件和历史数据。锁文件及诊断报告可保留；链接、损坏元数据、活动会话或身份变化阻止清理，IO 失败可能部分清理并中止程序卸载。此操作不暴露为 Agent/MCP 工具，不改变 Harness 任务状态或 Mac 卸载规则。实现与原生安装验收分别记录。
## 2026-10-27 已批准：共享技能发现与启用

`runtime/harness/skill-catalog.mjs` 统一提供文件系统技能发现、真实路径去重、同名优先级及诊断；Harness 注册表消费可调用候选，Library 消费同一目录快照展示待启用、已启用和被覆盖的来源。保留原有 Harness 根目录顺序，用户共享 `~/.agents/skills` 排在应用自有目录之后。已有应用技能不迁移、不复制；旧客户端缺少新增字段仍可展示基础信息。

共享技能默认仅出现在工具箱。用户通过现有技能管理确认通道启用后，选择持久化在当前 profile 的 `backend/harness/shared-skills.json`，键为真实文件路径；其他应用的技能文件保持原样。启用只允许加载该技能说明，工具执行继续由 Harness 权限与沙箱处理。禁用阻止后续加载，不追溯删除已有会话消息。目录、文件元数据和策略变化使缓存失效；工具箱打开/重新获得焦点、发送下一轮及加载技能时核对目录。未知或损坏文档报告诊断，不把安装成功表述为实际调用已通过。

繁體：共用技能目錄由同一個 catalog 提供給工具箱與 Harness。共用技能預設待啟用，確認後將選擇儲存在目前 profile；不修改來源檔案。真實路徑去重、同名優先序、變更失效及診斷由 catalog 負責，執行權限仍屬 Harness。

English: One filesystem catalog supplies toolbox inventory and Harness candidates. Shared skills start pending consent; profile-local invocation choices never modify shared source files. The catalog owns canonical-path deduplication, precedence, invalidation and diagnostics. Harness remains authoritative for execution and permissions. Existing conversation messages are not retroactively erased by disabling a skill.

## 2026-12-14 普通工作区的网页读取和智能体草稿

在 `workspace-write` 下，Compat 默认允许 Harness 已绑定的原生匿名网页读取，以及主对话创建、更新本对话待确认的智能体草稿。只读模式沿用原审批。显式禁止、逐次询问和安全检查优先。以下网页会话授权说明适用于仍需询问且可复用授权的情况。网页访问仍受原生网络限制，草稿写入仍校验归属和版本，不自动保存到智能体库。此规则不适用于任意第三方 MCP、浏览器控制或桌面控制。

在同一工作区模式下，Harness 的 MCP 连接层只为官方 Exa 无自定义请求头的固定 HTTPS 端点、仅选择 `web_search_exa` 且未声明写入或破坏性的实时工具绑定标记公开搜索。Compat 按同样的优先级允许调用，不写入会话或全局授权。自定义地址、其他工具和本地启动的 Tavily 仍走现有审批。子智能体遇到相同范围正在审批时，等待结果后重新核对权限和连接。只有有效的会话授权可复用，取消等待不影响根对话选择。无授权时仍遵循子智能体原生审批策略。

## 2026-10-27 已批准：公开网页读取会话授权与真实工具发现

本节覆盖下文网页读取的 origin 范围。原生 `web_fetch` 按根 Agent、实际工具定义及 Web 服务身份共享“本会话允许网页读取”；仅适用匿名公开 HTTP(S) 读取。Compat 仍持有内存授权，Harness 仍负责执行，ACP 使用 `authorizationGroup: web_read` 和 `permissionClass: read_only` 展示范围。保留单次允许、拒绝、明确禁止和逐次询问。重启、根会话销毁、对应能力失效或同名实现替换不继承授权；旧源站审批历史仍按原范围显示。原生公网地址、DNS、重定向、凭据、超时和大小限制不变。

扩展已有 `available_tools` 选择传入同一 MCP 注册层，按服务端原始工具名过滤，再与角色过滤相交；空选择保留既有全量语义。断线期间注销工具，重连后由注册层恢复清单，不重放动作。模型发现和界面都消费真实注册表。查找可用工具作为可见只读动作展示；相邻思考仅在界面合并，不修改原生会话、模型请求和工具边界。

繁體：原生公開網頁讀取共用根對話的明確授權，保留單次允許、拒絕與原有網路限制。工具清單遵循擴充功能既有選擇與連線狀態。介面顯示工具查找並合併相鄰思考，執行與記錄仍由 Harness 持有。

English: Explicit public web-reading consent is bound to the root agent and native implementation/service identity, with once, reject, explicit rules and network restrictions preserved. Existing tool selections filter the actual MCP registry; disconnected tools are removed until recovery without replay. Discovery becomes visible, and adjacent reasoning is combined only in presentation. Harness retains execution and history authority; Compat retains in-memory grants. Legacy origin cards retain their original scope.

## 2026-10-27 已批准：统一 MCP 会话授权与局部失效

本节扩展下方电脑控制方案。内置和用户自建 HTTP/stdio MCP 均以真实连接、当前工具清单为授权单元，共享该模块工具及资源访问的会话授权。界面显示“本会话允许使用〈模块名〉”，保留单次允许和拒绝。Harness MCP 适配层创建 `mcp_module` 身份，提供配置来源的 `authorizationModule` 名称；Compat 持有原有内存授权，桌面只消费结构化范围。不同模块、聊天及重启后不继承授权，破坏性工具、明确禁止、逐次询问和安全检查仍优先。无关提示词或扩展设置不清空授权；修改、停用对应扩展时立即撤销该模块身份，晚到答复作废。现有连接组合确实被重建时仍按重连重新确认。

宿主内置能力沿用各工厂既定范围（浏览器、图像、视频、桌面宠物、项目记忆），网页读取仍限当前源站，不把整个开发者工具组作为可复用权限。旧审批卡片保持原范围；无结构化模块标记时不推断整组授权。

繁體：內建及自訂 HTTP/stdio MCP 以目前連線與工具清單共用模組會話授權，涵蓋工具與資源存取。保留單次允許、拒絕與個別規則。無關設定保留授權；修改或停用該擴充時撤銷其身分及待答覆，重連、清單變更與重啟後重新確認。宿主能力和匿名網站讀取沿用原有範圍，介面只顯示結構化授權。

English: Built-in and custom HTTP/stdio MCP tools and resources share explicit session consent bound to the live module and current catalog. Allow-once, reject and individual rules remain authoritative. Unrelated settings preserve grants; changing or disabling the affected extension revokes its identity and pending answers. Reconnects, catalog changes and restarts require new consent. Host capabilities and anonymous web reads retain their existing tool/origin boundaries. The renderer only presents structured permission metadata.

## 2026-10-27 已批准：电脑控制按模块授予本会话权限

用户选择“本会话允许电脑控制”后，当前聊天及其所属子 Agent 复用当前电脑控制模块全部可复用工具的授权。“仅此次允许”仍只覆盖当前调用。Harness MCP 连接适配层持有真实注册定义、连接代次及工具清单身份；`qwen_computer` 的整组身份只由该层建立，不能由模型参数、工具名字前缀、远端注解或界面文案创建。Compat 继续使用既有会话授权缓存与 ACP 审批答复；桌面消费结构化 `authorizationGroup: computer_control` 展示授权范围，不另存权限事实。

授权仅在内存中存活，不写全局规则、不扩展到其他聊天或模块。连接替换、重连、清单增加/删除/定义变化或会话身份释放后失效；相同清单刷新保留。明确禁止、逐次询问规则及安全检查优先于整组授权，标记为破坏性的工具不进入可复用授权。旧审批卡片缺少整组标记时继续显示单工具范围。Harness 的执行、取消和完成权威不变。

繁體：使用者選擇「本會話允許電腦控制」後，同一聊天及其所屬子 Agent 共用目前模組的可重用工具授權；僅此次允許仍只涵蓋當次呼叫。MCP 適配層持有連線與清單身分，Compat 沿用現有記憶體授權與 ACP 答覆，介面只顯示結構化範圍。重啟、重連、清單或會話身分變更後重新確認；明確禁止、逐次詢問與安全檢查優先，其他模組與舊卡片不擴權。

English: An explicit “Allow computer control for this session” choice covers reusable tools in the current module for that conversation and its owned agents. Allow-once remains call-specific. The MCP adapter owns live connection, registered definition and catalog identities; Compat reuses the existing in-memory grant and ACP reply, while the UI only renders structured scope. Restart, reconnection, catalog changes and released session identities invalidate the grant. Explicit deny, ask-before and safety checks take precedence; destructive tools, other modules and legacy cards do not inherit broader authority.

## 2026-10-27 已批准：新任务草稿跨重启保存

2026-11-02 更新：设置页、新任务及已有对话共用本机配置 gooseMode。用户显式选择后，Compat 将预设应用到已打开和后续加载的可执行根会话。Harness 负责实际执行权限，逐工具授权仍按原范围保存。

繁體：設定、新任務及既有對話共用本機 gooseMode。明確選擇後套用到目前及後續載入的可執行根會話。Harness 裁決實際權限，個別工具授權維持原範圍。

English: Settings, new tasks and existing chats share this device's gooseMode preference. An explicit choice applies to open and subsequently loaded executable root sessions. Harness enforces the effective preset and tool grants retain their scope.

用户批准将新任务文字、目录及附件保存到本地并在重启后恢复。Electron `drafts/DraftStore` 持有按窗口槽位和聊天模式隔离的草稿文件及附件副本；renderer 仅缓存已恢复内容、提交字段更新并显示保存错误，不以草稿恢复启动任务。普通/CodePro 会话创建成功回执触发草稿清空，失败保留；已发送历史引用的附件副本继续存在。正常退出等待已接收的草稿写入。该缓存不更改 Harness 的任务、会话、权限或完成权威。最近目录文件继续由 `utils/recentDirs` 写入，原生菜单订阅保存通知刷新。

繁體：Electron 擁有按視窗與模式隔離的本機草稿及附件副本，介面恢復草稿不啟動任務；會話建立成功清空草稿，失敗保留，正常結束等待寫入。最近目錄儲存後通知原生選單刷新。Harness 執行權責不變。

English: Electron owns local draft files and attachment snapshots isolated by window slot and chat mode. Hydration never launches a task. Session creation acceptance clears the draft; rejection retains it, and normal exit drains admitted writes. Sent-history attachment copies remain valid. Recent-directory persistence notifies the native menu. Harness execution authority is unchanged.

## 2026-10-26 已批准：桌面更新与确认后停止任务

Electron 主进程的 `update/` 持有更新频道、GitHub Release 与文件身份、下载状态和安装调度。用户自己的 GitHub CLI 登录提供瞬时凭据；不使用 GitHub MCP 凭据、不复制到设置或安装包，不向 renderer 或 CDN 转发 Token。renderer 只发起检查、下载、取消和确认安装，消费主进程状态。Windows Inno 负责安装目录中的程序更新，Mac Squirrel.Mac 负责签名应用替换；更新器不迁移、清空聊天、配置、工作区或凭据。

Harness 仍持有任务与持久化权威。下载不要求任务空闲；桌面明确提示重启会停止对话和自动任务、关闭终端，并保留已保存的数据。选择“稍后”不停止工作。用户确认后，运行服务阻止新请求及调度，调用原生取消、等待任务和已接收的设置请求收尾，再 flush/close；桌面收到保存确认及正常退出后才交给安装器。停止或保存失败不启动安装，也不以超时强制终止代替保存成功。原有未确认调用仍使用空闲检查。被中断的工作不由更新器自动续跑，调度后续运行继续遵循原有配置。桌面阻止新终端，已有终端按应用退出生命周期关闭。安装成功后由新版启动确认实际版本。正式频道不接收预发布，源码预览不执行安装。

繁體：下載不受執行中的工作阻擋。使用者確認中斷後，Harness 封鎖新工作與排程、取消執行、等待已接收請求並儲存關閉；停止或儲存失敗不安裝。稍後更新不停止工作，中斷工作不自動續跑，後續排程仍依原設定。Electron 管理確認、終端與更新；Inno 與 Squirrel.Mac 負責程式升級，不變更聊天、設定或工作區。

English: Electron owns release selection, transient CLI credentials, downloads, confirmation and installation. Downloading does not require idle tasks. After explicit interruption consent, Harness fences new work and schedules, cancels tasks, drains admitted requests and flushes before acknowledging shutdown. Installation requires that acknowledgement and a clean exit, never a timeout or forced kill. Choosing Later does not stop work. Interrupted attempts are not resumed by the updater; future scheduled runs follow existing settings. Inno and Squirrel.Mac replace application files without deleting conversations, configuration, credentials or workspaces. The renderer receives state, never tokens.

## 2026-10-23 已批准：子 Agent 完整只读会话展示

DSH alpha2 的原生会话日志、父子 catalog 和 session controller 持有子会话身份、历史与实时 assistant stream。CodeBuddy 只通过原生 `subagent` 地址的 `follow` 观察已验证的父子关系，不使用普通 session 地址激活子 Agent，不改变调度、停止、恢复、审批与完成语义。兼容层按连接管理只读观察订阅；断开或关闭面板只取消观察，不取消子任务。切换或 fork 后旧根地址失效，不能向新聊天发布旧子会话内容。

桌面复用主聊天的消息、Markdown、思考和工具回执渲染。公开委派、思考、文字和文件差异完整呈现；事件分页仍限制批次数量与通常体积，单个较大的原生事件保持完整。provider/replay 状态、认证信息、系统及注入上下文不进入展示。观察数据仅用于展示，不能作为工具执行、授权或完成判断。断线后只读重连以原生快照替换展示，不重放模型或工具动作。

工具输入准备态复用锁定 DSH 的 `PartialArguments`，只投影调用身份、工具名、完整且解码有效的路径和已接收内容大小。大小按解码后UTF-16长度换算KB，是生成进度而非落盘字节数。主聊天通过已有临时 execution_activity 通道接收，子级通过只读 follow 接收；均不写入聊天历史、不计为实际修改或审批。原生 `tool/call` 才发布调用展示，block-end 不代表执行；停止、失败、重试或失去当前会话身份会清除准备态。正文中的路径和修复后的部分JSON不得充当真实参数。

桌面 locale 作为可选的当前语言提示随 prompt 传入，兼容层只传递规范化语言代码，原生 scoped system prompt 为主子 Agent 设置默认回复及委派语言。用户明确要求其他语言仍优先；历史记录、代码和原始工具输出不翻译，模型实际遵循情况需单独验收。此提示不持有执行状态或权限，也不替换现有持久化设置。

繁體：子會話使用原生唯讀 follow，關閉僅停止觀察；完整顯示公開記錄，權限與執行仍由 Harness 持有。English: Native read-only child follow owns synchronization; closing a viewer never stops or resumes execution, and display projections cannot authorize actions.
## 2026-10-26 已批准：GitHub 默认连接与简化入口

本节补充并覆盖下方 2026-10-23 的入口限制：首次配置默认启用官方 GitHub，已有本人 CLI 登录时自动调用同一凭据验证与加密保存流程；保留已有连接、自定义地址和明确停用选择。设置和工具箱共用简洁账号连接界面；代码仓库卡片展示在技能的内置技能区，展示分组不改变底层工具身份、配置或执行权威。未登录仍需用户完成自己的 GitHub 授权，安装包不包含共享 Token。并发连接合并为同一在途操作。

繁體：首次設定預設啟用官方 GitHub，已有本人 CLI 登入時沿用同一驗證流程自動連線；保留既有連線、自訂位址與停用選擇。儲存庫卡片位於內建技能區，分組不改變工具身分與執行權責，安裝包不含共用 Token。

English: Fresh configuration enables official GitHub and reuses the user's existing CLI login through the same verified encrypted-credential flow. Existing connections, custom endpoints and explicit opt-outs are retained. The repository card appears under built-in skills; grouping does not change tool identity or execution ownership. Concurrent connection requests share one operation. Packages contain no shared tokens.

### 2026-10-23 原连接协议与所有权（入口由上节覆盖）

用户明确点击“连接 GitHub”后，runtime 核对 GitHub CLI 当前账号，仅对固定官方 MCP 地址验证凭据，验证成功且配置未变化时原子保存加密凭据与启用状态。新登录在浏览器授权完成后继续同一次连接流程；打开页面和检查状态不复制凭据。CLI/系统凭据库继续持有登录凭据，CodeBuddy store 持有独立加密副本；退出 CLI 不删除该副本。凭据不返回界面、不进入诊断或日志，失败不覆盖已有配置。安装包不携带此凭据。

工具箱与账号设置复用“代码仓库”连接界面，仅在显示层合并本地 Git 与官方 GitHub。原配置身份、执行职责和会话选择不变；两个启用开关分别影响新任务默认配置，已有聊天保留其选择。旧详情链接转入统一界面，自定义远端地址仍保留独立配置。启用状态不等于 Git 命令已验证成功。

繁體：工具箱與帳號設定共用「程式碼儲存庫」介面；新登入在明確授權後繼續驗證 GitHub。保留原設定身分與執行權責，啟用開關只變更新任務預設，既有聊天選擇不變；自訂遠端不併入官方連線。

English: Toolbox and account settings share Code repositories controls. An explicitly started sign-in continues into GitHub verification. Grouping changes presentation only; configuration identities and execution owners remain unchanged. Toggles affect new-task defaults, existing chats retain their selection, and custom endpoints retain separate controls. Enabled does not imply verified Git command execution.

繁體：明確連線 GitHub MCP 時，核對 CLI 帳號與固定官方位址，驗證成功且設定未變才儲存獨立加密副本；登出 CLI 不刪除此副本，憑據不回傳介面、不納入安裝包。

English: Explicit GitHub MCP connection verifies the current CLI account and fixed official endpoint before atomically saving a separate encrypted credential copy. CLI logout leaves that copy unchanged. Credentials never reach the renderer, diagnostics, logs, or distribution packages. Harness retains execution and terminal-state authority.

## 2026-10-22 已批准：双入口浏览器控制

Harness 继续持有工具发现、审批、执行与完成判断。browser_control 经现有 ACP 请求连接到 Electron 工作台；Electron 持有当前窗口、会话、真实工作区路径和 WebContentsView 身份，只接受有限操作，不暴露全局调试端口。页面观察与输入回执分别返回；派发成功不等于页面行为已成功。后台会话的浏览器标签由现有工作台状态保存，不能转移到另一会话。

2026-11-17 电脑控制方案内的可选观察扩展：BrowserController 持有观察 ID、分页候选及节点语义，调用者只能引用当次兼容候选；导航、重新观察或派发使旧候选失效。原生 appSnapshot 持有字段候选，结构化字段复用现有 field token 与 set_value 校验，不新增执行者。主模型继续判断，CUA 只提供识图证据；候选不是授权或完成事实。旧节点调用与旧结果消费者保持兼容，不迁移持久化状态。

Windows 默认观察使用控件视图；原生快照输出 `desktop_observation.view=fields`，MCP 桥仅消费该观察方式，将控件文本交给主模型，原始截图留在回执。没有输入框不等于必须识图；主模型在控件证据不足时显式请求 `full`。旧客户端需要完整视觉观察时显式指定 `full`，Mac 默认不变。繁體：觀察方式由原生快照持有，橋接層只消費，原圖保留。English: Native snapshots own the observation mode; the bridge projects control text while preserving the frame. Explicit full observations retain visual inference.

繁體：瀏覽器控制器持有觀察與候選生命週期；原生快照的欄位候選沿用 field token。主模型判斷、CUA 識圖，權限與完成判定不變。English: BrowserController owns observation-bound candidates; native snapshots expose existing field tokens. The main model decides and CUA perceives. Approval and completion ownership are unchanged; legacy callers remain compatible.

独立浏览器与用户浏览器使用锁定版本的 Microsoft Playwright MCP，分别消费隔离配置和官方扩展连接；用户浏览器由用户选择并确认标签页，不复制日常浏览器 profile。工作区 HTML 预览只服务选中文件同目录的公开网页资源，关闭标签或宿主时释放服务。旧配置和历史不迁移；设置中移除“工具与连接”入口不删除用户数据或改变工具箱配置。

繁體：Harness 持有執行與審批；Electron 管理會話內嵌頁面，Playwright MCP 管理獨立或使用者選擇的瀏覽器。English: Harness owns execution and approval; Electron owns embedded session pages and Playwright MCP owns isolated or user-selected browsers.

## 2026-10-22 已批准：Mac 原生卸载与安装界面

Electron 主进程持有原生菜单选择、最终路径确认和退出流程；独立卸载 worker 在主进程与 Harness 服务退出后，重新校验应用身份、目录身份及清理白名单并记录逐项结果。该流程不暴露为 Agent/MCP 工具，不改变 Harness 执行与完成语义。普通卸载只移除当前应用副本；清理模式删除已知应用数据，项目默认保留，应用管理工作区需要单独勾选。外部项目、未知文件、其他安装副本和旧迁移目录保持原样。

数据根继续消费既有 storage-management 位置结果，不恢复存储管理页面或迁移操作。清理专用钥匙串及 TCC 仅发生于用户确认的清理卸载；更新不触发。系统拒绝和残留由真实回执判定，逻辑容量不视为实际磁盘释放量。DMG 布局由打包脚本负责，验收状态另行记录。

繁體：原生選單確認後由卸載 worker 執行，專案預設保留，更新不清理資料。English: Native menu confirmation authorizes a dedicated uninstall worker; projects remain by default and updates never run cleanup.

## 2026-10-21 已批准：子 Agent 停止交接与只读终态上下文

DSH 继续持有子 Agent 生命周期、原生收件箱和 `turn/start`、`turn/end` 事实。CodeBuddy 在取消所属运行后，使用同步的原生 `turn/start` 边界阻止后续取消息，不在已经 claim 的 `pre-step` 阶段假定 `keepInbox` 能恢复消息。当前取消请求自身尚未处理的人工输入，使用原生队列移除接口清理；不删除其他人工排队输入或子 Agent 通知。

根 Agent 空闲且待处理 next-turn 项全部为原生 `subagent-settled` 时，新人工输入通过公开 `steer` 投递。2026-10-22 经用户授权接入补充：适配层使用原生 `agent/pre-step` 将余下原始通知纳入同一人工输入步骤，保留各自 id、source 和完整内容；先由 DSH 记录原生 `user/message`，再通过原生 Inbox 接口移除精确匹配的待处理项，不采用先移除再插入的队列搬移。重启后的核对仍只读取原生日志和原生 Inbox，不持久化第二份待交付或已交付状态。接入仅限当前根执行，混合人工队列保留原生 FIFO，不过滤完成、失败或停止通知，也不修改子 Agent 调度、权限和终态语义。宿主正常关闭仍遵守原生销毁与队列清理语义，不重放已清除通知。恢复及后续模型请求通过原生运行上下文读取本聊天 catalog 和对应子会话的实际末轮边界；缺失终态保持未知，不从 inactive、模型报告或进度文字推断停止或成功。该上下文是只读快照，没有独立状态或完成判定。

审批中的调用参数按原生 Agent ID 和 call ID 共同关联，不能只以模型 call ID 跨会话索引。既有精确工具授权和连接失效规则保留，不把 MCP 开关、远端注解或其他聊天的审批视为授权。

文件卡片与工作台复用同一只读工具回执投影。子级文件操作按原生日志中的人工输入 admission 与 rpcId 划分显示轮次，不用兼容层秒级时间排序，也不把显示归属当作子任务因果或完成事实；无法确定的归属不计入主轮次。只读预加载缓存独立失效，主聊天子树与后台连接不能因切换缓存而重挂。

## 2026-10-21 已批准：alpha2 原生权限预设与审批接线

保留官方 `0.2.1-alpha.2` 依赖与现有桌面，仅调整权限选项及必需接线。DSH 的 `permissionPresets`、`sandboxPolicy`、`approval` 持有当前 Agent 的预设、文件/命令沙箱与审批事实；会话原生日志负责持久化及恢复。ACP `session/set_mode` 调用原生 setter，再发布确认后的 `current_mode_update`。产品聊天 ID 到原生 ID 的转换只在 conversation driver 进行。全局默认只属于新会话的创建输入，不覆盖已保存的原生选择。

选项为 `read-only`、`workspace-write`、`danger-full-access`。旧 `approve/smart_approve/auto/chat` 不能解释成同名原生授权；缺少原生权限记录的旧会话以只读方式初始化，不自动把旧放行扩为原生完全权限。已有原生记录和 fork 继承记录优先，读取不按产品旧字段重设权限。

DSH 子 Agent 保留原生创建时捕获的沙箱范围及非交互 `approval: never`；父级后续切换不广播覆盖已有子级。这一条覆盖 2026-10-17、2026-10-18 章节的“子级实时消费根会话旧三态”约定。适配层不再按旧模式拒绝子级，也不把原生拒绝改写成产品成功。

CodeBuddy 继续持有连接鉴权、凭据保护、工具启用与明确禁用、可信工具定义及已有显式授权绑定。`tools/pre-execute` 仅把这些边界和用户启用的安全检查编译为原生 allow/deny/ask；需要 Agent 审批时交给 DSH 的请求、非交互拒绝、取消和审计，现有 ACP 表单仅提供答复。远端 MCP 注解不自动授予权限，非沙箱能力不能因移除旧审批模式而静默放开。原生 `tools/execute` 只为既有审计提供派发观测，不代表实际副作用成功。

直接 UI 操作没有模型 turn，沿用原有的显式用户确认和原生 maintenance/工具执行；不伪造原生 Agent 审批审计，也不把一次 UI 确认写成模型长期权限。原生 Windows 沙箱的已知兼容问题本轮仅记录，不修补官方包；实施和实际验收结果另行记录。
## 2026-10-21 用户修订：移除存储管理

设置中的存储管理页面、导航、手动缓存清理、空间统计和迁移 IPC 及 worker 已移除。runtime/storage-management.cjs 只保留已有数据位置和旧迁移记录的兼容读取与启动占用检查；安装器不选择、迁移或覆盖数据位置。默认 ~/.CodeBuddy，已保存位置优先，不因功能移除重置或删除数据。Harness 继续拥有会话、执行和任务状态；既有 Electron 自动缓存维护不变。

繁體：儲存管理入口與操作已移除，保留既有資料位置相容讀取，不刪除資料。English: Storage management actions are removed; existing data locations remain compatible and no user data is deleted.

## 2026-12-16 识图模型验证

验证前先检查所选连接的能力声明。若服务明确排除图片输入，直接提示换模型，禁止重复验证，不发送测试图。Ollama 的能力来自该模型的 `/api/show`。缺少有效能力声明时仍执行图片验证，模型名和通用目录不能单独否决识图能力。

繁體：驗證前先檢查所選連線的能力聲明。若服務明確排除圖片輸入，提示改用其他模型，不傳送測試圖。Ollama 使用該模型的 `/api/show`。資訊缺失時仍進行實際圖片驗證。

English: Before sending an image, check the selected service's declared input types. Explicit exclusion of image input blocks the test and prompts selection of a different model. Ollama reports capabilities through `/api/show`. Missing declarations still allow an image test.

新选择使用“验证并保存”。验证通过后自动保存，未通过则保留当前草稿和原路由。已验证的同一目标可直接保存，不重复发送图片。只有路由写入成功后才显示保存成功。

繁體：新選擇使用「驗證並儲存」。通過後自動儲存，未通過時保留草稿和原路由。相同目標可重用已通過的驗證，寫入完成才顯示儲存成功。

English: Verify and save checks the selected model and saves only on success. A failed check preserves the draft and the previous route. A verified target can be saved without another image request. The desktop confirms saving only after the write succeeds.

选择备用或专用模型时，桌面只查询验证记录。用户点击验证后，RuntimeSettings 合并同一连接和模型的并发请求。Provider 向所选接口发送随机四位数图片并核对答案，不读取用户图片。仅匹配成功才在当前连接保存模型 ID 和验证时间。连接身份、凭据、请求头或模型变化时不沿用其他目标的结果，单纯重命名可保留。复验未通过会撤销该模型的验证记录，不改写已保存的路由。桌面保存新选择时由运行时再次检查记录，显式禁用图片输入仍优先。旧设置无需迁移，缺少验证记录时既有路由沿用原能力判定。

繁體：選擇備用或專用模型只讀取驗證狀態。使用者點擊驗證後，RuntimeSettings 合併重複請求，Provider 只傳送隨機數字測試圖並核對答案。通過紀錄綁定連線和模型，重新命名可保留，複驗未通過會撤銷紀錄。儲存新選擇時再次檢查，停用圖片輸入優先。舊路由不需遷移。

English: Selecting a backup or dedicated model only reads its verification state. On request, RuntimeSettings coalesces duplicate checks and the provider checks the answer to a generated image of four digits. Success is scoped to the connection and model, survives renaming and is cleared on unsuccessful rechecks. Saving a new selection checks the record again. Explicit image disablement takes precedence. Existing routes require no migration.

## 2026-11-19 已批准：模型思考能力读取与切换

Provider 发现层仍为能力唯一 owner；模型切换通过 model-settings/read 一次返回当前连接及模型的档位、默认值、来源和未知/不可调状态。UI 不将接口通用 OpenAPI 枚举当作模型能力，也不重新推断档位。模型声明优先；缺少 owned_by 的网关可由 OpenAPI 中明确的聊天模板路由合同识别无生成探测。连接身份缓存与并发去重继续复用，显式重新检测使现有发现缓存失效，不在启动时遍历所有模型。

显式请求 default 表示不覆盖服务端思考参数，与 none 关闭不同。2026-11-19 用户追加批准：模型菜单不再为已确认支持关闭的模型额外显示“服务默认”，以“无”作为最低档；未设置、旧 default 或失效偏好由 model-settings owner 回退为 none，既有有效选择保留。明确不支持思考的模型只显示“无”而不发送控制参数；未知或不能关闭的模型仍保留真实的服务默认语义，不伪造关闭。现有 thinkingEfforts 持久化容器及 Recipe 字段继续复用，不迁移旧记录；Recipe 的显式 default 仍表示省略覆盖。当前正在执行的请求不变。Harness 仍负责序列化，前端只消费结构化结果。回退旧版本前需将使用 default 的 Recipe 改回既有可用档位或清除覆盖。

繁體：Provider 仍是模型能力唯一權威；切換以單次模型快照讀取，快取命中不重複探測。OpenAPI 通用列舉不是模型能力。已確認能關閉的模型以「無」起步，未設定、舊 default 或失效偏好由既有 owner 回退至 none，有效選擇保留。未知或不能關閉的模型不偽造關閉；明確不支援思考的模型只顯示「無」。舊資料不遷移，Recipe 的 default 仍省略覆寫，執行中的請求不變。

English: Provider discovery remains the sole capability owner. Model switching consumes one scoped snapshot and reuses the connection cache. Generic OpenAPI enums are candidates, not model capabilities. For confirmed off-capable models, the existing settings owner resolves unset, old default, or stale preferences to none; valid selections remain. The menu starts at None without an extra service-default slot. Unknown and always-on models do not acquire a fabricated off control; explicitly non-reasoning models display None without sending controls. No stored records are migrated. Recipe default still omits overrides, and active requests retain their snapshots. Older Recipe consumers do not accept the default literal.

## 2026-10-19 已批准：安装版手动配置与模型能力读取

安装版默认使用 `~/.CodeBuddy`，不再重命名或沿用旧 `~/.CodeBuddy-Harness`，也不导入预览版 `.preview-data`。旧目录保持原样；显式数据目录覆盖仍有效，安装版自身的已保存配置在后续启动和升级时保留。预览版继续沿用其现有数据目录。此条覆盖此前自动更名及占用时回退旧目录的规则，不删除或清空任何用户数据。

模型连接由用户在设置中创建，runtime store 持有记录；首次引导只读取配置清单，不再发现、创建内网连接或写入默认模型。保存连接仍实际验证所选聊天模型，成功后关闭配置表单；当前模型由用户在聊天栏通过原有事务选择，不再自动弹出第二个选模窗口。

连接卡片读取已保存的本地清单，不等待远端逐模型能力请求；保存表单在该本地清单刷新后关闭，避免出现仅剩“添加提供商”的假空状态。聊天模型列表按需读取服务清单并过滤已声明的非聊天模型，具体思考与上下文能力继续按现有缓存读取。未选择默认模型是正常状态，设置页显示选择入口；只有非空但不存在的提供商身份才保留未知配置错误。

runtime Provider 适配层消费 Ollama 公开能力，区分聊天与决策、嵌入模型，不按模型名称猜测；本地及云端 Ollama 的模型清单使用 `/api/tags`。未知能力仍可尝试现有聊天协议，已声明不支持 completion 的模型不进入聊天选择或验证请求。此处不新增决策、嵌入执行协议。思考能力允许布尔开关与命名档位混合；失效的可选默认值、旧保存档位不再阻断整组模型读取或被发送到不支持它的模型，读取不改写旧偏好，新的显式选择仍按当前能力校验。认证失败和真实接口失败继续报告，不能因模型列表可读就宣布连接可用。

模型请求、能力读取和切换使用同一套源码逻辑；预览版与安装版只在启动环境、数据目录和交付形态上区别。自动回归、源码桌面验收与安装包验收分别记录，本表不宣布产品通过。

## 2026-10-19 已批准：按模型保存思考强度与能力选项

现有 provider 配置持有 `thinkingEfforts[modelId]`，只保存用户明确选择的档位，不保存思考文本、凭据或会话上下文。模型能力来自既有服务商发现缓存及锁定版 DSH/pi-ai 公开目录；界面与执行器消费同一解析结果。Ollama 兼容接口使用其公开 `reasoning_effort` 控制，其他 Gemma 模板部署保留原有 chat-template 传输。此处覆盖下方将所有 Gemma 部署统一视为模板协议的旧说明，不修改 DSH 安装包。

已确认具备思考能力且没有用户选择的模型默认开启，优先使用模型推荐档位或 medium；旧全局偏好仅在该模型明确支持时作为兼容回退。单模型偏好优先，不把模型 A 的新选择写入模型 B 或全局默认。未知能力使用服务默认，不通过模型回复或是否出现思考文字推断支持情况。原有全局偏好保持可读，不迁移、删除或覆盖。

用户界面的思考卡片只呈现真实可选档位；仅有开关的显示无／开启，只有一个档位时不提供展开箭头。模型切换菜单与当前模型入口复用同一展示组件。保存沿用现有 provider config API 和原子 store 更新；只有明确的思考偏好更新可在运行中保存，当前已准备轮次和已有子 Agent 保留原生配置快照，后续准备轮次使用新偏好。适配层继续将档位交给 DSH 序列化和流解析，不改执行循环、权限或完成语义。

旧原生子会话的冷恢复保留升级前的思考 profile 候选，只在原生记录的完整连接身份精确匹配时使用；不据此切换已有子 Agent 的模型或强度。2026-10-22 已批准补充：若创建时采用默认上下文容量，冷恢复可消费 DSH 原生 `requestContext()` 与子 Agent 固定思考档位，重建该已知 fallback 候选；仍须完整路由精确匹配，当前明确容量较小时拒绝，不持久化第二份恢复状态、不改写原生记录或全局能力。此兼容路径仅用于已有记录，待旧 profile 的子会话全部不再需要恢复后可移除。聊天模型入口直接列出已配置模型，点击后沿用现有会话切换事务；失败保留原选择。Agent 模板模型仍在设置页配置，聊天切换不再写入模板或全部 Agent 默认值。

## 2026-10-18 已批准：默认子 Agent 模板与聊天内职责复用

2026-10-23 已批准补充：通用职责不再提供单独模型设置，新建通用子 Agent 继承主 Agent；旧 `models.generic` 保持可读但不用于新建，保存时归一为空。自定义模板的显式模型、已有子 Agent 的原生记录及冷恢复不受影响。`config.subagentLimits` 只保存用户选择的最大深度和并行数量，缺省仍为 1 和 3；下一轮会话准备将配置交给 DSH 原生 volatile 配置，深度检查、活跃后代计数、拒绝、停止与恢复仍由 DSH 负责，不增加第二套调度或授权。降低上限不取消现有子 Agent。

2026-10-22 已批准补充：`config.subagentTemplates.custom` 保存自定义模板的稳定标识、名称、适用场景、职责说明、可选模型和工具档位；旧的 `version: 1` 模型设置保持可读，不迁移执行记录。简化后的界面只编辑名称、模型和提示词，模型默认继承，适用场景摘要随提示词更新。配置兼容继承、仅阅读与检索、不使用工具三档，界面编辑会保留已有工具限制；后两档复用默认 explorer 的原生允许列表或空允许列表，不代表授权。工具发现沿用现有只读接线，仅返回原生限制后的子级目录；无工具档位也不安装工具发现。

子级装配时通过原生 sessionQuery 与 foldSubagentDescriptor 读取 DSH 已持久化的 toolFilter。宿主工具和会话本地 stdio MCP 在重新注册及目录刷新前消费同一限制，避免作用域内重新注册绕过原生继承过滤。共享远端 MCP 仍由原生作用域过滤，不改写共享目录。此消费规则不增加批准、执行或恢复状态，也不改变普通主聊天的工具配置。

主 Agent 根据模板目录选择通用 `subagent` 工具的精确 `template` 标识，不能同时用 `role` 覆盖该职责。模板职责经公开 persona 参数交给 DSH，本次任务单独经 prompt 传入；模型和工具允许列表仍经公开 agentOptions、toolFilter 传入。DSH 原生描述符持有创建时的实际配置，编辑或删除模板不改变已有实例和冷恢复记录。模板不得存储权限预设、批准结果、子会话标识、历史或凭据；原生停止、恢复、非交互审批和父级限制优先，不修改 alpha2 核心。

全局 `config.subagentTemplates` 仅保存 explorer、browser 和通用职责的默认模型选择（未指定则由 DSH 在创建时继承父 Agent 的实际模型）。设置入口经已有 ACP config API 校验并保存，不存储子会话 id、历史或凭据，也不恢复旧五角色路由。explorer/browser 是两个按需实例化的默认模板，不预启动、不占用并发名额；其他职责经通用 `subagent.role` 声明，仅在当前主聊天中创建和继续。

CodeBuddy 适配层把模板、职责、已配置模型转换成 DSH 公开 `SubagentService.startActivation` 的 persona、toolFilter 与 agentOptions；默认 explorer 收窄原生文件/命令工具，browser 使用当前已启用的浏览器/网页能力。宿主现有权限检查和能力停用边界保持优先。原生描述符持有实际 persona、模型、直系归属和历史，后续使用原生 send_message 继续，冷恢复不重新按新设置改写旧实例。主模型负责按语义选择职责与是否复用；不通过名称、关键词或月份作第二次宿主业务裁决。

相同模板在不同主聊天中创建独立原生子会话，配置可共用，聊天历史不共享。浏览器 cookie、标签页与账号资源的隔离不由聊天上下文隔离推导。活跃轮次沿用本轮已准备的模型配置，下一轮准备后用于新建实例；已有实例不热切换。冷恢复只重建与原生描述符路由完全匹配的现有连接，无法匹配时明确拒绝，不偷换模型或实例。连接删除时提示修正该新建请求，不替换成另一模型。并发上限仍由 DSH Host 持有，不是每轮创建配额。

## 2026-10-17 已批准：会话内单工具授权

2026-10-22 已批准补充：宿主内置生图工具接入同一 Compat 会话授权缓存和 ACP 选项。授权绑定原生根 Agent、可信生图实现、工作区、任务记录目录、所属聊天和规范化服务地址；同配置的逐轮重装配可复用，替换服务、移除工具、重启或替换实现后失效。子级只能消费匹配上述范围的已有根授权，不能改变原生非交互审批规则。查询或取消旧任务时，原始任务回执中的服务地址必须匹配当前授权服务，否则仍需单次审批。工具实例与实际注册定义由宿主代码核对，不采信模型参数或同名工具声明。仅此次允许、停止、明确禁用和安全检查继续走原有审批链路，不新增全局权限、授权持久化或 DSH 执行状态。

生图授权不绑定单次参数；在上述范围内更换提示词、尺寸、种子和任务编号，或从生成转为查询、取消本会话任务，均可复用已明确授予的会话权限。conversation driver 仅提供调用上下文的产品 ID 投影，Harness 宿主适配层在实际调用时应用，保留原始工具定义身份；子 Agent ID 不改写。此接线不改变原生命令的沙箱或审批边界。

2026-10-18 已批准补充：当前嵌入 profile 的 `load_workspace_dependencies` 仅配置 source，不配置安装目标 root；原生工具只验证现有载荷并返回路径。适配层将实际已注册定义纳入只读能力，同名覆盖不继承，不授予依赖下载、安装或复制权限。

原生 `web_fetch` 的会话授权复用下述 Compat 内存缓存与 ACP 选项，不新增审批 owner 或持久化协议。授权按原生根 Agent 身份、实际工具定义、Web 服务身份与规范化 origin（协议、主机、端口）绑定；不同路径与查询可复用，同名替换、不同根身份和重启不继承。审批正文明确展示目标站点与匿名读取范围。子 Agent 只能消费已有根授权，不能自行弹审批。DSH 原生匿名 GET、URL/DNS、公网地址、重定向、超时和大小限制仍负责实际网络执行；会话允许不绕过这些检查。未改变 PowerShell 审批，也未挂载实验性 Auto 或另建隔离执行器。

模型思考仍由已有模型 profile 与 Harness/pi-ai 适配器负责序列化和流解析。已声明思考档位且未显式选择时，默认选择 medium（无 medium 时选择已声明的可用开启档位）；显式关闭优先。未知模型不凭历史保留或默认偏好推断能力，不统一强塞请求参数。Gemma 4 的界面能力与执行配置消费同一已存在的 chat-template profile；使用 `enable_thinking`，不伪造思考文字，也不把思考搬成正文。

界面三态统一为“请求批准／智能批准／完全访问”，模式 id 与原检查语义不变。重复查询采用会话内单工具明确授权，不按用户或模型自由文本判定“同类任务”。参考 Codex 对命令、文件、网络和 MCP 分别限定授权对象的公开设计；本次只处理外部 MCP 单工具：Codex MCP Auto 模式按服务器／连接器／工具记忆，Prompt／Writes 模式则把会话批准降为单次。本产品允许在请求批准模式显式选择本会话单工具授权，并且对明确破坏性工具更保守，不声称三态与 Codex 预设完全相同；当前安装的 DSH `dsh-user-approval` 仅有单次 `allowed-once`，不含记住规则，因此不另挂原生审批服务。

`Compat.approveTool` 仍为唯一人工批准 owner。MCP 桥绑定实际在线定义、连接代次及原生根 Agent 的不透明身份，显式破坏性工具不提供会话放行；其他 MCP 工具必须先由用户选择“本会话允许此工具”，远端只读注解本身不授予权限。现有 ACP `allow_always` 选项使用已有 `authorizationScope: session` 元数据准确呈现本次会话范围，不再从聊天审批写入全局工具规则。原全局配置保留且不迁移。原生命令、文件和无可信绑定的工具仍走已有单次批准边界。

临时授权由 Compat 在内存持有，跨轮有效并按同一根身份供原生子 Agent 消费；不持久化、不跨会话／根重绑，应用重启、设置重新配置或工具连接／定义替换后失效。同工具并发请求先等待已有选择：会话批准可覆盖后续调用，单次批准仍只覆盖原请求。每次继续及迟到回答均重新检查当前策略、能力启用、取消与实际绑定；明确禁止、只聊天、安全升级和工具停用优先。已存在的权限 RPC、原生拒绝与回执持有执行事实，不新增审批服务或以模型解释作为授权。

## 2026-10-17 已批准：子 Agent 非交互委派与回执分离

本节补充下方三态权限章节：子 Agent 的权限判定仍归根会话的现有 `Compat.approveTool`，每次工具检查读取当前授权；不会把手动自动提升为智能，也不创建独立子 Agent 权限设置。执行中的模式变更继续在下一次权限检查生效。DSH 的实际在线归属链识别子调用（不比较可能已 fork 的产品会话 id，也不信任模型参数）。权限足够则执行；不足时通过 DSH 原生 `tools/pre-execute` 的 deny 和工具错误回执结束该操作，不向用户打开子会话审批 RPC。子 Agent 可继续权限内工作，由原生委派结果／父子通信把限制交回主 Agent；父 Agent 无权自行放宽用户授权。

原生会话日志持有完整工具与拒绝回执，现有子会话详情继续读取它们；适配层不复制日志、不另建审批队列或完成状态。按原生／宿主实际工具定义标记的委派、父子通信、状态查询和工具 schema 发现回执不投影为主聊天工具消息或活动行；普通同名替代工具不继承此标记。审计事件保留可选内部展示标记，结果沿用对应调用的标记，审计事实与回执不删除。子 Agent 自身的文字和工具仍按原生会话身份分流，主 Agent 的用户可见进展、结论、必要的失败与权限说明保留。历史保存记录不重写，恢复后新产生的回执遵守同一规则。

采用 DSH 的非交互拒绝、原生持久化、原生跨轮继续及结果递交机制；不照搬其创建时固定的独立权限快照，以保留已批准的根会话实时三态切换。未挂载第二套 permission presets／审批服务，也未改变 Windows 命令沙箱、ACL 或既有明确禁止规则。

## 2026-10-17 已批准：会话审批模式与工具检查边界

现有 runtime store 继续持有会话 `mode` 和显式工具权限，ACP `session/set_mode` 写入并发布 `current_mode_update`；UI 只消费确认后的选择。`Compat.approveTool` 在每次工具权限检查、异步安全检查后及人工审批返回后读取当前事实；原生子 Agent 通过原父会话审批回调消费同一选择。切换不回滚已运行动作，不自动回答待处理审批；明确禁用、只聊天和工具停用不得被旧审批绕过。旧会话字段、全局默认和协议不迁移，不新增持久化状态。

只读能力由适配层对锁定版原生工具的已审查定义绑定，以及宿主注册工具的明确只读/非破坏性声明提供。按实际执行的工具定义匹配，同名替换不继承；远端 MCP 注解、模型参数、工具名称或命令文字本身不授予权限。手动和智能均自动放行已核实只读且未触发安全升级的调用；手动对其余动作逐项批准，保留明确长期授权。

智能进一步复用已挂载的原生 `fs-sandbox`：仅已确认可写项目、实际原生 write/edit 定义、当前原生 workspace-write 策略且未申请提权的调用可自动进入文件执行。实际路径、规范化、项目/临时目录可写集合及越界拒绝仍由原生文件系统持有，宿主不另造路径白名单。Shell 未受沙箱约束，命令、Git 写入、MCP 和未知动作仍请求批准。完全访问保留显式拒绝、能力可用性与既有安全升级；Harness 仍负责实际工具执行和取消。原 `smart_approve` 标识保留，界面同步说明项目文件自动批准语义；本功能分支尚未发布，不迁移旧权限字段，不启用实验性逐调用模型审查。

原生委派、直系父子消息和中断属于受原生所有权约束的内部控制，适配层按实际已注册定义识别，在手动/智能档免重复确认；明确禁止、工具停用、只聊天仍优先。`SubagentService` 校验实际 sender、直系归属和生命周期，子 Agent 每次文件/命令调用仍单独检查当前父会话权限。原先前端按原生工具名自动批准委派的规则移至后端；前端收到请求必须等待明确答复，不再自行放行。此变更不授予跨会话通信或更宽目录权限。

本批参考原生审批的单次请求和调用边界设计，不挂载 `permission-presets` 或 Windows ACL 沙箱；不宣称现有模式等同于原生沙箱预设。验证结果单独记录，不由本表宣布产品通过。

## 2026-10-19 桌面宠物展示消费者

本批补充（用户已要求）：侧栏完成绿色未读点与宠物完成勾选共同消费 Electron 提醒快照，由真实可见且聚焦的会话确认已读，不维护两份完成未读裁决。宠物暂停按钮委托现有会话 controller.stop，继续跟进打开对应会话；不引入第二套暂停或恢复状态。官方 Harness `userQuestions` 与 `ask_user_question` 通过 ACP `elicitation/create` 接到现有表单，待回答事实仍来自实际输入请求，宠物仅展示摘要。媒体工具沿用 ComfyUI 服务端队列和历史回执，图像与视频使用独立任务收据目录，不改变 Harness 完成语义。

2026-10-22 提问卡片补充（用户已批准接入原生 timed，并限定补答窗口）：保持 alpha2，`tool-ask-user` 使用官方 timed 模式与默认 120 秒等待；模型根据缺失决定对目标、范围和结果的影响选择等待，关键问题用 `timeout: -1`，次要偏好未答或跳过可说明假设后继续。DSH `userQuestions` 拥有等待计时、pending、空答案与补答准入，桌面只显示原生剩余时长，不另设原生问题超时。超时仍为待回答，不是跳过或授权。适配层只允许当前仍运行的原生轮次中的问题补答，以原生 turn/start、turn/end、工具调用标识及当前取消信号限定；轮次结束、主动停止、断连或进程重启后旧卡片不可触发新轮次，原生历史不删除、不伪造答案。补答经 `userQuestions.answer` 进入原生 inbox，同一问题重复排队由 DSH 拒绝；跨聊天或 native fork 身份变化时拒绝旧卡片，迟到提交在实际准入前重新核对轮次。单选、多选、自填与跳过仍映射到官方答案形态。恢复继续使用原生执行路径，旧卡片不重新授权。

人工授权 `session/request_permission` 没有倒计时，持续等待明确允许或拒绝；主动停止、连接关闭、工具结束仍撤销实际请求，之后的旧回复无效。不改变会话授权范围或缓存失效规则，不把提问跳过、超时和静默当作许可。通用扩展表单保持原有行为，网络请求及实际工具执行的超时不变。

繁體：側欄未讀點與寵物勾選共用提醒快照；暫停委託現有 controller，提問由官方 Harness 經 ACP 表單傳遞。English: sidebar unread dots and pet checks share the notification snapshot; pause delegates to the existing controller, and official Harness questions use the existing ACP form channel.

桌面宠物复用现有 ACP 会话快照、输入请求、错误及 `turnTerminal` 结构化记录，仅选择展示动作和提醒优先级，不解析对话文字、改变任务终态或驱动 Agent。Harness 的执行、审批与完成所有权保持。Electron `petMain` 持有宠物选择、显示、尺寸、位置、素材校验缓存及本次运行的提醒已读状态；提醒已读不修改会话。悬浮窗口属于辅助窗口，不成为会话事件的宿主。

自定义创建通过现有 CodeBuddy Agent 会话提出请求，图像工具的可用性与权限仍由该会话决定；文件生成后由本地素材加载器验证，最后发布有效素材。静态内置素材及 Codex 的制作工具不授予产品图像生成能力。用户确认小熊猫为默认，奶油猫和白狐作为其他内置选择。详见[宠物说明](../../docs/desktop-pets.zh-CN.md)。

繁體：寵物僅消費 ACP 結構化狀態；Harness 保留執行與完成權威。Electron 持有顯示偏好、素材驗證及提醒已讀，不改寫聊天。建立寵物沿用實際 Agent 與既有工具權限。

English: pets only consume structured ACP state. Harness retains execution and completion authority. Electron owns display preferences, validated art and local notice acknowledgements, without rewriting sessions. Pet creation uses the real Agent chat and its existing tool permissions.

## 2026-10-16 Mac 独立工具接入（实现待统一测试）

用户明确要求补齐 Mac 电脑控制和独立 MCP，并在开发完成后统一测试。平台适配复用 Go/Swift `qwen_computer` 与 Rust `codebuddy-tools`，不恢复旧 Agent/CLI。Mac `computercontroller` 与 Windows 一样只公开 PDF、网页文件、缓存；桌面操作唯一入口是现有九工具合同，权限仍由 Harness 回调与 macOS 屏幕录制/辅助功能实际授权共同约束。

工具原生构建、来源和载荷身份由打包脚本持有；`runtime/builtin-artifacts.mjs` 只解析固定文件名的包内清单，运行时校验二进制大小/哈希/普通文件与执行权限。电脑控制前端和同目录 Swift helper 一起校验；配置、环境变量及外部同名 MCP 不取得内置信任。签名回调在所有内部代码签名后、外层应用封装前写入最终工具哈希，保留签名前来源；不在已签名应用启动时修改资源。Windows 原固定身份和配置键保留。清单有效只表示产物可用，不代表 MCP 发现、TCC 授权或桌面 E2E 通过。

繁體：Mac 共用既有 Go/Swift 電腦控制及 Rust 工具，Harness 持有執行與核准，系統持有 TCC 授權。封裝持有固定工具檔案身份，內部簽名後、外層封裝前更新雜湊；啟動不修改已簽名資源。文檔工具不另公開桌面動作，實機驗收尚未執行。

English: Mac reuses existing Go/Swift computer control and Rust tools. Harness owns execution/approval; macOS owns TCC grants. Packaging owns fixed artifact identities and refreshes hashes after child signing but before the outer seal. Startup never rewrites signed resources. Document tools expose no second desktop route. Artifact validation is distinct from discovery, permissions and desktop acceptance; tests remain deferred.

## 2026-10-16 同事分支合并：原生子 Agent 与只读投影

本次按用户要求合并 `codex/dsh-frontend-ux`。当前会话选择的模型和思考强度是实际请求来源；原生子 Agent 继承父 Agent 的实际模型与强度，旧角色路由配置保留可读但不再覆盖执行选择。Host 的子 Agent 插件限制为同时 3 个、深度 1；旧配置中的角色并发值不修改原生 Host。此条覆盖既有历史角色路由执行约定，不删除保存的配置或历史。

子 Agent 状态、目录和对话由原生记录持有；适配层验证归属路径并投影只读视图。文件变更面板仅展示已保存的工具回执，不宣称覆盖 shell/MCP/子 Agent 的全部修改。取消完成与请求释放分开处理，队列只在已有请求释放后继续；不从显示文案判定完成。工具权限先绑定远端组合再施加筛选，工具 schema 仍按需发现，保留本地主分支的 MCP 复用与异步任务适配。

繁體：子 Agent 繼承父模型與強度，原生 Host 限制為 3 個並行、深度 1；舊路由仍可讀但不介入執行。目錄、對話及變更僅投影已保存事實，取消後須等請求釋放，權限與按需工具發現保持。

English: native children inherit the parent's actual model and effort; the Host admits three concurrent children at depth one. Saved legacy role routes remain readable but do not override execution. Catalogs, transcripts and change views project durable facts. Queues wait for request release after cancellation; permission filtering and deferred tool discovery remain intact.

## 2026-10-16 修复：GitHub 账户设置沿用官方 CLI

GitHub 账户授权、登录和凭据继续由现有 GitHub CLI 负责，Electron IPC 仅提供受限状态/设备流程/登出适配；移除旧 Rust OAuth 卡片调用，不恢复旧核心。`gh auth status` 的结构化验证结果是账户事实来源，MCP 独立连接配置不由账户卡片自动修改。Harness Agent 的执行、审批、完成所有权不变。见修复验收（历史文件，见 Git 历史：`docs/reconstruction/2026-10-16-github-account-fix.zh-CN.md`）。

繁體：帳戶由官方 CLI 驗證和管理，MCP 連線獨立，移除舊 OAuth 呼叫。English: the existing official CLI owns account authentication; MCP configuration remains independent and retired OAuth UI calls are removed.

## 2026-10-16 已批准：移除旧 Office 编辑工具并合并工具箱入口

用户批准将旧 DOCX/XLSX 能力迁移到现有 Harness `dsh-skill-office`、`dsh-tool-workspace-dependencies` 和原生 shell。Rust 的 `docx_tool`、`xlsx_tool` 注册、实现及专属依赖删除，不新增同名 Python 编辑服务。工具箱按注册技能身份将 Word、Excel、PowerPoint 归入 Office 文档组，技能详情及覆盖顺序仍由原注册表决定。`computercontroller` 的配置键保持，以兼容现有启用状态及保留的 PDF、网页保存、缓存；不迁移权限、不改写旧对话工具回执、不重放历史动作。已完成的历史可查看，恢复后的调用使用当前工具清单；硬编码旧工具名称的外部配方需按迁移文档修改。

公网文本读取优先复用上游 `web_fetch`；锁定版本不提供等价的二进制保存和私网抓取，旧 `web_scrape` 暂保留这些独有用途。外部 MCP 配置与凭据保留，安全 MCP 本批按用户要求不测试。迁移边界与同事合并步骤见 Office 工具合并记录（历史文件，见 Git 历史：`docs/reconstruction/2026-10-16-office-consolidation.zh-CN.md`）。

繁體：舊 DOCX/XLSX 實作移除，Office 由 Harness 技能與原生 shell 執行；保留 PDF、網頁檔案、快取及原配置鍵。歷史不重播，權限不擴張。English: Harness Office skills and native shell replace the retired Rust DOCX/XLSX tools. PDF, web-file saving, cache and the existing configuration key remain. Historical actions are not replayed and permissions are not broadened.

## 2026-10-16 已批准：复用官方 Office 技能与公网网页工具

Harness 的 `dsh-skill-office` / `dsh-skill` 负责内置 Office 技能注册、加载及同名覆盖顺序；`dsh-tool-workspace-dependencies` 提供官方锁定的独立 Python 载荷位置。CodeBuddy 只准备、打包载荷并将注册表投影到现有工具箱只读条目，不维护第二套 Office 编辑引擎。公网正文抓取由 `dsh-tool-web` / `dsh-web-fetch-http` 执行，保留官方地址、内容类型和返回长度限制；工具发现仍按需加载，权限走现有 Harness 回调。原 Rust 文档、PDF、缓存、图表及天气工具保留，尚未验证的替代能力不提前删除。

繁體：Office 技能與 Python 載荷查詢、公網抓取均復用 Harness；CodeBuddy 僅準備載荷與投影工具箱。舊獨立工具保留，不新增第二套編輯或抓取引擎。

English: Harness owns Office skill resolution, bundled Python discovery and public web fetch. CodeBuddy prepares the pinned payload and projects read-only toolbox entries. Existing standalone tools remain until their replacement capabilities are verified; no duplicate Office or web engine is introduced.

## 2026-10-16 已批准：MCP 异步探测与 300 秒默认超时

扩展配置继续由 runtime settings 持有；`mcp-settings.mjs` 统一秒到毫秒的转换。`mcp-bridge.mjs` 在连接／发现时读取服务端能力与工具声明，`mcp-tasks.mjs` 仅适配已协商的 Tasks 提交、轮询及取消，将最终 MCP 回执交给 Harness。远端服务拥有任务状态与执行结果，Harness 仍拥有审批、工具执行及 Agent 生命周期；不新增 Agent 调度器或任务持久化副本。同步及单次协议请求默认 300 秒，明确配置优先；异步轮询不因累计达到 300 秒结束。任务句柄不等于完成，取消请求不等于停止，失败或断线不重放原调用。当前 Tasks 交互输入、跨进程自动恢复未实现。

繁體：設定歸 runtime settings，遠端任務狀態歸 MCP 服務；適配層探測能力並輪詢，最終回執交給 Harness。預設單次請求 300 秒，明確設定優先；不新增 Agent 排程或持久化副本，不重送已受理動作。

English: runtime settings owns configuration and the MCP server owns task state/results. The adapter detects capabilities and polls; Harness retains approval and execution authority. Requests default to 300 seconds with explicit overrides. No duplicate Agent scheduler, task store or replay of accepted actions is introduced.

## 2026-10-16 已批准：移除旧 Rust Agent 源码

用户明确要求清理剩余旧核心并保留工具与前端功能。旧 Agent、CLI、Provider 和其专用 SDK/推理 crate 已移除，Cargo 只保留独立 MCP 工具。前端兼容协议 schema 从旧 crate 原样迁至 `ui/sdk/schema`；名称与通知格式不变，继续由 Harness 适配实现。后续历史章节中的旧路径不是新实现入口。执行、调度、完成、上下文与压缩的事实 owner 仍为官方 Harness，不新增 CodeBuddy 裁决循环。

繁體：舊核心原始碼移除，協議原樣保留於 SDK，工具獨立保留，Harness 權威不變。English: retired Rust Agent sources are removed; compatibility schemas and independent tools remain, with Harness retaining execution and compaction authority.

## 2026-10-14 已批准：新版 Harness 执行与目标权威

2026-10-28 异步工具显示核对：现有临时 `execution_activity` 可携带 `active_tool_call_ids`，由适配器投影本轮原生工具调用/结果及下一模型流的批次边界。Harness 在进入下一模型流前等待当前工具批次结束；桌面只核对同一 run、同一用户输入的运行标记，保留并行及直接工具调用。缺失回执的结果仍为未知，不补造成功或失败，不修改持久会话。媒体观察超过时限或断联时仅将显示降为“状态待确认”，保留远端任务和查询；不据此取消、重复提交或改变已确认终态。

繁體：工具活動核對僅清除失效顯示，缺失回執保持未知；媒體觀察失效不改變遠端任務。 English: ephemeral native activity reconciles display occupancy only; missing receipts remain unknown, and stale media observations do not cancel or resubmit remote work.

2026-10-20 用户明确要求通过输入框 `/` 菜单提供长期目标、暂停/继续和计划入口，取代常驻目标表单：桌面通过结构化 `codebuddy/goal` prompt 元数据和原生目标读/暂停适配接入 GoalService。Harness 仍是目标日志、revision、轮次、激活及完成的唯一 owner；UI 只读取投影、提交用户操作并展示实际回执。创建/继续绑定普通 prompt 的批准和取消通道；暂停先提交原生 CAS，再取消当前执行。新任务批准选择先完成现有 ACP set_mode，再发送首条消息，不修改全局默认。计划使用锁定上游 `PlanModeController` 的日志与投影，`codebuddy/plan` 仅传递显式选择；不改变批准模式，不新增调度器。没有目标或计划元数据的旧会话保持原行为。三语说明见 `docs/long-term-goals.*.md`。

繁體：斜線命令沿用原生目標與計畫狀態，長期目標 UI 沿用 Harness 唯一狀態與續輪權威，結構化控制綁定原有核准、取消及 revision 檢查。English: Slash commands consume native Harness goal and plan state; structured controls retain existing approval, cancellation, and revision checks without adding a second scheduler.

压缩中进程退出后，只有不存在活跃操作的历史加载才核对原生 `compaction/end`：有结束记录就恢复其结果，没有则仅将显示投影置为“中断、结果未确认”，不写入 Harness 完成事实、不改原始日志，也不重放摘要请求。繁體：重啟僅核對原生結束記錄，缺失時清除失效進度但不宣告完成。 English: idle replay reconciles missing notifications with durable Harness end events; absent evidence clears a dead spinner as interrupted/unconfirmed, without changing native history or replaying work.

本日夜间补充：上下文计量、压缩范围、摘要事务与重试归官方 `tokenMeter` / `compaction-basic`；`runtime/context-updates.mjs` 只转换现有 UI 通知，当前占用不得与累计账单混同。压缩不等于长期记忆，摘要不证明需求无损；多次压缩后的独立验收另留证。MCP 截图按实际执行 Agent 的图像能力原生准入，缺能力时复用 `VisionRouting` 的零工具辅助观察；原始工具回执归 MCP，视觉失败不得重放已执行动作。

锁定版本的已知压缩缺陷适配：`runtime/harness/compaction.mjs` 继承官方引擎，在普通压力路径略过已选中的单个 `compact-checkpoint`，避免无新增事实时反复摘要。2026-10-28 真实宠物历史回归另确认：原生选区可吞掉最新人工输入，摘要遗漏限制后回到旧任务。锁版 `sdk-budget/compaction-patch.mjs` 在共享选区函数内保留最新 `source.kind=user` 原事件，不把后续 runtime-context／skill-catalog 当成人工输入；遵守原有 tail 预算，只在其两侧选择工具配对完整的连续区间，优先非单检查点区间中的估价较大者。只有旧检查点可选时保留超限恢复与手动压缩能力，普通压力路径仍略过它。压力、超限／本地预算恢复和手动压缩共用人工输入保留边界；长 turn 后续工具历史仍可压缩，不复制、重排或补造人工消息。选区估价不替代 adapter 的真实 fit 门槛，后半区摘要可能损失前缀缓存；摘要事务、取消与 Session 格式仍归官方引擎。升级官方依赖时复查并在等价上游修复后撤除相应补丁。早期回归与实际证据见夜间跟踪（历史文件，见 Git 历史：`docs/reconstruction/overnight-acceptance.zh-CN.md`）。

2026-10-28 用户批准锁定 SDK 的请求预算与恢复合同修复：`runtime/harness/sdk-budget-contract.mjs` 在内存中对精确版本及 SHA 校验后的原生模块实施兼容变换。Pi adapter 持有同一请求的最终规范化投影、拟发送预算（fit）与派发；LLM 服务只以既有 `requestId` 关联一次性的进程内 fit 和原请求重测闭包。`tokenMeter` 的服务用量锚及压力估计保持原职责，不强行与最终投影估价写成同一数字，也不重写历史 usage。`LOCAL_OUTPUT_BUDGET_EXHAUSTED` 在 HTTP 前拒绝没有输出空间的请求；`OUTPUT_TRUNCATED` 表示原始 length 的实际输出小于本请求 clamp 前所需上限，不冒称服务端上下文溢出。`compaction-basic` 消费该 fit，沿原安全选区与摘要事务每轮最多尝试恢复一次，只有真实 surface 替换且同路由预算改善后才返回原生 retry；取消、无进展、摘要失败或第二次截断保留明确失败。通用网络重试不接管这两个错误。没有新宿主循环、持久事件、Session v4 版本或工具重放；升级及撤除边界见 `runtime/harness/PROVENANCE.json`。

繁體：最終請求 fit 歸 adapter，暫存關聯歸 LLM 服務，單輪有界壓縮恢復仍歸原生引擎；歷史用量與 Session 格式不變。English: The adapter owns final request fit; the LLM service carries a transient association; native compaction owns the single recovery attempt. Historical usage and Session format are unchanged.

输出用量证据同样由 adapter 在 Pi 公开的结构化 provider-stream 回调处读取：明确报告的输出计数（包含 0）才可参与 length 恢复与依赖零输出的 length 溢出判定；缺字段时保持未知，不用规范化后的默认 0 替代真实回执，不从正文猜 token 数。未知用量的 length 保留原 `max-tokens` 终态；显式服务错误仍由原分类处理。此观察不改变 usage、原始停止原因或持久化字段。

协议的最小输出也属于 adapter fit：Responses 启用 `max_output_tokens` 时最小值为 16，用户显式上限小于该值以 `INVALID_OUTPUT_BUDGET` 在 HTTP 前拒绝，不抬高用户上限，不摘要或网络重试；可用上下文小于最小输出则走有界的本地预算恢复。恢复重测须满足同一最小值，且可用空间和有效输出均达到它。显式 `supportsMaxOutputTokens=false` 继续表示该连接不发送上限，不把它冒称成服务端强制预算。[官方 Responses 参数约束](https://developers.openai.com/api/reference/ruby/resources/responses/methods/create)。

2026-10-28 真实回归补充：摘要自身也必须消费 adapter 最终 fit，完整摘要输出空间不足时由 LLM 服务在 HTTP 前以 `COMPACTION_OUTPUT_BUDGET_EXHAUSTED` 拒绝。原生压缩事务持有缩区：按工具配对边界有限地几何缩短选区，同步重建摘要输入、计量及 shadow 集合，未摘要的尾段仍为原 active surface 事件；不以“只裁输入、仍替换整段”丢弃事实。本地准备不增加摘要 HTTP 重试，最终候选复用已绑定连接快照及配置，只发一次摘要；实际 length、取消或未找到可用选区不提交检查点。候选搜索不是最长或穷尽保证，普通压力的旧单检查点保护覆盖缩区后的实际输入。没有新宿主循环、持久字段或 Session 迁移。

同日工具状态展示补充：原生附件存储仍持有图片对象的读取与校验，driver 只将已验证图片转换为 ACP 展示块，compat 消费真实工具终态。可选预览读取失败只降级图片展示，不丢弃完成通知或更改工具事实。旧记录只修复回放投影，不改写持久回执或重放工具。图片 I/O 后统一重新读取当前历史与实时高水位，再同步重置并发布回放，避免旧图读取期间的新消息丢失。

**繁體補充**：上下文計量及壓縮由 Harness 持有，CodeBuddy 只投影現有通知。摘要不是無損記憶；反覆壓縮另驗。MCP 圖片優先交實際執行模型，缺能力時輔助視覺只觀察，保留原始回執且不重放動作。

**English addition:** Harness owns context metering and compaction transactions; CodeBuddy only projects existing notifications. Summaries are not lossless memory, so repeated compaction requires independent acceptance. MCP images use the executing model's native capability first, then a tool-free visual observer when configured. Original receipts remain authoritative; observation failures never replay actions.

**繁體補丁界線**：薄子類只延後普通壓力下的單一既有 checkpoint；不另選範圍，不攔截手動或超限恢復，官方修復後撤除。 **English patch boundary:** the thin subclass defers only an upstream-selected singleton checkpoint under normal pressure. Manual and overflow recovery remain unchanged; remove this guard after an upstream fix.

本日追加的远程 MCP 复用授权：长期组合、作用域租约、修订保留和回收由官方 `agent-preset-registry` / `dsh-scope` 持有；CodeBuddy 仅按完整配置选择组合、投影状态和维持每会话权限/Apps 适配。stdio 保留工作目录与会话边界。详见复用验收（历史文件，见 Git 历史：`docs/reconstruction/2026-10-14-mcp-reuse.zh-CN.md`）。

**繁體補充**：遠端 MCP 長期組合、作用域租約及修訂回收由 Harness 持有；CodeBuddy 選擇設定組合並維持每會話權限與 Apps 適配。stdio 保留工作目錄與會話邊界。

**English addition:** Harness owns standing remote MCP compositions, scope leases and revision retention/collection. CodeBuddy selects the configuration and retains per-session permissions and Apps adaptation. Stdio retains its workspace/session boundary.

适用范围仅为 `D:\CodeBuddy-v1` 新版运行时。用户基于普通问候正常结束却被新版门禁标为中断的真实会话，批准将执行、调度及完成生命周期交官方 Harness，CodeBuddy 保留必要适配，并允许前端为原生后端调整。此修订覆盖本目录旧表中关于新版自造计划/调度/完成门禁的职责，不改写原 Rust 产品或旧历史事实。

官方 Session Controller / AgentLoop / subagent 负责执行；goal/tool-goal/goal-round-driver 负责目标、自动续轮、CAS 与进程内激活；todo/write 仅为当前轮清单，turn/start 清空。CodeBuddy 的 codepro 只投影原生状态、实际工具回执及 UI 控制引用，不再注入 codebuddy_task，也不要求模型提交第二套计划或证据 ID。harness_turn 仅表示一轮结束；harness_goal 仅表示原生目标已完成；两者都不等于独立测试通过。原工具效果、未知副作用及旧事件前缀保留，恢复不自动重放。

**繁體修訂摘要**：此修訂僅適用新版執行時。官方 Harness 擁有執行、排程、目標與續輪；CodeBuddy 只做投影及必要權限/設定適配。原生完成不替代真實測試證據，舊歷史及未知效果保留。

**English revision summary:** This revision applies only to the new Harness runtime. Official Harness owns execution, scheduling, goals and continuation; CodeBuddy adapts presentation, permissions and settings. Native completion is distinct from independently verified tests. Historical events and uncertain effects remain intact.

实施、替代方案、锁定版本/许可证与验证边界：简体中文（历史文件，见 Git 历史：`docs/reconstruction/2026-10-14-harness-authority.zh-CN.md`） · 繁體中文（历史文件，见 Git 历史：`docs/reconstruction/2026-10-14-harness-authority.zh-TW.md`） · English（历史文件，见 Git 历史：`docs/reconstruction/2026-10-14-harness-authority.en.md`）。当前仅自动夹具已验，最终产品证据单独记录，不由权威地图宣布产品通过。

## 2026-10-12 已批准：常用只读查询与每轮时间

新版接线：runtime store 仍持有查询设置；独立 commonqueries MCP 每次消费宿主生成的请求元数据，不持有第二份设置。Harness 主导调用、审批及完成，原 Rust 查询实现只提供结构化工具回执。繁體：設定由 runtime store 持有，每次經宿主 MCP 中繼資料傳入，無設定副本。 English: the runtime store owns query settings; host MCP metadata carries them per call, with no mirrored state. 详见接线边界与验收（历史文件，见 Git 历史：`docs/reconstruction/2026-10-15-common-queries.zh-CN.md`）。

用户批准 COMMON_QUERY_TOOLS_PLAN 三语方案的开发与测试。现有平台工具注册与执行边界负责 `time_now`、`location_resolve`、`weather_get` 的结构化回执；时钟来源是执行主机，指定时区只影响展示，不作为实际地点证据。城市由用户参数或设置中的默认查询城市提供，地理编码返回候选，模型负责追问歧义。天气与数据时间来自供应商；宿主标记缓存、过期、限流及缺值，查询时间不提升为观测时间。

沿现有配置 owner 保存常用查询设置，工具每次调用读取；联网关闭在命中缓存之前检查。普通聊天沿原意图分类及执行器，只开放本轮已启用的常用查询工具；明确禁止工具时保留空工具面，原权限拒绝优先。时间上下文由现有 MOIM 请求投影刷新，不写入历史或恢复摘要；保留缓存检测需要的结构。无新增任务终态、完成裁决者或回执库。实施及平台验收结果见三语实施记录。

## 2026-10-05 已批准：Mac worker 强制停止的既有 owner 接线

用户在 MACOS_PARITY 三语方案与批准问题后回复“继续”。`SystemProcessGroupOwner` 仍是 OS 进程组操作和退出观测的唯一 owner；`WorkerRegistry` 在 worker generation 内保留 PID 与 `SessionProcessOwner` 的同一引用，scheduler tracker 负责注册／消费，lifecycle 负责停止流程。强制清理取快照和关闭注册原子完成；终止与退出确认在锁外；未确认对象保留以供重试，直到生命周期确认成功后清除。新 generation 拒绝旧 handle，冲突 owner 不覆盖现有记录。仅运行时引用，不增加 ACP 或持久化格式，不授予重启后的 PID 回收权限。Windows 无 owner 的既有终止入口保留；Mac 缺 owner 保持未确认。`SessionProcessOwner::is_empty` 缺省报不支持确认，不把未知退出状态转成成功。


本文是 CodePro 跨模块事实所有权地图。它回答的是“谁有权写入和裁决某项事实”，不是当前实现已完全达成的证明。修改相关链路前，应从根目录 `AGENTS.md` 或 `documentation/codebuddy/CURRENT.md` 进入本文，再用当前源码、日志和运行证据核对迁移状态。

> **架构基线冻结声明（2026-09-21）**：本文与 `docs/superpowers/plans/2026-09-20-codepro-dag-runtime-refactor-plan.zh-CN.md` 共同构成冻结的架构基线。实现过程中发现的双写、兼容债务、测试失败和迁移进度写入独立实施记录，不因文件名、类型名或模块拆分变化而修改本文。只有用户目标变化、E2E 推翻核心不变量，或源码约束证明所有权设计无法实现时才修订，并必须留下原因、证据和 revision。

### 2026-10-03 Mac 项目父目录的已批准扩展

用户在可写父目录方案后要求继续实施。新增 `codepro_workspace_binding.v1` 的 `project_container { path }` 变体，由 ACP 宿主在确认创建后记录；父目录不获得项目工具写权限。旧 `root_container` 仍只表示文件系统根，旧 `writable_project` 及租约语义保持不变。旧后端遇到未知变体应拒绝读取，不得降级成可写。

新端点 `_goose/unstable/workspace/project-container/v1/allocate-child` 要求双方 `projectContainers: 1`。Agent 只提出子目录名，宿主签发关联 session/run/sourceMessage 的有时效令牌，前端选择并确认准确路径；Mac 用已持有的父目录 fd 创建直接子目录，冲突拒绝，不自动换名。共用既有分配令牌、租约归属、幂等收据和失败回滚。宿主持久化容器后，由既有 session/load 消耗同会话子目录租约并提交 writable_project；前端沿既有回调继续原消息/run，不创建新会话。

重启后仅恢复容器状态，不恢复创建令牌；继续创建须新请求、新令牌和重新确认。关闭/归档/删除会话撤销令牌及收据。文件清理权限不由创建权限派生。Mac 新通知 `codepro.needs_project_workspace_v1` 与旧通知区分，避免旧客户端把父目录当根目录或自动执行。实现和验证进度见 MACOS 三语记录。


## 已批准修订（2026-10-04）：项目确认刷新

用户在三语方案后回复“继续”，批准 `_goose/unstable/workspace/confirmation/v1/refresh`，双方协商 `workspaceConfirmationRefresh: 1`。ACP 宿主在既有会话生命周期屏障内，读取既有 RunBinding、控制面 Projection、原用户消息和宿主工作区通知，验证未终结运行及受限绑定；只通过现有 capability registry 取得有效确认。重复调用复用同一有效令牌；已分配租约、已绑定、已关闭／归档、终态或身份不匹配均拒绝。刷新不调用模型、不创建目录、不绑定租约、不执行原任务，不新增持久化事实或权限 writer。前端重新展示路径，经明确确认后使用既有分配、绑定、结构化续行。旧客户端不调用；旧后端由新客户端提示升级。

修订原因：bundle16 的自然语言重发曾改变 run 身份，bundle17 的结构化续行虽保留身份，但绑定后会执行任务，不适合作为只刷新确认的 UI 入口。基于 `00a6656` 与现有未提交合并；实施与验证见 MACOS 三语记录。

## 已批准修订（2026-10-05）：Mac 清理分阶段适配

用户在 MACOS_CLEANUP_DESIGN 三语具体方案及批准问题后要求继续开发以对齐 Windows。批准范围为沿用既有清理语义，抽取共用策略，并分阶段验证 Mac 只读审核、原生对象操作及恢复；不由项目创建令牌派生清理权限。ACP 宿主、cleanup registry/journal 与 UI 投影的 owner 不变。

当前阶段只加入内部只读 Inspection：复用保守目标范围及项目排除，用持有的目录链/文件描述符读取摘要并检测源替换、祖先变化、内容/硬链接变化。它不签发权限、不开放 Mac 清理 RPC、不修改目标、隔离或恢复日志；Windows 日志格式和原生操作保持既有语义。隔离/恢复/永久删除须先通过方案中的精确对象及故障恢复门禁，再接通产品；通过只读审核不授权后续按路径 rename/unlink。具体实现与未完成项记在 MACOS 三语实施记录，候选 FSRef 不视为已经证明满足合同。

### 2026-10-10 本地融合验收中的失败计划归档（用户批准）

Tester 失败经原计划修订边界保存原快照；当前图由独立复测承担原验证责任，旧失败状态与原工具回执留在历史中，不改写为成功。宿主 TaskInput 仅为 RecoveryEvidence 解析同一 DAG 已安装旧版本的精确节点、合同及失败证据，并核对原 run / task 身份；普通执行依赖仍只引用当前图。归档不改变授权、未结副作用、完成证据或重试上限的原 owner。缺历史身份的旧数据保持原行为，不猜测补造。实施与验收结果见 MERGE_LOCAL_REPAIR_20261010 三语记录。

## 使用规则

### 2026-10-09 停止执行与受阻交接修复边界

用户基于 `20261009_12` 授权计划与实施，起点 `08a440604 + 保留 dirty`。ACP Stop 只停止本次 prompt：由 ACP 原执行入口确认当前 prompt 已实际 register/resume 的 durable run，先经原 runtime 提交 PauseRun，再取消本次 token；临时分类、问答或提示请求引用历史 run ID 不构成执行绑定。该请求内标志不持久化、不裁决业务成果。明确取消业务仍走原 Cancel/EmergencyStop；已 Failed/Cancelled 的同目标续作建立带原始要求版本的新 run，不复活旧 run，不继承授权。模型仅分类需求是否变化，不再承担终态能否原地恢复的裁决。

重复相同完成缺口复用既有 Paused 后无工具答复，不提前退出丢弃交接。已经接受的新输入先被消费；取消与真正失败仍优先。要求修订的 continuation_source 由已提交要求关系保留，模型不填写任意来源。无正式 answer phase 的旧记录，UI 保留最后工具后的全部公开正文，不能用最后一条宿主提示吞掉此前交付说明。以上不把模型正文、可运行成品或部分测试通过提升为 Completed，也不把平台证据缺口提升为业务整体失败。实施与验证状态以实施记录为准。

2026-10-10 补充授权：用户批准续作引用原文件回执。原 ACP 绑定 owner 验证会话/工作区，runtime 验证原终态与要求版本，ToolAuditStore 验证原调用身份与回执；ToolTaskProgress 沿原 source 引用当前版本一致的文件事实。可选 continuation 不伪造 delegation，旧记录不补造来源；不转移权限、动作预算或成功 shell/外部证据。已认证原 scope 的未结动作、原 runtime 未确认效果和原审计缺终止回执，一并进入原完成检查的临时可重建投影；原 owner 对账后重建消除缺口，不写第二账本、不清除或遮蔽旧 Unknown。平台来源不可用不是业务效果失败。此批准扩展的是证据可寻址范围，不改变原事实裁决 owner。

### 2026-10-09 超时清理回执与终态后的流式交接

用户批准基于综合题 `20261009_1` 修复，起点 `4c984d799 + 保留 dirty`。进程终止、命令结果和业务副作用保持独立。工具执行边界在原超时/取消 ErrorData 的可选 `codepro_bounded_execution` v1 中保留同一次 operation 在清理窗口返回的原结果；审计仍记录 TimedOut/Cancelled，不写 Success。原任务投影只在 Platform `developer::shell`、原回执明确确认终止且输出管道收集未超时的条件下消除执行终止未知；部分文件变更保留，不进入成功写入或通过验证集合，不证明远端副作用成功。缺回执、无身份的旧 Unknown 不迁移、不追猜 PID；任意 Shell 的远端效果不可绕过保证不在本修复能力范围内。

`report_blocked.summary` 是模型提出的交接材料，不再直接充当已结束的用户回答。原 runtime 先提交 Paused，执行器将已提交状态及原未结动作投影给主模型，关闭执行派发，沿现有消息增量通道生成正式回答。最后才发 TurnTerminal，不再重放原 summary；并发取消/失败不被暂停覆盖。此投影仅在当前请求装配，不新增生命周期或持久状态；正文仍由模型负责，不以关键词或第二模型判决。旧会话原样回放，旧消费者忽略新的可选错误详情；实施、兼容与 E2E 结果见实施记录，不由本文宣称通过。

补充授权：回放反例发现原 `ToolResponse` 错误序列化仅存字符串，无法保留清理回执或原审计。用户批准在原记录的 `toolResult` 增加可选 `errorData`，由 `goose-provider-types/conversation/tool_result_serde.rs` 无损序列化原执行错误，SessionManager 沿原消息存储；工具事实消费者恢复原数据，不新增 owner。原 `status/error` 字段不变，旧读取器可忽略新增字段；缺失或损坏的可选字段退回原错误文字，不从文字补造事实。旧记录不迁移。回滚到旧 writer 后重新保存可能丢失可选数据，不宣称旧版具有新版恢复能力。

### 2026-10-09 委派文件事实的带来源引用

用户批准父任务消费子任务原始文件证据，起点 `ab8338527 + dirty`，原因是 R02 子任务已有写入回执而父 scope 过滤后无法引用，导致无业务意义的重写。原委派事件与 SessionManager 负责 run/task/parent/child 身份；原 ToolAuditStore 核验原始 started/completed、请求和参数摘要。父 ActionFacts 只投影已核验的文件写入，现有证据条目增加可选 `source`（子会话、子任务、原 scope 摘要和委派 EvidenceRef），不将子回执改为父回执，不新增账本。

当前文件版本仍现场核验；子运行状态、未结效果、显式接手仍归原 runtime/plan。`task_scope_digest` 仅绑定 run/task 身份，不是完整权限或工作区能力摘要；原授权结果来自原执行边界，不在引用时重新推断。导入文件不改变子状态，也不增加父执行预算、成功计数或提供外发/命令验证证据。普通任务和其他父的委派不导入；旧审计、委派容器或子会话不可读只使对应引用不可用，不能让其他完整引用失效。来源查询只读，不恢复或截断原日志；最终未结审计核验仍覆盖全 run 的任务。旧证据不推断来源、不迁移。来源字段只扩展当前写出的证据快照，原回执/事件格式不变；旧消费者可忽略该可选字段，但不保证旧执行器具备子证据重建能力。实现与 E2E 状态仍见实施记录，本文不代表验收通过。

### 2026-10-09 审计查找索引（不新增结果 owner）

用户批准由原审计模块维护可重建的位置索引，起点 `7ceeae2c9 + dirty`。`ToolAuditStore` 仍唯一写入/校验 started/completed 原回执；新增旁路文件 `tool-audit-locations-v1.json` 仅保存会话目录内容指纹及其中出现的 task scope 摘要，不保存执行结果或完成资格。Completion 仍读取原回执和原 effect ledger。

查询枚举会话目录与记录元数据（文件名、长度、修改时间），对照派生索引；仅未变化且不包含目标 scope 的会话免读记录正文。命中的会话始终重读并校验原回执；未索引或发生变化的会话先重建。索引版本无效、损坏或丢失时回读源数据，写索引失败只影响下次查找性能，不使任务失败或变为成功。索引以临时文件原子替换；并发更新丢失只导致后续重建，不能覆盖原事实。

原审计格式不变，旧版忽略这个旁路文件，旧版写入的记录仍因目录内容变化被发现；不迁移、删除或重写历史回执。该优化依赖宿主既有的不可原地改写回执约定，元数据也检测通常的外部修改，但不宣称能防止具备文件写权限者同时伪造源文件、时间戳与索引。它是可失效的查找优化，不是新的权限边界。实施及真实性能验收见现有实施记录。

### 2026-10-08 撤回普通多轮入口重构

用户明确要求恢复删除分类器前的多轮入口，只处理分类器超时。TaskEntry 按需登记、自动关联、完成门槛迁移及 answered 新终态全部撤回；原 resolve_codepro_run_input、conversation_only 和既有完成核验恢复。只读正文修复、子 Agent 和独立 UI 修复保留。实验会话不迁移、不将 answered 当 completed；实验记录仅作为失败证据保存。具体备份、差异与验收见实施记录。

### 2026-10-08 只读回答与查证事实分离

用户确认“调整职责，边调边确认”。源码起点 `63a6d5a38 + dirty`，失败样本 `20261008_8`：普通方案咨询被只读工具记录门槛强制重试并吞掉两次正文。原记录列表包含失败动作，既不能证明查证成功，也不代表用户每次回答都需要新资料。

本项修订 9/30 “只读有证据才流式”的限制：只读是当前动作能力边界，不是工具调用义务。原执行器沿 Message/SessionManager/ACP 发布和保存模型公开回答，零工具记录不再单独触发重试或替换正文；收尾和结构化输出不通过固定项目报告模板产生“已核实”判断。工具回执继续由工具边界产生并保留失败事实，活动展示不能替代验收证据。

Main Agent 决定如何回答、是否需要查资料，并对缺失资料作说明；宿主不保证自由文本的每项主张正确。明确结构化验收义务、权限、真实副作用和 Unknown 仍由原 owner 校验。只读回合 finished 表示本次响应结束，不写入业务 Completed。无新增 owner、状态机、持久字段或自然语言分类器，旧会话不迁移；实现与验收进度见现有实施记录。

### 2026-10-08 未完成委派的显式接手（计划审计扩展）

源码起点 `63a6d5a38`。子 Agent E2E Case3 发现预算退出被 String 包装丢失，而当前完成检查又要求当前图所有节点成功。用户明确批准“接手／替换，保留原事实”。新增入口只提出一次带 `reassigned_to` 的既有计划修订：Main Agent 选择是否接手；Summon 核对 SessionManager 的父子关系和已提交委派证据的 run/task/parent/child 身份；原 runtime 在同一运行锁内检查效果、回执与并发版本，原 plan reducer 校验已停止的部分结果节点及拓扑，再提交修订。它不是新的任务终态或第二份账本。

原 Paused/outcome/evidence 留在 RunProjection 历史，当前图不再要求该次委派自身成功；剩余责任绑定当前主任务，由模型决定自己补做还是再次委派。用户要求不变，Completion 继续消费原 owner，包括全部历史任务的未结回执，不把接手当完成。旧证据缺身份不猜测迁移。审计字段可选，新版读取旧历史保持原样；含新字段的事件不保证旧版 strict reader 能读，回滚不得把新运行数据交给旧版写入。实施及产品验收状态见 10/8 子 Agent 计划，不由本文宣称通过。

ACP 的可选 `inCurrentPlan` 只投影原 TaskGraph 的成员资格；UI 据此区分当前进度和历史详情，不能改变旧任务状态。旧快照无此字段沿用旧展示，不猜测哪些任务已转交。执行器遇到旧 max_turns 上限或撤回工具进入限额交接时，通过原消息通道记录 `codepro.execution_limit_reached`；子 runner 消费此事实，不从总结文案判断是否耗尽。

### 2026-10-07 工作过程与正式回答分离（展示约定修订）

用户明确要求执行时实时展示、正式回答开始时整体折叠此前过程，并授权按公开协议比较后实施。源码起点 `8f1b1ae0757ce4603d7660a7004795b9525654f7`，计划见 `docs/superpowers/plans/2026-10-07-process-final-answer-repair.zh-CN.md`。这不是产品 E2E 通过声明。

原 `propose_coverage` 提案在工具回执返回前调用同一个完成核验入口；拒绝保留为该工具的错误回执，接受仍由原 runtime 提交完成。之后只有回答生成，不再开放执行派发；新输入不因此获得授权，也不作为已完成任务的暗中续执行。可选 summary 是提案说明，不是证据。未使用该提案的旧客户端仍保留既有出口，不推断旧文本用途。

为表达回答开始，9/30 的“仅 Message 与 TurnTerminal”展示约定增加现有 ProgressMessage data 内的可选 `codepro_response_phase` 标记。执行器是该展示标记的 writer，SessionManager 保存，ACP 传输/回放，UI 消费；它不写入控制面、不证明业务成功，不是新的任务状态。旧历史缺失时不补猜。TurnTerminal 仍只投影原 runtime 的事实，正文发送结束后才发布，不能提前 seal 截断正文。此修订不改变权限、观察、Effect、Unknown 或完成资格的 owner。

10/7 后续缺材料 E2E（`20261007_2` / `tser5vss`）证实交接正文、宿主包装、空终态兜底重复。用户授权继续修复结束判定和内部对话割裂，起点 `cb5914e0d`：`report_blocked` 的原交接正文由既有 TurnTerminal 同一消息携带，先由原 runtime 记录 Paused，再发布回答边界与交接消息；不再先发独立交接、后发空终态。不覆盖并发 Cancelled/Failed，不清除 Unknown，不将暂停解释为业务完成。旧历史不迁移。旧兼容结束出口的核验拒绝不再伪装成 user 消息：执行器只在进展指纹仍匹配时将原核验结果作为本次模型请求的事实上下文，指纹变化后不复用旧缺口；上下文明示为上次检查，不将该指纹提升为全部事实的版本。工具提案的拒绝仍是原工具回执。此处修订传播与展示方式，不新增事实 owner；实施和产品验收状态见现有实施记录。

### 2026-09-30 公开正文与完成核验分离（展示约定修订）

用户在对照公开协议及 WorkBuddy 分享材料后选择体验优先，并明确批准实施。修订原因是 9/30 网页会话已有上游 Text 分片，却被宿主缓冲到结尾才展示；下面 9/28 约定中“Main Agent 普通文本分片仍先缓冲”对普通公开正文不再适用。源码起点为 `4e6b3ae1f`，实现及验收状态见 `docs/superpowers/reports/2026-09-30-codepro-ux-repair-progress.zh-CN.md`，不是产品验收通过声明。

模型仍是公开正文作者。Agent 保留原 audience/visibility 边界，沿现有 Message/ACP 发送普通正文增量；没有 provider message ID 时由宿主分配当前响应的展示 ID。SessionManager 仍唯一保存会话，显示过的正文在响应结束、取消或 provider 流错误边界保存，不因完成提案被拒绝改为仅模型可见。这里不承诺进程崩溃前逐 token 落盘，也不修改旧历史。

完成提案、证据、权限和终态仍由原控制面负责；正文生成结束不能提交 Completed。核验拒绝时保留模型原文，另发明确的未通过说明；继续执行或交接仍走既有路径。核验通过不重放已经流式发送的同一正文；宿主依原事实替换出的核验说明使用独立消息。只读有证据的普通回答沿原消息路径流式；finalize、结构化 final-output、simple-change 和 exact-reply 等特殊出口不在此约定中强行放开。

ACP 和 UI 仅消费消息与原 TurnTerminal，不新增持久协议、完成 owner、正文分类器或状态机。取消后 ACP 不再转发正文，但为原 Agent 的保存和取消处理保留有界收尾消费；收尾超时只能记录历史可能不完整，不能宣称保存成功。本文修订的是展示与保存语义，不授予任何执行权限，也不把模型文字变为业务事实。

### 2026-09-28 高级模型路由停用保留组合

用户明确批准将“关闭并保存清空组合”改为“停用但保留组合”。`GOOSE_CODEPRO_MODEL_ROUTING` 仍是唯一配置来源，ACP 专用配置接口负责结构校验与持久化；前端只编辑草稿并显式保存，不新增偏好存储或状态机。`advancedRoutingEnabled` 决定是否使用 `routes`，不决定是否记住它们。`ModelRouterConfig` 只在启用时将角色选择转换为执行配置；停用时忽略保留组合及其并发数，主 Agent 沿用会话模型、其他角色沿用既有默认路由。

停用时允许保留完整的厂商/模型对（可以只有部分角色），仍拒绝重复角色、空标识和未知字段，但不联系厂商检查可用性；再次启用必须具备原有必需角色并通过既有实时模型校验。厂商删除/模型移除导致自动停用、以及用户切换普通默认模型时，也只停用而不清空角色选择。保留旧标识不恢复厂商、凭据或执行权限。

这是现有版本 1 配置形状的语义扩展，旧的空配置和四角色配置继续可读；旧后端不能读取含非空 `routes` 的停用配置，新前端必须配套新后端。降级前需备份组合并将停用配置的 `routes` 显式置空，不能把拒绝读取解释为默认配置或静默清空。具体实现与验收状态见 `docs/superpowers/reports/2026-09-28-main-agent-model-routing.zh-CN.md`；源码身份为 `18753e430` 加本批未提交改动。

### 2026-09-28 输入关系与计划归属的有限扩展

用户明确批准将普通追问边界纳入原方案并实现计划关联。普通下一轮沿用 `resolve_codepro_run_input` 的一次语义判断，增加 `question`：只回答上下文/常识问题，不注册、恢复、取消或终结旧运行，不提交要求或清单。要求项目事实检查的请求不属于此无工具分支；执行中 steer 仍由现有 Main Agent 接收解释，没有新增分类请求或旁路并发问答。

ACP 在已接受执行的原始用户消息上保存 `taskRunId`，统一执行的既有 `codepro_unified_turn.v1` 同时保留 `run_id`，用于压缩后的来源恢复。消费者必须重新校验原 `RunBinding` 的 session/workspace 与 runtime；Todo 不得反向选择任务。无关联历史沿用既有拒绝歧义行为，不按文件时间猜归属。这里只新增关联记录，不改变控制面生命周期或权限。

CodePro 清单使用同一会话数据库的 `todo.v1`，键为宿主运行 ID 与要求版本，binding 额外含 session ID；模型只提交 `content`，宿主工具上下文绑定来源与 request ID。SessionManager 事务只更新这一命名空间，选中版本与写入版本不符时拒绝该次清单写入。同一运行/要求版本继续时复用；新运行隔离；要求修订保留旧版本供同任务核对，不把旧勾选当作新版当前计划。`todo.v0` 原样保留，不迁移或猜测绑定；非 CodePro 的旧 Todo 行为不变。

模型上下文和 UI 消费同一绑定清单。旧 Todo 调用只从 provider 输入投影移除，不从持久会话删除；未绑定历史仍可在聊天记录查看。UI 通过原进度消息通道的 `codepro_plan_context` 展示投影和成功工具回执更新卡片，重放末尾从持久状态恢复；动效需匹配实际活动运行，不按最新用户消息推断。清单没有新增状态机，也不决定完成或授权。

公开进度允许可选 `stage`（至多 100 字）作当前阶段标题；异常可选标题降级，不阻断有效正文。标题与经过校验的回执沿现有工具通道保存，UI 只展示，不当执行证据；不增加标题润色请求。过程计时只表示当前提示持续时间，不表示网络已收到分片或工作完成。实施与未验收边界见复盘第 22 节。

### 2026-09-28 执行中插话的有限修正

用户批准去掉“插话即要求修订”，复用 Main Agent 语义理解和既有合同提交，不增加分类请求或计划状态机。执行器接收的原始插话仍由 `SessionManager` 保存；接收本身不提交要求、不清除完成覆盖、不授予权限。当前执行内的来源索引仅供 `codepro__task_contract inspect/revise` 使用：Main Agent 判断确属要求变化后提出修订，宿主核对该输入来自当前执行或已有合同，再由原控制面提交版本。普通提问通过公开说明回答，不因传输标记自动成为要求。

索引不另建持久存储，不从整个会话历史反推运行归属；已提交要求按原协议保存，未提交插话在执行结束后只保留原消息历史，不自动迁移。`inspect` 的补充 `followup_inputs` 是原始输入，不是已接受要求或授权。修订须单独提交，混有其他调用的整批不执行，以保留修订后的原有授权校验。停止/授权入口和完成门槛不变；普通下一轮续接分类、历史插话恢复和 Todo 归属不在本次扩展内。依据及验证边界见 9/27 全链路复盘第 21 节。

### 2026-09-28 消息与清单展示修复

用户批准按 9/27 全链路复盘逐步修复。Main Agent 普通文本分片仍先缓冲；同次响应出现真实工具请求时，将之前的公开说明按原消息通道发送并保存，不再丢弃。无工具最终答复仍走原完成门槛，特殊只读/simple-change/exact-reply 出口不放宽。没有新增消息协议或完成权威，普通说明和 `publish_progress` 都不能充当执行证据。

Todo 的既有 `content` 文本补充 `[-]` 进行中展示约定，兼容原 `[ ]`/`[x]`；唯一作者仍是模型，原请求/成功回执和 `todo.v0` 仍是存储来源。UI 只对当前执行轮次最新成功计划中的显式进行中项显示动效，停止/等待/历史不转动，不从待办顺序推执行事实。清单不是控制面的任务状态，不改变权限、恢复或终态。实施与未验收边界继续记在 `docs/superpowers/reports/2026-09-27-codepro-end-to-end-retrospective.zh-CN.md` 第 17 节。

### 2026-09-27 用户旅程与进程归属有限扩展

用户在 1504 E2E 对照分析后批准实施。新增 `developer::shell` 可选 `process_action=start/status/stop`、`process_handle`、`port`，仍经过原 shell 权限和审计入口；有任务 scope 时仅全访问 Main Agent 可保留长进程，受限 worker 不获得后台权限。工具复用 `SystemProcessGroupOwner` 作为进程组生存与终止的唯一 owner，工作目录、session、原命令与随机 handle 绑定；Windows 端口归属由 OS Job 成员核对。`managed_process.schema_version=1` 回执随原会话工具结果持久化，活句柄只在当前后端有效，重启后拒绝拿旧 PID 替代。运行/端口归属不是网页或业务就绪证明。旧无句柄 unknown 不回填、不根据 HTTP 200 或用户回答消除；仅同 owner 对同 handle 的进程组退出回执可结清该组此前不确定的 stop。

`codepro__task_contract report_blocked` 是 Main Agent 提出的用户可读受阻交接，不是 Completed 或授权。宿主复用原 Pause/终态路径提交暂停，原 unknown 与未完成要求保留。正常预算 Finalize 保留一次无执行工具的交接机会；自然语言不反向改变控制事实。相关实施及未验收边界见 `docs/superpowers/reports/2026-09-27-codepro-1504-journey-repair.zh-CN.md`。

展示侧仍从原 todo/工具回执消费计划和修改记录；工具输入预览只按 call ID 展示，不能作为执行或文件已写入的证据。

### 2026-09-25 公开进度有限扩展

用户批准统一对话体验实施，并要求直接完成到 E2E-ready。本次增加展示专用 `codepro__publish_progress` v1：Main Agent 是公开说明的作者，宿主仅校验结构与长度并写入现有会话请求/回执，桌面按同一 call ID 消费成功回执后显示正文。它不产生授权、要求修订、执行证据、失败计数重置或终态。旧会话无此请求时保持原呈现；失败请求保留错误，不当作成功说明。没有新增状态库或控制事实 owner。原因及迁移边界见 `docs/superpowers/reports/2026-09-25-codepro-conversation-experience-implementation.zh-CN.md`。

1. 每项事实只有一个业务裁决者；其他模块只能校验边界、执行动作或建立展示投影。
2. 原始输入、候选解释、已验证合同、运行事件、证据和报告是不同对象，不能相互冒充。
3. 新增跨层字段时同时写清 owner、唯一 writer、consumer、持久化位置、版本及失效规则。缺少任一项时，该字段不能成为新的硬门禁。
4. 子目录 `AGENTS.md` 可以细化局部实现方式；与仓库级协作规则冲突时以更深目录为准。若局部规则改变本表的事实所有权，必须连同本文和跨层协议一起修改。
5. 表中的“迁移断点”是当前需要核对的已知双轨位置，不应被当作长期允许的第二权威。

## 权威来源与消费边界

| 事实 | 权威 owner 与唯一 writer | 持久化或版本 | 合法 consumer | 禁止的第二裁决 |
| --- | --- | --- | --- | --- |
| 原始用户输入与会话历史 | `crates/goose/src/session/` 的 `SessionManager` 及会话写入入口 | 会话消息 ID、顺序和持久化记录 | 路由、Planner、恢复、报告引用原文 | 任何下游改写原文来证明不同目标或授权 |
| 入口模式与初始安全路由 | `agents/codepro_intent.rs` 生成；`agents/codepro_routing_evidence.rs::CodeProRoutingEvidence` 提交当前消息进入普通回答、CodePro 或拒绝/澄清等入口决定 | `schema_version`、来源消息、build provenance | ACP 分流、执行入口、诊断 UI | 把入口 intent 枚举当成运行中每一步业务动作，或由 Planner、报告、UI 再从自然语言重分类 |
| 运行中的语义决策 | 目标 owner 是 Main Agent；它基于已提交 Observation 提出版本化 `AgentDecision`，决定 `Respond/Act/Delegate/RevisePlan/AskUser/ProposeFinish/Stop`。当前 Coordinator 仅是旧 DAG 管理协议，不代表该目标已落地 | requirement/plan revision、decision ID、引用的 evidence IDs | Action binder、Planner/Worker 委派、完成评估 | 入口路由、Scheduler 或字符串规则替模型决定具体技术下一步 |
| 用户要求的版本化解释 | 原始用户输入始终保留；Main Agent/Planner 只提出 `UserRequirement` 候选，用户修正可覆盖；目标唯一提交者是宿主 `RequirementReducer/Registry`，负责来源绑定、revision 和授权边界，不负责发明语义。该提交组件尚未落地 | 来源消息、requirement ID、解释 revision、不确定项、用户修正、状态 | Main Agent 决策、计划提案、完成语义评估 | 把模型候选、Planner JSON、TaskDAG 或报告文字直接当作已提交用户目标 |
| 计划拓扑 | 目标 owner 是宿主校验并提交的 `PlanGraph`；Main Agent/Planner 只提出语义候选。当前 `TaskDAG` 仍同时承载拓扑和运行字段，是待拆分的过渡控制源 | `plan_revision`、修订审计、task/edge identity；task 状态变化不得产生新 revision，只有显式 `RevisePlan` 可替换拓扑 | Scheduler、恢复、TaskInput 绑定、验收映射 | 把完成节点从当前图删掉、用 retry/resume 冒充 replan，或让兼容 DAG 静默改图 |
| 任务执行合同 | 宿主校验后的 `TaskContract`；模型可提出目标、输入、行为和验证建议，宿主只做结构、安全和引用校验。当前 scope 字段仍混有权限兼容语义，属于迁移债务 | task/contract revision、requirement 来源、input/evidence 类型 | Worker 输入、验证策略、完成义务 | 从任务文案补造合同，或把合同目标等同于权限授予 |
| 动作授权与 CapabilitySet | 目标 owner 是宿主 Authorization/Execution Policy；根据原始用户授权、系统策略、工具策略、工作区和当前 Action 生成最小 `CapabilitySet`。当前工具权限仍分散在角色、TaskContract 和工具层，尚未统一 | authorization revision、action/attempt ID、scope、有效期、撤回/失效原因 | Action dispatcher、工具边界、审计与恢复 | PlanGraph、Planner、AgentRole 或 `RevisePlan` 扩大权限；旧 capability 跨授权 revision 复用 |
| 任务间结构化输入 | 正式 `InputEdge` / `TaskInputRef` 声明来源关系；普通 Dependency 与 `RecoveryEvidence` 等关系分别验证。当前 `TaskDAG.depends_on`、`TaskInputRefV1` 和 `TaskInputEnvelopeV1` 是兼容实现 | run、plan revision、consumer/source task、input kind、producer attempt 与 evidence ref | Scheduler 和对应 Worker | 把失败摘要拼进 description，或由 Worker 根据“参考 task-1”自行找上游事实 |
| 运行与任务生命周期迁移 | `agents/control_plane/reducer.rs` 是唯一业务裁决者：校验 `ControlCommand` 相对当前 Projection 是否允许，并产生事件意图 | command、当前 sequence、plan revision、状态迁移规则 | `RunEngine` | EventStore、Projection、Scheduler、报告或 UI 独立决定状态迁移 |
| 运行事件提交与持久化 | `RunEngine` 负责命令校验、调用 Reducer、物化事件和原子提交；`RunEventStore` 只按 sequence 追加/读取事件，不作业务判断 | append-only event、sequence、command receipt | 恢复、重放、Projection rebuild、审计 | EventStore 根据内容重新解释业务语义，或绕过 Reducer 写入生命周期事件 |
| 运行状态派生视图 | `reporting::RunProjection::rebuild` 从已提交事件确定性重建；它是派生视图，不是 writer | 最后 event sequence、plan revision、task/agent/effect projection | 调度、恢复、收敛、报告、ACP/UI | 直接修改 Projection，或用本地 DAG/UI 状态覆盖已提交事件 |
| 动作尝试与未知结果 | 目标 owner 是 control-plane Action reducer + durable action/effect ledger；统一提交 `Proposed -> Authorized -> Dispatched -> Succeeded/Failed/Unknown/Cancelled`。当前 attempt/effect 记录分散在 Scheduler、Tester、Computer 和 effect ledger，尚未形成通用合同 | operation ID、attempt ID、plan/authorization revision、幂等/可重试属性、工具回执 | 恢复、重试、证据、进度和完成门槛 | 根据自然语言或进程退出猜测是否执行；Unknown 外部副作用自动重放 |
| 模型、动作、replan 与委派预算 | 目标 owner 是宿主 Budget Policy 与 control-plane reducer；模型只能申请额外预算。当前 action budget 仍部分保存在 `TaskDAG`，属于迁移实现 | run/task/action、budget revision、消耗事件、上限和耗尽处置 | Main Agent loop、Scheduler、报告 | 模型自行重置预算，或在压缩/恢复/replan 后丢失已消耗额度 |
| 原始工具执行事实 | 工具边界产生的结构化回执 | tool call/result ID、命令、退出码、时间、作用域、结果未知标记 | evidence normalizer、审计、恢复 | Agent 自述或关键词替代真实回执 |
| 规范化验收与工作区证据 | 最终目标为控制面引用的版本化 evidence；过渡期验证事实由 `TaskDAG::VerificationEvidenceV1` 保存，工作区 delta 只允许宿主在 implementation 完成门槛处根据真实文件观测确定性派生，并随 task evidence bundle 提交 | run/task/plan revision、产物或文件版本、evidence ref、失效状态 | `CompletionRequirements`、Reviewer、terminal report | Worker 自述 delta、通用输出 DTO 的可漂移副本，或 DAG ledger 与 control-plane refs 各自证明不同完成结论 |
| 独立审查结论 | `reviewer_agent.rs::ReviewVerdict` 的结构化 verdict，由宿主提交到控制面审查事实 | run、plan revision、review round、issues/remediation、approved | 收敛门禁、返工、报告 | Reviewer 任务自然语言或“任务成功”自动等价为 approved |
| 暂停、用户输入与恢复 | `agents/protocol::{Checkpoint, UserInputResolution}` 与控制面事件；文件恢复事务由 `CheckpointTransactionStore` 提交 | checkpoint ID、event sequence、待完成任务、未知结果动作、用户决议 | 恢复调度、ACP/UI、报告 | 从最终文案猜 checkpoint 存在、恢复策略或用户授权 |
| 语义交付判断 | Main Agent 默认根据权威 Observation 提出 `ProposeFinish`；风险策略、用户要求或证据冲突时由独立 Reviewer 复核。它只能提出语义结论，不能提交终态 | requirement/plan revision、语义结论、引用 evidence IDs | ConvergenceEngine、报告事实构造器 | Scheduler、Convergence 或报告自行解释用户委托是否已交付 |
| 完成硬门槛 eligibility | `ConvergenceEngine` 根据宿主从 Projection、Evidence Store、Authorization 和风险策略构造的要求判定 Eligible/InProgress/Blocked；当前 `CompleteRun` 仍可携带调用方 requirements，是待修复边界 | 当前 requirement/plan/authorization revision、evidence refs、blockers | Reducer、报告事实构造器 | 申请完成者自行选择门槛/evidence authority，或 Convergence 改写语义交付判断 |
| 正式运行终态 | control-plane Reducer 是唯一 writer；仅接受通过语义提议和硬门槛校验的完成 command/event | terminal event、sequence、run state | Projection、恢复、terminal report、UI | legacy run state、Scheduler、Reviewer 文案或报告自行宣布 Completed |
| 最终报告事实 | `codepro_terminal_report.rs::build_report_facts(ReportFactsInput)` 是当前宿主 Builder/Projector；`CodeProReportFacts` 只是不可反向写状态的数据结构 | 终态 event sequence、引用 evidence、limitations/recovery action | `ReportDraftV1`、确定性 renderer、ACP/UI | Report Writer 或报告文字反向改变 outcome、验证、权限或恢复动作 |
| 压缩/恢复后的 Main Agent 上下文 | 目标 owner 是宿主 Context Assembler；从已提交 requirement revision、plan revision、RunProjection、未完成/Unknown action、blocker、EvidenceRef 和不可重复副作用装配一次模型输入。当前仅有部分会话压缩与 checkpoint 机制，尚未形成统一装配器 | context assembly revision、来源 event/evidence IDs、压缩 operation ID | Main Agent/Planner/Reviewer 模型调用 | 自然语言摘要成为状态权威，或模型从旧对话自行猜测当前授权和动作结果 |
| 父会话上下文占用 | 父会话实际 provider usage/update；未知时保持未知 | session/message usage 记录和 context limit | 输入栏容量提示、自动压缩预算 | 把子 Agent 多次请求累计量当父上下文占用 |
| 子 Agent 单次请求用量与压缩生命周期 | 共用 subagent/provider 边界写入带 origin 的 `worker_usage`、`compaction_lifecycle` | parent session、run/task/role、worker session、operation ID | 任务面板、诊断记录、对应 worker 的状态视图 | UI 把不同 worker 相加为某一请求上下文，或从进度文案推断压缩 |
| 用户界面状态 | 后端 ACP 结构化事件经前端 store/reducer 形成 projection | session/run/task/operation identity 与重放状态 | React 组件只读展示 | 组件局部状态、文本关键词或动画反推后端控制状态 |

## 当前迁移断点

这些位置在收敛完成前必须显式标注“谁暂时提供数据、谁最终裁决”，不得用兼容桥掩盖双写或双判定。

| 断点 | 当前风险 | 收敛方向 |
| --- | --- | --- |
| `TaskDAG` evidence ledger 与 control-plane `evidence_refs` | 两边覆盖范围可能不同；一个评估放行后，另一个提交阶段仍可拒绝 | 将规范化证据一次写入并引用；过渡期的 authority 枚举必须被 assessor、reducer 和持久化层一致解释 |
| `TaskDAG` Ready/依赖/状态 与 `PlanGraph + RunProjection` | Durable 批次选择的 Ready、全局生命周期 blocker 和 repair 依赖已改由同 revision 的 `RuntimeSchedulingView` 提供；完整 PlanGraph 在任务完成后保持不变，TaskInput/evidence 使用 runtime 当前 revision；Scheduler 仍从 DAG 读取任务描述、合同、恢复上下文、结果账本及其他兼容状态 | 继续迁移剩余依赖输入与状态迁移；全部切换前明确称为过渡控制源，不称为只读镜像 |
| host retest resume 与 plan revision | 当前 `commit_host_retest_resume()` 用同拓扑的新 revision 使验证任务重新入队，plan revision 暂时代替了 retry/resume attempt | 建立通用 Action/Task Attempt 状态机后，恢复只新增 attempt；仅拓扑、合同或义务变化才 `RevisePlan` |
| TaskContract scope 与动作 CapabilitySet | 当前 TaskContract、角色工具列表和工具自身策略都携带部分权限语义，撤回与失效规则不统一 | Authorization Policy 生成绑定 action/attempt 和 authorization revision 的最小 CapabilitySet；计划和合同只能申请/消费，不能授予 |
| `CodeProRunState` 与 `RunProjection` | legacy 状态先得到 Completed/Paused，control plane 再给出不同终态 | legacy 仅作兼容快照；control-plane reducer 是最终提交者，报告读取已提交投影 |
| DAG 中的 Reviewer 任务与独立 `ReviewVerdict` | 通用 Planner 已不再创建 Reviewer 节点，宿主 Reviewer 消费 `TaskDAG::verification_disposition()`；专用桌面验收 DAG 仍保留 Reviewer 节点 | 只保留一个结构化审查提交入口；专用 DAG 的复核结果也必须显式产生或引用同一 verdict |
| task-level checkpoint 与 run-level checkpoint | 任务已保存局部检查点，但终端事件可能没有可恢复 checkpoint ID | 用一次事务提交运行暂停、checkpoint 和恢复策略；UI 只展示已提交 ID |
| 父会话 usage 与 worker usage | 父会话无 usage 时 UI 显示未知，worker 已有用量却只存在于旁路消息 | 保持口径分离，但在同一状态模型中明确显示当前 worker 请求，不伪造父上下文总量 |

## 修改路由

| 要修改的行为 | 先查 owner | 主要 consumer 或相邻边界 |
| --- | --- | --- |
| 意图、只读/修改分流 | `codepro_intent.rs`、`codepro_routing_evidence.rs` | ACP server、执行入口、路由证据 UI |
| 用户要求解释、计划、任务合同与验收义务 | 原始会话 + 主 Agent/Planner proposal + 宿主 PlanGraph/contract 校验边界；当前兼容入口在 `planner_agent.rs`、`task_dag.rs` | `task_scheduler.rs`、恢复、Completion Evaluator 与 convergence |
| 工具回执、命令和文件变更证据 | `task_scheduler.rs` 的结构化采集/normalizer | DAG evidence bridge、control-plane event/result |
| 任务/运行状态与终态提交 | `control_plane/{runtime,reducer,convergence}.rs` | `agent.rs` bridge、checkpoint、terminal report |
| 审查与返工 | `reviewer_agent.rs` 的结构化 verdict | DAG 修订、control plane、report facts |
| 暂停/继续/用户确认 | protocol、runtime、checkpoint transaction | ACP server、session store、任务面板 |
| 最终用户报告 | `codepro_terminal_report.rs::CodeProReportFacts` | report writer、确定性 renderer、UI |
| token/压缩显示 | provider/subagent 结构化事件 | ACP adapter、chatSessionStore、任务面板与输入栏 |

任何模块发现上游事实缺失时，应返回“缺少哪个结构化事实、来自哪个 owner、绑定哪个版本”，而不是重新解析自然语言补造事实。安全边界可以拒绝危险动作，但不能借安全兜底改写用户目标或伪造完成。

### 2026-10-05 Mac 桌面验收先决条件接线

在用户继续对齐 Windows 功能的范围内，修复 Scheduler 的非 Windows 恒 false 门槛。现有原生电脑助手是 OS 环境事实的唯一读取者，doctor 新增内部版本 1 desktopEnvironment；Scheduler 只消费结构化 desktopAvailable/permissionAvailable，不解析 text，不改变 Reviewer 决策、Checkpoint、ACP 或持久化格式。事实仅用于当前 Reviewer 启动，不缓存、不授予任务权限、不构成验收证据。每次动作仍由原生工具执行既有权限与目标校验。

相比在 Rust 再读一套 TCC／Quartz 或放开所有 Mac，调用已打包的 Swift 助手保持同一 OS 读取实现；直接启动助手使 3 秒超时可结束并回收唯一探测子进程。输出上限 64 KiB；旧助手／非法结果保持等待，Windows OpenInputDesktop 保留。版本随同包部署，不新增模型可调用工具、公开 ACP 接口或状态库。锁屏补充信号的非公开键兼容限制及真实桌面待验收边界见 MACOS_PARITY_ZH_CN.md 的 stage26。


### 2026-10-07 stage28：已批准先交付 Mac 只读审计与取消

用户在 stage27 具体方案后回复“允许”，批准调整 MACOS_CLEANUP_DESIGN 第 5 步：原有 workspace_lease 继续拥有 root/session/run/sourceMessage/nonce 校验与生命周期；cleanup::Inspection 读取目标摘要。Mac 仅连接 audit/cancel，明确返回 executionAvailable=false；Agent 通知也携带同一平台能力，UI 只消费该结构化字段。Windows 回应新增 true，旧 Windows 无该字段仍保留原语义；非法字段拒绝显示动作。

Mac 审计回执仅在内存中保存持有的 Inspection 与原能力。审计提交、取消和会话撤销按同一 receipt→capability 锁序串行，撤销期间的检查不得重新插入回执。取消令 audit token 失效，只在原有效期内释放原只读能力以便重新选择；过期不续期、不恢复权限，重启不载入回执。五个其余清理入口继续由后端返回 cleanup_read_only；通过检查不授予隔离、删除或恢复权限。没有新增持久化库、修改 Windows 日志或降低精确对象写入保证。

### 2026-10-16 已批准：Mac 凭据保护

`runtime/secrets.mjs` 继续拥有配置密文的保护/解封调用边界。Mac 独立 `codebuddy-credentials` helper 通过 Security Keychain 持有随机主密钥，以 CryptoKit AES-GCM 处理版本化密文；打包流程拥有 helper 的固定路径、哈希和签名身份。解密只读取已有密钥，缺失或无权访问时失败；不改变 Harness 执行或 MCP 权限所有权。Windows DPAPI 数据不迁移。

繁體：Mac 獨立憑證 helper 擁有 Keychain 主金鑰與加解密，既有設定與 Harness 權威不變。English: The standalone Mac credential helper owns its Keychain master key and encryption; existing settings and Harness authority remain unchanged.


## 2026-10-20 已批准：媒体实时预览消费者

`comfyui-tool.mjs` 继续独占任务收据、状态确认与产物落盘；`comfyui-live.mjs` 只缓存该任务 WebSocket 的节点进度和最近预览帧，不裁决任务或 Agent 完成。认证后的 `_codebuddy/media/jobs` 根据宿主持有的会话目录读取收据并复用原发布逻辑，不接受客户端指定服务或文件目录，不提交、取消或重放生成。帧数据不进入模型工具回执或对话持久化。前端右侧仅消费结构化观测，断线保留提示并重试；已完成产物通过原工作区媒体协议播放。旧收据无需迁移，关闭窗口后生成仍归 ComfyUI，关闭宿主清理观测连接。

繁體：工具持有收據與落盤，WebSocket 快取僅供預覽；右側透過認證 RPC 消費，不重新提交生成。English: media tools retain receipts and publication ownership; WebSocket observations are transient, and the authenticated side-panel consumer never resubmits generation.

## 2026-10-26 已批准：桌面路径打开与桥接复用

用户批准在既有电脑控制 MCP 增加 Windows `open_path`，接受明确的本地文档／文件夹路径，不接受命令、URL、网络路径、脚本、可执行文件或快捷方式。独立 Go MCP 校验路径和前台输入启用状态，经系统默认应用打开；Harness 继续拥有工具启用、审批与执行事实。此能力不调整原生 Shell 沙箱，也不通过保活任务延长 Shell 子进程寿命。启动受理与画面验证分别报告，旧九工具及 macOS 合同保持兼容。

### 2026-10-27 已批准：电脑控制提示与取消连接

**2026-10-28 用户追加修订：移除全局状态条。** 下述紧凑状态条及恢复按钮方案撤回。Electron 不再渲染全局电脑控制卡片或状态条；Esc 保留暂停，原因在原对话工具结果和回复中说明。新的显式用户 prompt 在无在途动作及无有效活 lease 时解除旧暂停（含旧文本及 owner_lost 标记），只开始新输入对应的任务，不复活旧对话。已受理的原对话插话可以解除自己的本进程暂停；其他活对话和在途动作仍受隔离保护。内部 desktop/control 协议保留兼容，后台任务与压缩不自动恢复。当前实际产品验收以本轮报告为准。

繁體：使用者要求移除全域狀態列；透過對話新訊息繼續，沒有在途動作或有效活 lease 時解除舊暫停，不復活舊任務。English: The user requested removal of the global status bar. Explicit chat input releases idle pauses without restarting old tasks; live ownership and in-flight actions stay protected.

**2026-10-28 用户批准简化交互，覆盖下文鼠标基准及永久接管语义：** 鼠标移动不改变暂停状态；点击、滚轮、键盘输入由原生 MCP 记录为瞬时输入版本变化，旧观察随即失效。安静 600 ms 后允许重新观察，等待超过 3 s 返回本次输入冲突；不自动重放动作，也不写永久暂停。Esc 与暂停按钮保留明确暂停。协调器继续独占桌面 lease、队列、暂停与恢复事实；原轮次结束且无 live lease 时，原对话的新显式 prompt 可以解除自己的 Esc/manual 暂停，后台任务和压缩不触发。旧 mouse/keyboard/cancelled 标记在无占用的新显式 prompt 前退役，未知或 owner_lost 标记保留。停止等待原生动作收尾后释放自己的暂停；不续接已停止任务。Electron 消费结构化状态，显示紧凑状态条和所属对话入口，空闲时隐藏。Harness 的执行、审批与完成权威保持不变。此为本项目经批准的实现；Codex 截图仅提供交互参考，不据此推断其私有算法。

繁體：移動滑鼠不暫停；實際輸入使舊觀察失效並要求重新觀察。Esc／按鈕明確暫停，原輪次結束後可由原對話新訊息繼續；停止收尾後釋放暫停。介面使用緊湊狀態列。English: Pointer movement does not pause. Input invalidates observations; fresh observation is required. Escape/button pauses explicitly; a new prompt in the original chat may resume an ended turn. Stop releases its pause after cleanup. UI projects a compact status bar; Harness authority is unchanged.

**2026-10-28 用户批准修订，覆盖下段旧 Esc 语义：** Harness 仍是任务执行、审批与完成的唯一 owner。`runtime/desktop-coordinator.mjs` 只拥有共享桌面控制权、等待队列及接管闸门；独立内部 `desktop/control` 请求负责 pause/resume/withdraw/state，Esc 不再调用整轮取消。旧客户端携带 desktop token 的 session/cancel 也只暂停桌面；普通 session/cancel 保留整轮停止。用户接管闸门在本机用户目录持久化，阻止其他 profile 自动抢占；活 lease、窗口与元素不作为可恢复输入保存。原生 MCP 检查宿主 lease/generation，恢复后清空旧 UIA 观察；底层输入钩子写接管标记，原生动作在输入与观察边界检查。Electron 只投影状态和提交用户明确恢复，模型无解除闸门工具。暂停首次返回工具级受阻结果，独立非桌面步骤可继续；重复桌面提案等待恢复后作废，不重放。待测状态及未覆盖平台以本批验收报告为准。

繁體：Esc 僅暫停桌面控制；使用者接管後須明確恢復，多對話共用桌面控制權，恢復後重新觀察。Harness 保有任務與核准權威。English: Escape pauses desktop control only. Human takeover persists until explicit resume; conversations share one desktop lease and re-observe after resumption. Harness retains task and approval authority.

**2026-10-28 恢复交接修订：** 原接管标记兼容扩展为 revision/reason/at JSON，旧纯文本标记仍保持暂停，原因显示未知。原因由原生输入钩子或协调器写入，展示层不解析报错或模型文字推断。协调器的 paused/stale/withdrawn 结果经 Harness 适配、ACP 元数据投影到工具行，不改任务完成判定。恢复请求核对用户看到的占用会话；已停止任务只解除暂停，不自动续接。原生输入新 lease 重新建立鼠标基准。Electron 提示层暂停时隐藏复用，断连/退出销毁；加载完成时再次检查活动状态，加载失败明确提示。

繁體：接管標記相容舊純文字並加入結構化原因；原因及工具受阻狀態由宿主提供，介面只顯示。恢復核對佔用對話，已停止任務不自動續接；新 lease 重設滑鼠基準，提示層暫停時隱藏重用、斷線時銷毀。

English: Pause markers add structured reasons while retaining legacy text compatibility. Host-owned outcomes are presented through Harness/ACP without changing completion authority. Resume checks the displayed owner and never restarts cancelled work. A new lease resets the pointer baseline. Overlays are hidden and reused on pause, disposed on disconnect, and checked again after loading.

用户批准完整控制提示方案。Harness 实际工具开始与 prompt 结束驱动仅实时的内部 `desktop_control` 展示事件；Electron 只投影顶部提示，不从自然语言或历史回放判断正在控制。Esc 复用 `session/cancel`，附当前 prompt token；Compat 校验 token 与现有活动轮次一致后交给 Harness 取消，延迟消息不得取消新轮次。展示事件、动画和 token 不持久化、不新增 MCP 工具、不改变审批权限。传输断开、渲染器关闭或任务结束清理展示。

原生 Go/PowerShell/C# 层只绘制鼠标微光和短暂余光，既有目标校验、输入派发和 after-state 仍为执行事实。动画不阻塞动作、不抢前台、不消费点击。按用户确认，每块显示器拥有独立的 Electron 静态透明表面，顶部提示固定、边缘保持淡蓝微光；仅状态与显示器配置事件更新，不轮询鼠标、不逐帧重绘整屏。原生鼠标动画仍限于小窗口。用户明确选择保留当前模型思考设置，优化仅减少重复发现、重复观察和不必要的叙述。

繁體：Harness 的實際工具開始及 prompt 結束驅動即時提示，Electron 僅負責顯示。Esc 沿用 session/cancel 並核對當前輪次 token；舊取消不影響新輪次。原生層繪製微光與餘光，維持既有審批、輸入及觀察合同，不新增公開工具或持久化狀態，保留使用者模型思考設定。

English: Harness tool dispatch and prompt settlement own live control presentation. Electron only renders it; Escape uses session/cancel with the current prompt token, checked before native cancellation. Stale cancellation cannot affect a replacement turn. Native control renders pointer glow and afterglow without blocking input. Existing approvals, execution evidence and model reasoning preferences remain unchanged; no public MCP tool or persisted state is added.

同一 MCP 连接复用一个 Windows PowerShell 桥接进程，仅复用代码初始化，每次重新获取窗口／UIA／截图；窗口快照和元素索引继续由原有服务管理。桥接中断使本次动作结果未知，不自动重放，下一次显式观察可重新启动桥接。模型成功加载内置 computer-use 技能后，适配层从当前受限工具注册表展示入口工具，不启用关闭的扩展、不授予输入权限、不解析用户文本裁决意图。

繁體：既有 MCP 增加本機文檔／資料夾開啟入口；Harness 仍持有審批，橋接僅重用初始化，動作結果未知時不重放。English: The existing MCP opens explicit local documents/folders; Harness retains approval ownership. The bridge reuses initialization, not observations, and never replays an uncertain action.


### 2026-10-28 用户澄清：Esc 仅打断电脑控制，任务继续

Esc 不取消 Harness 轮次、模型请求或非桌面工具，不强制插入任务结束提示。原生输入先隔离桌面动作；DesktopCoordinator 根据结构化 escape 原因禁止本轮继续派发电脑工具，重复调用立即返回 desktopOutcome=stopped，不进入等待恢复的循环。工具回执仅显示电脑控制已停止；不把它提升为任务取消或完成。已派发动作可能部分完成，用户显式新消息允许重新控制后先观察核对。轮次 token 和桌面 lease 仍决定影响对象，旧通知不影响替代轮次。普通停止按钮仍通过 Harness 取消整个任务。

繁體：Esc 僅打斷電腦控制，保留模型思考與獨立非桌面工具；重複電腦呼叫立即回傳 stopped，不等待恢復，也不強制結束任務。顯式新訊息後重新觀察，不重播未知動作。

English: Escape interrupts computer control only, preserving reasoning and independent tools. Repeated desktop calls return stopped immediately rather than waiting for resume. No task-cancel terminal is generated. A new explicit message permits fresh observation without replaying uncertain actions. Harness retains whole-task cancellation authority for the normal Stop button.


### 2026-10-28 用户要求补充：反复打断与多对话桌面仲裁

正常电脑操作继续由 DesktopCoordinator 独占租约和串行队列管理，Harness 持有任务执行权。Esc 撤回当前所有已排队的电脑提案，其他工具继续；原生动作清理完即可释放租约，不必等待整个任务结束。共享暂停标记仍阻止其他旧轮次自动接管。只有已接纳的用户新消息重新允许对应 token；恢复不得重置其他轮次的停止状态。复用共享 epoch 识别其他进程错过的中断，旧轮次也要等待新的用户输入。已派发动作结果未知时先观察核对，不重放。无全局暂停／恢复条，无强制任务结束提示。

繁體：正常操作依租約串行排隊。Esc 讓既有電腦提案退出，非桌面工作繼續；清理完即釋放租約。僅新訊息的對應 token 可再次控制，其他舊輪次保持停止，共享 epoch 防止跨程序漏看中斷。

English: Desktop leases serialize normal operations. Escape withdraws existing desktop proposals while other work continues, and releases the lease after native cleanup. Only the admitted new message's token regains desktop access. Other interrupted turns remain stopped; the shared epoch prevents missed interruption across processes. No global resume UI or forced task-end notice is added.

电脑工具审批使用 DesktopCoordinator 的局部取消信号：Esc 只撤回电脑审批，Harness 记录工具停止结果并继续任务；文件等其他审批仍使用原任务信号。RPC 的通用 AbortError 由局部适配还原成结构化 desktopOutcome，不提升为任务取消。繁體：局部訊號僅撤回電腦審批，保留任務與其他審批。English: A desktop-local abort signal withdraws only desktop approvals; Harness retains task and other approval lifetimes. Transport AbortError is mapped back to the structured desktop outcome.

前端排队消息保存入队时的桌面 generation，自动发送通过 ACP 可选元数据 codebuddy/desktop-generation 透传。DesktopCoordinator 比较共享中断版本，旧排队消息仅限制电脑工具，独立任务继续；显式“立即发送”重新取当前版本。generation 不构成工具授权，原审批仍生效。共享 epoch 在 Esc 时持久化，暂停标记清理后仍有效。旧队列缺少字段按空版本处理，不删除数据；旧客户端缺少元数据维持原行为，因此升级验收需配套桌面与运行时。繁體：入隊版本隨訊息保存，舊訊息不因自動發送取得新的電腦控制權。English: Queued inputs retain the desktop generation captured at enqueue time; automatic delivery cannot renew a revoked desktop episode. The optional ACP metadata is a fence, not authorization. Legacy queues remain readable and conservative; older clients retain previous semantics and should be upgraded with the runtime.

### 2026-10-29 用户批准：连续三次输入冲突退出本轮电脑控制

原生 C#/PowerShell 判定输入冲突，Go 在 MCP 可选 desktop_control 回执中输出 schema_version=1 与 outcome=input_conflict/action_completed；Harness 适配层按调用透传，包括错误回执，不解析自然语言。DesktopCoordinator 独占计数：每个冲突回执加一（含仅刷新画面而未输入），实际动作成功回执清零；观察、排队及其他错误不清零也不计冲突。第三次复用共享 epoch 隔离本轮及既有排队的电脑请求，清理后释放租约；Harness 任务和非桌面工作继续。不新增恢复提示，不重放旧动作。新用户输入只允许对应 token 开启新轮次；旧排队消息保留原 generation。旧原生客户端缺少字段时不推测冲突，需配套新版工具验收。

繁體：原生層提供版本化結構回執，Harness 逐次透傳，DesktopCoordinator 累計三次輸入衝突後撤回本輪及既有排隊電腦請求。成功輸入才清零，觀察不清零。任務與非桌面工作繼續，無恢復提示、不重播；新訊息只重新允許對應 token，舊客戶端不從文字推測狀態。

English: Native code owns input-conflict facts, supplied through optional version-1 desktop_control MCP receipts and preserved by Harness even on errors. DesktopCoordinator counts once per receipt, including refresh-only outcomes; successful input resets the streak, observations and unrelated failures do not. Three conflicts fence the episode and previously queued desktop requests via the shared epoch, then release the lease after cleanup. Harness and independent tools continue. No resume UI or automatic replay is added. New input renews only its own token; legacy clients without receipts are not classified from prose and require a matched tool upgrade.

### 2026-10-30 已批准：当前聊天自动任务暂停与继续

原生 DSH Schedule 继续独占定时器、任务表、同一串行管理/投递队列、会话绑定和投递历史。CodeBuddy 对锁定 0.2.1-alpha.2 的内存加载扩展新增 `paused` 状态和 CAS 暂停/恢复操作；不引入 MichengAI 调度器、不删除重建任务、不复制任务状态。按钮与 `schedule_pause` / `schedule_resume` 共用此入口，`schedule_status` 只读本根聊天的任务；不额外增加批准弹窗，不授予文件、网络或子 Agent 权限。暂停仅阻止尚未进入原生投递的次数，已经投递到 Inbox 或开始运行的任务不取消。恢复保留原周期/时区并跳过已错过的次数；已过期的一次性任务结束且不补发。暂停任务保留 ID、历史及会话绑定，可编辑但不自动恢复；归档会话时暂停任务同样纳入原生停止处理。

现有 active/inactive 数据无需迁移。暂停状态使用同一任务表；不支持把含 paused 行的数据交给未扩展的旧版本（旧版严格解码会拒绝，不会暗中执行）。回滚前先恢复/结束或明确删除所有暂停任务，并保留原数据备份。升级 DSH 时版本与源码哈希门禁要求重审本扩展；上游提供等价暂停接口后删除本扩展，不能静默混用。兼容层只传输实际回执，前端只展示提交后的状态。测试通过不等同真实桌面验收。

## 2026-11-03 聊天发起安装

前台主聊天可提出 MCP 或技能安装。桌面逐次审批具体命令、地址或技能目标。扩展设置服务在真实连接测试成功后原子保存新扩展及当前聊天的选择，下一轮重新加载。技能管理服务校验下载预览、目标冲突及写入结果。模型消费工具回执。配置写入、握手、工具发现和具体工具执行各自有独立证据。

给定 GitHub 仓库时，宿主从该仓库读取根目录的 `server.json`。仓库身份、单一兼容的 Python stdio 包、固定位置参数和本地可执行文件共同确定可供审批的候选。清单缺失或候选不明确时，聊天仍可使用发布方文档给出的命令或 HTTP 端点。

繁體：前景主聊天提出安裝，桌面逐次核准。GitHub 清單與本機 CLI 提供候選，擴充設定服務測試連線後儲存。技能管理服務預覽、套用並讀回結果。

English: The foreground root chat proposes installation and the desktop confirms each target. A publisher manifest and matching local CLI can supply a candidate. Extension settings test the connection before saving. The skill manager owns preview, installation and readback.
## 2026-11-03 已批准：本轮电脑操作的窗口身份

模型在首次发现窗口前以 `window_title` 声明用户指定的准确标题；未指定时传空字符串。DesktopCoordinator 按本轮 token 保存该声明，重连、切换对话和新的窗口列表不能改写它。原生电脑工具消费租约元数据，并在输入前核对唯一可见窗口的标题、PID 与窗口句柄。目标不可识别仅阻止对应桌面操作，普通任务与原有权限审批仍由 Harness 管理。

繁體：每輪在探索前聲明指定標題，原生工具在輸入前核對唯一可見視窗的身分。English: The host binds the requested window title before discovery for each turn. Native input requires a unique visible match and the observed window identity.

## 2026-11-04 已批准：全局主对话与宠物消息

- `runtime/main-conversation.mjs` 与 Compat 是唯一主对话身份的 owner：通过不可由 ACP JSON 注入的内部标识创建，`globalConversation` 随现有会话原子持久化；并发获取合并，重启按记录恢复。官方 Harness 继续拥有执行与历史。
- 宠物仅转交输入；Electron 主进程选定主窗口并等待入队回执。主窗口输入栏仍是消息持久队列的唯一 writer，沿用忙碌排队、停止暂停、重启确认和送达状态语义。宠物拿到入队确认后才清除草稿；入队不代表模型已经完成。
- 主对话专属 `workspace_memory` 从已登记工作区按需只读召回。ProjectMemory 继续拥有候选／批准／禁用／过期判断，工具不得重新解释原文作为批准；返回来源，普通会话不注册此能力。文件系统与其他工具权限独立，不把记忆可读等同于跨项目可写。
- UI 消费 `globalConversation` 排除项目分组；角色工作区的列表来源为既有 `agentWorkspaces` 绑定，不另存第二份角色绑定。
- 宠物审批由现有前端 ACP pending request 注册表继续持有 resolver；宠物只显示该请求允许的操作，携带一次请求令牌交回原窗口。Electron 校验来源及任务归属，注册表拒绝过期令牌，不新增权限持久化或第二套审批策略。问题填答和工作区确认不转换成工具授权。
- 对话展示标题由 Compat 在首轮结束后更新既有 `title` 字段，上层驱动适配调用 Harness 公开辅助标题推理接口，使用已登记模型路由但不开放工具；纯工具交付或辅助推理不可用时采用 Harness 首条用户请求的标题。启动时仅为仍有占位标题的已有对话补投影原生标题。主对话、只读导入和手动 `userSetName` 名称保持不变。智能体名称作为既有项目别名初始值，和对话标题独立。
  - 繁體：工具直接交付或命名服務不可用時採用首個請求的標題，啟動時僅修復遺漏的標題。English: Tool-only replies and unavailable auxiliary inference use the first request’s title. Startup restores missing product titles from native history.
- 主对话清空由既有 `ConversationEditing` 在会话锁下执行官方空历史分叉并更新投影，保留产品会话身份与独立记忆；非主对话或活动执行不允许调用。原生日志按既有审计规则保留。Electron 转交 ID 沿用为队列及提交 ID，接收端按 ID 合并重复通知，禁止按消息文本去重。


### 2026-11-06 宠物菜单的草稿转交

宠物“＋”菜单通过既有带回执的主窗口通道转交草稿及 `composerAction`。Electron 校验宠物来源、载荷和动作；主输入栏保留已有草稿，追加新内容并打开技能／工具、智能体或目标／计划编辑模式。该回执只代表草稿接收，不入执行队列、不自动发送，不授予工具权限。普通宠物发送仍沿用既有持久队列。菜单目录缓存只用于展示，按项目、会话与语言隔离，实际选择仍走原有工具加载和审批。

繁體：寵物「＋」沿用具回執的主視窗通道交付草稿；Electron 驗證來源與動作，主輸入欄追加內容並開啟選擇或編輯模式。草稿回執不代表入列或執行，不會自動傳送或授予權限。普通傳送仍使用既有持久佇列；目錄快取僅供顯示，依專案、對話及語言隔離。

English: The pet add menu delivers drafts and a validated composer action over the existing acknowledged main-window channel. The main composer preserves existing content and opens the requested picker or editor. Draft acknowledgement never queues, submits, or authorizes execution. Ordinary pet sends retain the existing persistent queue. Menu snapshots are presentation-only and scoped by project, session, and locale; tool loading and approval remain authoritative.

### 2026-11-06 对话读取与原会话继续

简体：Store 在复制前筛选运行记录和元数据，返回的仍是独立快照；CodeProRuns 继续拥有最新运行的选择，Compat 的加载回包附带同次读取的会话信息，旧服务回包缺省时前端仍补查。文件和技能选择器提供的引用仅作为消息展示信息保存在 `message-presentation.inlineFiles` 和 `message-presentation.inlineSkills`。技能名称沿用选择时的本地化展示名，模型仍接收原提示文本，技能加载由 Harness 负责。队列按消息分别携带，编辑和回放仅保留正文中仍存在的引用。缺少记录时按原文显示，不据此授权或改写模型输入。普通回复的重试在同一个 Harness 会话提交继续指令，不复制原任务或附件、不截断历史、不分叉。`message-presentation.continuation` 仅控制该输入不显示为额外气泡，随原有会话投影保存和重放，不改变模型历史、权限、工具结果或执行所有权。右侧面板每次应用启动默认关闭并保留宽度；底部任务卡默认折叠。

繁體：Store 在複製前篩選執行記錄與中繼資料，仍回傳獨立快照；CodeProRuns 擁有最新執行的選擇，Compat 載入回包附帶對話資訊，舊服務缺省時前端補查。一般回覆的重試在原 Harness 對話提交繼續指令，不複製原任務或附件、不截斷歷史、不分叉。`message-presentation.continuation` 僅隱藏額外輸入氣泡，沿用投影保存與重播，不改變模型歷史、權限或工具結果。右側面板啟動時關閉並保留寬度；底部任務卡預設摺疊。

English: Store selects run rows and metadata before cloning and still returns detached snapshots. CodeProRuns owns latest-run selection. Compat includes session metadata in load responses; clients retain the extra lookup for older servers. Ordinary response retry submits a continuation in the same Harness session without copying the task or attachments, truncating history, or forking. The optional `message-presentation.continuation` flag hides only the extra input bubble and survives existing projection persistence and replay; it changes neither model history, permissions, tool receipts, nor execution ownership. The workspace panel starts closed while retaining its width; the bottom task card starts collapsed.
## 2026-11-07：扩展通知与预览源码身份

连接事实仍由 mcp-bridge / 原生 scope 持有；UI 的逐扩展通知去重只消费结果，不裁决连接、重试或权限。runtime/source-status 持有开发源码指纹诊断，server 通过只读 ACP runtime/status 暴露，桌面仅提示重启，不自动中断任务。启动器复用 profile-lock 的 SQLite 租约保护启动记录，不引入第二份扩展或会话状态。独立 Python 环境修复仍经现有 Settings writer 保存单项配置，离线写入需持有原 profile 锁。

繁體：連線事實仍歸 bridge／原生 scope；通知只去重。原始碼指紋僅供預覽診斷，不決定任務或權限。啟動與離線設定寫入沿用 profile 鎖與 Settings writer。

English: Connection facts remain owned by the bridge/native scope. Notification deduplication is presentation-only. Source fingerprints are preview diagnostics, not task or permission decisions. Launch and offline settings updates reuse profile leases and the existing Settings writer.

## 2026-11-24：技能目录的有界展示与内容版本

原生 `dsh-tool-skill` 继续持有完整目录、发布摘要、历史及加载权限。锁定版本的适配仅为主 Agent 的目录正文提供有界索引，完整 `source.entries` 保留；`search_mcp_tools(kind="skills")` 从原生、按 scope 过滤的快照分页返回候选，不加载正文、不授予执行权限。工具定义查询回执明确标记 `discoveryOnly`，真实业务结果仍来自工具执行回执。

文件技能目录沿用已有文档版本哈希，注册表适配从原生已选候选转交可选 `revision`；正文变化参与原生目录摘要，触发重新加载提示。可选 `source.presentation` 标识展示版本，支持冷恢复及配置回退；旧记录缺省时原生 owner 重新发布，历史消息不删除。未提供内容版本的其他技能 provider 保留原有失效语义。实现和回退边界见 `docs/context-discovery-sdk.zh-CN.md`。

繁體：原生技能外掛仍擁有完整目錄、歷史、載入與權限；有界索引及分頁搜尋只改展示。檔案技能的既有版本雜湊透過原生候選傳遞，正文變更觸發目錄更新與重新載入提示。可選展示版本支援冷恢復與回退，不刪除歷史、不建立第二套註冊表。其他 provider 未提供版本時沿用既有失效語義；查詢定義的回執不代表執行完成。

English: The native skill plugin retains the complete catalog, history, loading and permissions. Bounded indexes and paginated scoped discovery are presentation only. Filesystem skill revisions reuse the existing document hash and pass through native winning candidates; body changes republish the catalog with reload guidance. Optional presentation metadata supports cold restoration and rollback without rewriting history. Providers without content revisions keep existing invalidation semantics. Schema-discovery receipts never establish tool execution results.
## 2026-12-04 已批准：更新面板、下载恢复与安装预检

Electron `update/UpdateController` 继续唯一维护更新状态，`update/cache` 在 Electron 用户数据目录写入版本化下载记录，记录不是安装授权。启动只校验并恢复下载状态；使用恢复记录下载或安装前仍需已认证发布源确认。侧栏面板和设置消费同一主进程快照，不独立调度下载、不写会话。环境预检在任务确认与停止之前执行；Harness 仍负责持久化和关闭，原生安装器仍负责平台替换与签名验证。旧版本没有下载记录时保持原流程，不迁移会话或设置。详见 `docs/updates.zh-CN.md`。

繁體：主程序持有更新與版本化下載記錄；恢復記錄不授予安裝權限，預檢先於停止工作，對話與設定不遷移。

English: The main process owns updates and versioned download records. Recovery does not authorize installation; preflight precedes task shutdown. Conversations and settings are not migrated.

## 2026-12-04 已授权：多智能体交付证据

原生工具执行器仍持有命令/写入结果，Harness 原生日志持有工具结果及轮次。CodeBuddy 在已有原生工具 output.presentationMeta 附加可选 codebuddyDelivery v1 并只读投影最近回执；不建立另一份执行账本，不更改原生完成、失败、权限与恢复语义。旧记录缺字段保持未知，不要求迁移。直属子成员检查及可选依赖门槛消费这些回执；写入回执不证明业务正确或整个工作区未变。显式字符限制只作输出校验反馈，不从用户文本解析控制事实。

繁體：原生執行器與日誌持有事實，宿主只投影可選回執；缺失保持未知，不另建狀態機。English: native execution and logs own facts; the host projects optional receipts, keeps missing data unknown, and adds no parallel state machine.
### 2026-12-04 第二轮：累计人数准入

用户确认采用任务累计人数，包含协调者，复用不重复计数。当前落点是已有人工输入身份及其自动续作：宿主在原生日志保存显式 teamSize 的可选策略记录，创建/续作准入读取原生成员目录及消息事实，共用根会话锁；不另建执行状态机。模型不能抬高该输入的已声明上限。旧调用缺字段保持兼容。跨新人工输入的业务目标持续身份尚未新增，不能将当前输入边界冒称成完整语义任务边界。普通成功读取仅从展示摘要省略，依赖校验仍读取完整原生日志。

繁體：原生目錄與訊息持有參與事實，策略記錄只持有顯式上限。English: native catalogs/messages own participation; the policy record owns only the explicit cap.
同轮补充：显式草稿校验结果作为原生工具结果的可选 codebuddySummaryCheck 元数据持久化。子成员两次失败后由公开 agent/pre-step 扩展返回 reject；原生 Harness 持有 blocked 终态，宿主不合成测试失败、不修改任务完成事实。有效结果重置连续失败，根人工输入边界重置本次检查范围，fork 继承事件排除。繁體：校驗回執決定局部有界修正，Harness 持有 blocked。English: committed validation receipts bound local correction; Harness owns the blocked terminal.

### 2026-12-04 自动续作与生命周期通知修正

原生 user/message 接收事实为本次活动请求标记人工来源；该进程内标记随请求释放，不新增持久化状态。父成员通知续作仍消费相同来源，由原有空响应适配器判定结构化输出是否为空，原生 llm-retry 持有次数、取消与失败。旧业务完成复核与可执行验收门禁仍未恢复。成员通知路由按原生 runId 配对，等 subagent/end 后清理；agent/disposed 不能提前丢弃路由。Harness 仍唯一持有成员终态与执行权威。

繁體：活動請求來源跨原生續作保留，空回應交原生有限重試；通知路由依 runId 至結束事件清理。English: request attribution spans native continuation; native retry owns empty-response recovery, and event routing lasts through the paired runId terminal.

### 2026-12-04 用户批准：单响应32调用与有界恢复

**后续用户修订已取代数量准入规则：正常大批调用自动分组继续，仅疑似重复调用触发保护。** 下面保留旧方案背景，现行规则见下一节。

宿主已有模型响应校验边界新增结构化工具批次上限32；第33个开始时将响应记为 TOOL_CALL_BATCH_LIMIT 原生失败尝试，整批零执行，不去重或解析自然语言意图。原生 Agent loop 仍拥有提交/执行/失败，llm-retry 仍拥有次数、退避、取消和持久化。恢复提示只读本步骤原生 assistant/attempt，成功或新步骤失效；未新增任务或重试账本。默认错误白名单添加此类别，显式白名单和禁重试不被绕过；always 对此类别使用原生默认有限上限，其余错误策略不变。旧日志无需迁移，回退不删除原生失败证据。

繁體：宿主校驗批次，原生執行器與重試服務持有副作用和恢復事實。English: the host validates batches; native execution and retry retain effect and recovery authority.

### 2026-12-04 后续批准：正常大批放行、原生分组与重复恢复

撤销32调用总数门槛；已有原生 agent-loop 的 maxParallelToolCalls=4、独占屏障、原生工具回执持有自动分组执行权威，不新增计划/队列/第二状态机。模型响应校验只在同响应内8次相同工具与规范化JSON参数的结构化提案时给出 TOOL_CALL_REPETITION（疑似复读），失败响应整批零执行；并明确反馈正常大批允许、合法重复可按小阶段核对回执后持续完成。次数只属于当前生成，不限制后续轮次复测，不按自然语言裁决意图或完成。原生重试保留已有计数/取消事实及有限恢复，旧日志无需迁移。不同语义但近似参数不做推断，也不将检测阈值称为业务正确性证明。

繁體：正常批次由原生排程自動推進，宿主只識別同一回應的疑似精確復讀。English: native scheduling drains normal batches; host validation only detects suspected exact repetition within one response.

多工具生成因超时等原生错误在提交前失败时，恢复上下文同样读取当前步骤的 `assistant/attempt`，说明该失败响应的提案没有执行，并提示按小阶段继续原目标；此前成功回执仍有效。沿用原生压缩流读取接口，成功或新步骤/轮次后失效，不新增持久化状态、失败类别、重试准入或工具数量限制。它是失败事实反馈，不是已恢复或任务已完成的证明。

自有回执查询复用现有 `deliveryEvidence` 投影：`inspect_agent_delivery()` 无参数或显式传调用者自身 ID 时，只读当前会话自有事件并返回准确 `sessionId`，不重新观察正在执行的自身会话、不读取继承回执。显式直接子成员查询及依赖准入仍保留原所有权检查；仅传摘要参数仍只做草稿预检。没有新的事件格式、writer 或验收事实，不自动替换错误引用，也不能通过查询把自验收提升为独立检查。

原生 `turn/end.reason.error` 仍是轮次错误的唯一来源。自身/子成员查询和同一交接快照的可选 `terminalError` 由统一只读投影复制原生 code/message；消息展示最多 2000 字符并标记截短，完整内容留在原生日志。工具进程退出与负责人填写的交接原因不转化为此字段。旧快照缺字段时保持缺省，新轮次不继承旧终态。交接继续使用现有 version 2 事件及 writer，不重写历史、不新增恢复策略或完成权威。

### 2026-12-04 已授权稳定性目标下修复：等待成员不消耗目标续轮

派发要求上下文修复（2026-12-05）：原生 Team 持有任务描述、revision 与归属；群聊适配仅通过既有 systemPrompt.context 在请求准入时读取本人未完成任务的投影。以原生 membership.name/ownerName 匹配归属，不另保存任务副本。冷恢复、任务编辑及接手后读取最新事实，历史消息不恢复旧 owner。JSON 中的描述仍是模型建立的任务记录，不升级为用户授权、完成条件已满足或验收事实；原始目标和指定规格优先。协调者豁免已复现要求偏离的行为被明确禁止，但文字提示不是业务正确性的确定性证明。

群聊工具呈现修复（2026-12-05）：工作流提供其声明的协调工具名称，工具发现仅将当前已注册且适用的工具保持可见，冷恢复后仍有效。群聊本地定义的显式 deny 在注册边界执行，共享全局定义继续使用原生限制；showTool 只控制展示，不充当权限。普通对话不加载群聊控制集合。Team、Session、Inbox、Jobs、Goal 的原有 writer、持久化及验收语义均不变，无自动模型切换。

群聊派发选择修复（2026-12-05）：采用配置仍拥有群成员位置及其覆盖，工具schema和上下文只投影该既有范围。群聊member必填，不再公布执行边界已禁止的role/profile/template或普通子Agent入口；非法位置回显当前合法位置，不把角色库UUID自动转为其他选择。普通委派保留原有选择协议。回执查询沿既有schema校验输入，格式错误不产生已测量摘要证据、不消费摘要修正预算。均不新增持久化、成员身份、人数或模型选择规则。

真实日志证明锁定版goal-round-driver在成员仍运行时耗尽续轮。本次在既有锁版加载适配层回移官方后代等待设计，使用当前SubagentService.waitForChildren；goal-round-driver继续独占续轮准入，SubagentService继续独占成员推进和结束事实。等待后重验目标、落盘、输入和生命周期，卸载释放等待。目标计数、原生持久化和权限不变；不恢复历史已耗尽轮数，不新增宿主调度或完成判决。参见runtime/harness/goal-subagent-wait-contract.mjs、PROVENANCE.json及runtime/tests/goal-subagent-wait.test.mjs。

成员生成失败的观察仍以原生 `assistant/attempt` 和 `llm/retry` 为事实源：`delivery-evidence.mjs` 只读投影历史失败，现有成员上下文与交付查询消费它；`team-collaboration.mjs` 在同团队新失败落盘时唤醒等待者。生成失败不构成执行回执、成员终态、任务判定或新的恢复额度。没有新的 writer、持久化格式、权限或模型选择语义；负责人接手仍经过既有结算及独立验收边界。繁體：生成失敗只是原生日誌觀察，不建立新的任務判定或恢復額度。English: Generation failures are read-only native observations, never execution receipts, task verdicts or new recovery allowances.

### 2026-12-06：原生交付事实只读摘要

`runtime/harness/team-delivery.mjs` 继续拥有提交及验收证据有效性；在其既有 view/board 中核对当前文件、按规范路径去重，输出当前任务版本的 recorded/current/independentlyAccepted 产物数量及 submissionCurrent。`team-collaboration.mjs` 的 team_task_list 与全体团队成员请求上下文只消费同一摘要，不自行扫描目录判断输入/产物，不解析报告结论。任务读取过程中 revision 变化时当前数量为未知 null。统计仅限声明的原生证据，不能替代完整需求核验。无新 writer、持久化记录、权限或完成门槛；原生 Team/Goal 及现有验收变更规则不变。

繁體：交付 owner 從原生證據產生唯讀去重摘要，工具與上下文只消費；不是完整需求或自然語言結論的第二裁決。English: the existing delivery owner projects deduplicated read-only facts from native evidence; tools and context consume them without a new writer, persisted counter or completion decision.

### 2026-12-06：独立核验与最终接受的证据关联

在已批准群聊协作方案内修复 R22 的无关命令验收缺口。原生 Team 仍唯一拥有任务状态与提交事务。team-delivery 是核验准入、版本/文件新鲜度及最终完成门槛的 owner；team-collaboration 只暴露工具和消费结果；driver 复用现有工作区租约。模型通过 team_task_verify 提出 passed/needs_work 与覆盖说明，宿主把真实调用者、任务 revision、产物摘要及该调用者自己的原生命令绑定在原生 tool/result 的 codebuddyDelivery 元数据中，不从自然语言推断结论。

负责人 team_task_accept 的 checks 仅引用核验工具回执，消费该复核员对当前提交最新的 passed 记录；它不能替复核员署名，也不能凭任意 shell 成功接受。所有历次实现 owner 均不独立。验收 v3 保留所引用的核验及原始过程回执并关联原生 taskEventSeq；提交/接手仍 v2。v1/v2 历史验收只读展示，必须重新提交并独立核验后才能用于新依赖或完成门槛。旧读取器拒绝 v3；不覆写历史，不自动执行迁移。

繁體：獨立核驗綁定原生呼叫者、任務版本、產物與命令；負責人僅接受目前通過的核驗，舊驗收不得直接解鎖新工作。English: Native reviewer attestations bind caller, task revision, artifacts and process evidence; the lead consumes current passing attestations. Legacy process-only acceptance cannot authorize new work.

边界：宿主只验证结构化来源、独立性、版本和成功执行，不能据哈希或模型 verdict 证明任意业务语义正确。原始要求、覆盖缺口、反例仍须由复核成员及负责人核对。该修改不是第二个任务状态机，也不改变权限或模型选择。

### 2026-12-06：审查缺口与跨成员反对意见

在既定群聊协作修复范围内，team-delivery 继续唯一负责核验准入。team_task_verify 的 coverage 记录原始要求及 passed/failed/unverified，remaining_issues 记录未解决项。存在未解决项或非 passed 覆盖时，宿主保存 needs_work，即使模型填写 passed；不丢弃该结论而让旧批准继续生效，不解析 review 自由文本。原生 tool/result 仍为唯一审查证据源。

接受交付时读取团队各成员对此任务的最新审查。重新提交、换 owner、重启不能清除其他成员的反对；原审查者重新通过，或当前独立复核通过并用 resolves 显式引用已复核的反对回执，才能关闭问题。验收 v4 保留结构化核验与实际过程证据，原生 Team CAS 仍唯一提交任务状态。v3 及更早验收保留只读历史，不能直接解锁新依赖或完成目标，需重新提交复核；不自动重跑已完成历史目标。没有新增持久化问题库、调度器、权限或模型选择规则。

边界：coverage 内容和问题是否已真正修复由审查模型判断，宿主约束结构化矛盾与证据新鲜度；不能把这些检查称为任意业务语义或整个项目必然正确的证明。

繁體：原生審查回執保存 coverage、remaining_issues 與 resolves；存在未解決項時記為 needs_work，跨成員反對不得因重新提交而消失。驗收 v4 才能用於新依賴及完成門檻，舊歷史不改寫。English: Native review receipts own coverage, remaining issues and explicit resolution references. Reported gaps persist as needs_work, and resubmission cannot erase another reviewer's rejection. Acceptance v4 authorizes new dependency execution and completion; older history is preserved without automatic replay.

## 2026-12-06：辅助审查结算

原生 Team 继续唯一持有任务状态。team-delivery 根据宿主生成的 review-activity v2 创建记录识别辅助审查，记录与原生创建事件同事务落盘；仅在源任务有效验收且审查执行/消息/进程已结算时，经原生 CAS 完成活动并保存 review-settlement v2。负责人 pre-step 及成功源验收后的恢复只处理辅助结算，不重放命令。状态查询只读；team-collaboration 与界面只消费 reviewSettlementCurrent，不能把活动结算冒充产物 acceptanceCurrent。显式报告任务维持 v3 独立验收，源任务变更仍阻止依赖和整体完成。未标记的历史任务不由自然语言分类或自动迁移。无自动换模型、权限扩张或第二份任务状态。

繁體：輔助活動依原生來源驗收結算，明確交付任務仍需獨立驗收；不重播、不改舊歷史、不增加權限。English: native Team settles marked auxiliary reviews from current source acceptance; explicit deliverables retain independent acceptance, with no replay, historical rewrite or permission expansion.
# 2026-12-06 R27 成员消息证据补齐

消息实际接收仍由 Harness 原生接收会话 `user/message` 的 `agent-message` 来源负责。`delivery-evidence.mjs` 仅派生按发送者计数及最近消息引用；既有子会话观察、交付检查和负责人上下文消费该投影。排除继承记录，不解析消息自然语言，不将发送尝试、共享文档或报告宣称提升为消息事实。计数范围为接收会话历史，不能推定当前任务已沟通、已使用回复或已覆盖需求。无新持久化、权限、工具、任务门禁或模型切换；现有消息与完成 owner 不变。繁體：原生接收日誌仍為唯一事實來源，呈現層只彙總來源與引用，不能推定任務完成。English: Native recipient journals remain authoritative; presentation summarizes sender counts and references without inferring task completion.
2026-12-07 整项目收尾修复：沿用已授权群聊交付链，TeamDelivery 新增 team_goal_verify 与原生 Session `plugin:codebuddy/team-delivery` 的 `goal-review` version 1 证据。现有非负责人成员作语义复核，宿主绑定原生 Goal/全部任务修订与引用规范摘要，完成边界仍核对所有任务的独立验收和当前文件。原生 Goals 唯一写完成状态；任务、调度、成员身份与权限 owner 不变，无自动换模型。活动目标结束前要求当前有效整体复核；旧日志不回写、历史完成目标不重启。同 Goal 修订不通过省略路径清除规范绑定，其他复核人否决须明确解决。与此同时，当前已验收且未变化的任务允许晚到 passed 确认而不改写 acceptance 或 revision；此条覆盖下方历史“passed 历史复核需重开重交”的限制，仅适用于当前版本，needs_work 仍原生 CAS reopen。方案比较/迁移与验收边界见本地 final-review-batch-proposal 三语言稿及 Harness README。繁體：最終評價綁定原生事實，Goals 保留唯一完成權，晚到確認不重寫驗收。English: Final assessment binds native facts; Goals remains the sole completion writer and late confirmation does not rewrite acceptance.


2026-12-09 复核读取与上下文投影：TeamDelivery 从原生会话派生最新复核查询，接受 owner 和既有门槛不变；TeamCollaboration 仅在模型请求层折叠完全相同的成功文件读取正文、紧凑显示已消费任务证据。原始日志不变，无新持久化 writer，不缓存命令执行，不换模型。繁體：原生日誌仍為回執權威，投影不接受任務或跳過執行。English: Native journals retain evidence authority; projection neither accepts tasks nor skips execution.

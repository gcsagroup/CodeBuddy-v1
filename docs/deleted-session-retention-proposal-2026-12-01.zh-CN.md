# 已删除会话的原生 Agent 回收方案

2026-12-01；D:\CodeBuddy-v1，main@77db4b63cb9bdef191d3ba9bb60142bf36373adb + dirty。用户已批准方案 A；实现与验收结果记录在同日 performance-next 报告。

## 已复现事实

在隔离夹具中通过真实 ACP 连续执行 30 次 session/new → session/delete，等待每次持久化删除清理队列归零。产品 state.json 的 sessions 最终为空，但官方原生注册表仍保留全部 30 个 Agent。强制 GC 后 heapUsed 从 64,114,072 增至 67,632,960 字节；关闭整个 Host 后原生 Agent 归零，heapUsed 回到 64,632,448。未调用模型；这组空会话样本不能估算大型会话的增长量，也不是多日压力测试。

证据：.local/performance-next-20261201/deleted-retention-1796100237756/result.json；复现：node --expose-gc .local/performance-next-20261201/deleted-session-retention.mjs。只读测试插桩观察注册表，不改变清理行为。

## 根因和 owner

Compat 的持久化删除 owner 先记录 tombstone，由 SessionDeletionCleanup 清理能力和日程；runtime/harness/driver.mjs 的 releaseNativeSessionCapabilities 只释放本地工具作用域。官方 dsh-api-session-controller 创建或恢复 Agent 时使用原生 AgentHandle，但只返回 agent，未提供对应会话的显式回收入口。AgentRegistry 的公开契约要求持有 handle.dispose() 的 owner 才能销毁 Agent；不得从下游直接删除注册表或调用裸 Agent 的上下文销毁。

## 推荐方案 A

在现有 hash 锁定的官方兼容契约机制中补充 API Session owner 的句柄管理与内部回收入口，不替换 Agent loop，不改 ACP wire：

1. 原生创建/恢复路径由原有 owner 保存其返回的 AgentHandle；不恢复已删除会话来获取句柄。
2. 已接受删除后的现有清理流程，在能力与日程清理完成后，请原生 owner 释放该已删除会话的句柄。持久化原始记录按现有规则保留，不改变 tombstone 和删除可见性。
3. 真实活动任务、后台 jobs、仍执行的子 Agent 不被强行终止；沿用清理 journal 的重试和关闭等待。具体原生句柄销毁顺序先按锁定 SDK 验证。
4. 只处理已删除会话。本轮不新增普通闲置会话 LRU、不重写持久化、不新建另一套生命周期状态机。
5. 修改 owner 地图与三语记录，锁定上游源码摘要；升级时必须复核契约。

验收：真实 ACP 删除后原生注册表归零；读取过大工具结果的会话删除后 GC 回收；活动会话/子任务/job 不被误杀；重复删除、清理失败重试、重启恢复、Host 关闭和官方会话恢复回归。使用离线模型夹具，不消耗新增额度。

## 替代方案与风险

B：保留当前实现，仅说明退出应用后回收。实现成本为零，但长时间运行的内存保留未解决。

不采用定期重启 Host、直接删除 registry 项、从其他模块强拆 Agent scope：会破坏其他会话、原生完成/关闭语义或所有权。

A 需要维护一个新的原生内部回收契约，存在上游版本耦合；迁移边界以锁定源码及回归结果为准。仓库 AGENTS.md 要求新增核心抽象前提供方案及迁移边界；用户已明确批准 A，按此实施，无需重复审批。最终证据见同日 performance-next 报告。

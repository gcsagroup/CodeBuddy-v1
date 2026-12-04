# 插话权限与共享子智能体状态栏独立审查

审查结论：本次精确增量未发现阻塞问题。审查基线 HEAD `4f42f0d10e240af53d8f149f7eef1fa91872a7b1`，同一 dirty worktree；未改产品或正式测试，未启动/操作窗口。

## 权限边界

实际审查 `.local/research/supplement-approval-20261204/permission-fix.patch` 与当前调用链；当前 compat/driver 哈希与该切片 verification.json 一致。

- driver 只删补充输入标记的设置/传递，以及将原 allow 强制改为 ask 的覆盖分支；保留宿主策略结果校验、取消、显式 ask/deny 与原生 next 执行守卫。
- Compat 只移除 supplementReview 阻止许可复用的额外条件和审批卡历史 JSON；未把 ask_before、安全 requiresApproval 或 never_allow 改为可复用。
- 工具可用性、当前连接/审批 scope、设置改变后的复核仍执行。明确 ask 仍仅允许本次/拒绝；一般适用 scope 可选会话许可，未知选项不能变成授权。
- 子智能体审批策略为 never 且无适用许可时仍返回 APPROVAL_UNAVAILABLE；只读文件/引用目录和原生沙箱守卫保持。停止与未知审批异常不会授予执行或自动重放。
- 最近真实命令回执记录、原生 tool/result、executionReceiptContext 均未删除。UI 不再让用户看回执 JSON，并不等于模型失去真实回执。

已有切片回归日志核对为 26/26，通过范围包含原生权限、许可范围、并发授权隔离、子任务边界和停止继续。未把报告当唯一依据；核对了实际代码、哈希及原始日志。

## 共享状态栏

- 当前生产源码仅 BaseChat 一处实例化 RunningSubagents。组件只消费 AppLayout 所包裹的既有 SubagentCatalogProvider，不创建 provider/observer/新状态。
- 列表/子会话读取完成后，缓存中的原生 turn/start、turn/end 提供运行状态。组件排除错误、异会话、外部/未知条目，不扫描模型文案或工具名称推断运行状态。
- 头像与打开目标都使用同一 `first.id`，名称来自同条目的 memberSource/label。跨入口使用同一 SubagentAvatar，点击携带真实 childSessionId 和 revealLatest。
- 共享 grid 左右各一列；单项占满一行，空行隐藏；两侧都使用 text-sm、24px 图标槽与36px活动行高度。长名称截断并有完整 title。减少动态效果的设置有 CSS 支持。

## 独立验证

1. `node --test runtime/tests/execution-receipts.test.mjs`：exit 0，6/6，通过真实本地 Harness 请求夹具，确认当前原生请求和后续轮能看到匹配工具结果/进程退出回执，并保持跨轮来源。未用线上 Key。
2. 现有 WorkspaceSubagents 的 exact-running-members 用例：exit 0，1/1，通过头像、目标ID、共享读取数、错误回退及异会话隐藏断言。
3. 仅隔离 loader 在内存中将 `!snapshot?.error` 反向，不改产品文件；同用例 exit 1，正确检出回归。证明该用例不是始终为绿的静态断言。探针配置仅在本目录，未影响正常测试入口。

日志：`review-receipts.log`、`review-running-current.log`、`review-running-mutation.log`。

## 限定

这是静态与局部夹具验证，不能替代 root 的真实窗口排版、点击、正常插话及原本应审批操作复测。沿用既有轮询缓存，状态有既有观察间隔，未新增即时性承诺。当前其他 dirty 改动不在本次权限精确增量审查结论内。

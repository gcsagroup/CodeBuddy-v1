# 性能与稳定性继续优化 — 2026-12-01

本轮已实现并验收，整体性能目标仍未全部达标。模型对照仅两组各一次，全部正确产出；代码任务耗时仍增加，存在重复验证。不得把该小样本写成稳定的普遍提速或旧 600 次评测的新成绩。

Revision `77db4b63cb9bdef191d3ba9bb60142bf36373adb`; dirty `main`, `D:/CodeBuddy-v1`. Runtime digest `403a61e1e230a0e1028b51d12fb77cf21f052538e7642d5ec33da350d01cf571`; ASAR `329f9bcfc19c8d0882a5054e0029f89f9429bcb98dc6f27904fee8d80093d410`. [Installer](../ui/desktop/out/make/inno.windows/x64/build-S1HxQk/CodeBuddy-Setup.exe).

本轮改动：在原消息列表提交回调后，由 BaseChat 的布局阶段定位末尾并解除遮罩，去掉连续两帧等待。原日志出现 DOM 已提交但遮罩继续等待约 2 秒；新回归暂停动画帧仍能在真实列表提交后就绪，列表未提交、工作区重验和旧会话回调仍不允许提前放行。[React 官方布局阶段说明](https://react.dev/reference/react/useLayoutEffect)说明布局副作用可在绘制前完成，复用现有组件生命周期，无新增调度或权限 owner。

配方、迁移、导入与计划任务的产品 YAML/Nunjucks 解析器改为首次使用时加载，保留模板白名单、大小与别名上限等校验。五组交替的完整本地服务启动均值 1708.84 → 1628.92 ms（约 -4.7%），只是小幅收益。模板首次使用、YAML 往返及危险模板拒绝在实际暂存包验证通过。主 Agent 提示改为仅在阻塞下一步时预查、复用有效回执、不因等价格式重写；未替换官方 Harness 核心，未降低用户默认极致努力或动作权限。

| 指标 / Metric | Before (ms, all rounds) | After (ms, all rounds) | Median before → after |
|---|---|---|---|
| 启动 / Startup | 3810, 2831, 3716 | 4890, 2600, 2782 | 3716 → 2782 |
| 首次打开 / Open | 2580, 2621, 4339 | 3373, 2559, 2668 | 2621 → 2668 |
| 重开 / Reopen | 669, 483, 4218 | 774, 423, 474 | 669 → 474 |
| 刷新 / Refresh | 2404, 2391, 2436 | 2574, 2465, 2506 | 2404 → 2506 |

三轮均包含首次打开、重开与刷新；同一个隔离 profile 的第一轮与后两轮再次启动分开保留，不能当成三次全新冷启动。对照取本轮修改前的完整候选，不与上一报告的不同条件混算。DOM 提交到解除遮罩：中位数 161 → 104 ms (max 2006 → 134 ms)。所有原始样本保留，正常退出，无强杀。

| Task | Time before → after (s) | Tokens before → after | Requests before → after |
|---|---|---|---|
| json-summary | 26.88 → 24.51 | 55,609 → 29,198 | 8 → 5 |
| code-repair | 18.94 → 23.37 | 56,309 → 51,691 | 8 → 8 |

模型 `deepseek-v4.1-flash:1017`，主 Agent max/32000，标题 512；ACP 与桌面主 Agent 配置一致，四次均通过独立产物校验，失败不重跑，本轮额度已用完。合计 Token 111,918 → 80,889（-27.7%），耗时 45.82 → 47.88 秒（+4.5%）。缓存 Token 83,328 → 48,256，不能据此宣称费用下降。JSON 工具阶段 11.09 → 5.84 秒，模型阶段 15.11 → 18.23 秒；代码工具阶段 8.85 → 11.96 秒，模型阶段 9.27 → 10.66 秒。JSON 仍有等价格式重写，代码仍有末尾重跑；不能全归因于网络。真实模型验证通过 ACP 执行，桌面验收使用真实历史与离线夹具，没有额外发送模型任务。

相关回归最终退出码均为 0：解析器等 76 项；启动与导入 15 项；启动、回执与原生释放 16 项；120 次大历史压力覆盖的 5 项；UI 27+8 项；类型检查与目标 lint。首个 UI 运行 34/35，错误状态测试在异步检查结束前读到了暂时仍显示但已禁用的输入框，改为等待该状态落定后受影响 27 项通过。测试没有放宽禁止发送或隐藏断言。新解析器回归的编辑中断重复声明也已修复并重跑。

真实桌面完成 3 轮计时、80 轮切换/刷新（60 次重开、20 次刷新）、工作区缺失与重试、隔离会话删除及重启后持久化检查；2514 条历史完整保留。打开、重开、刷新及压力末轮的末尾位置断言通过，未出现页面错误或监听器警告。压力测试与安装器压缩并行，仅性能计时在其后单独执行。堆检查：{"first": 57360280, "cycle20": 57015360, "cycle80": 59390448, "afterIdle": 59749676}；已识别 IPC 通道各保持一个监听器。原生 120 次后只保留预设一个对照会话，第20轮 68.89 MB、第120轮 70.94 MB。5000 次模板渲染及500次拒绝后堆约13.13 MB、模块数24稳定。这些有限路径没有发现持续累积，不保证多日运行或其他工具无泄漏。


```text
node --test runtime/tests/recipe-execution.test.mjs runtime/tests/library.test.mjs runtime/tests/library-compat-integration.test.mjs runtime/tests/schedules.test.mjs runtime/tests/legacy-migration.test.mjs runtime/tests/capability-import.test.mjs
node --test runtime/tests/harness-server-startup.test.mjs runtime/tests/capability-import.test.mjs
node --test runtime/tests/harness-server-startup.test.mjs runtime/tests/execution-receipts.test.mjs runtime/tests/native-session-release.test.mjs
node --expose-gc .local/performance-followup-20261201/native-history-soak.mjs
node ui/node_modules/vitest/vitest.mjs run --root ui/desktop --maxWorkers=1 src/components/BaseChat.readonly.test.tsx src/components/ProgressiveMessageList.files.test.tsx
# After fixing the asynchronous assertion, rerun the affected 27-test BaseChat target.
# cwd=ui/desktop:
node ../node_modules/typescript/bin/tsc --noEmit
node ../node_modules/eslint/bin/eslint.js src/components/BaseChat.tsx src/components/BaseChat.readonly.test.tsx --max-warnings 0
# cwd=repository:
node scripts/build-harness-windows.cjs --installer=inno
node .local/performance-startup-20261201/desktop.cjs quiet-after normal 0 3 none after keep
node .local/performance-startup-20261201/desktop.cjs soak normal 80 1 heap after keep refresh
node .local/performance-startup-20261201/desktop.cjs missing missing 0 1 none after keep
node .local/performance-startup-20261201/desktop.cjs delete normal 0 1 none after delete
```


以上 node 使用已有 24.20.0 完整路径，未安装依赖。构建来源为当前既有工作区；新候选已打包但未安装、发布、提交或推送。先前就绪后主动 flush 编译缓存方案首次启动更慢，已撤回；Node 正常退出可保存缓存，旧强杀验收的空缓存不能作为产品缺陷。中途为纳入加载修复停止了一次尚未完成的本轮构建，未将其当作验收产物。

本轮文件（其他既有 dirty 改动保留）：

- `runtime/harness/driver.mjs`
- `runtime/recipe-execution.mjs`
- `runtime/library.mjs`
- `runtime/schedules.mjs`
- `runtime/legacy-migration.mjs`
- `runtime/capability-import.mjs`
- `runtime/tests/harness-server-startup.test.mjs`
- `ui/desktop/src/components/BaseChat.tsx`
- `ui/desktop/src/components/BaseChat.readonly.test.tsx`

剩余：启动收益有限，任务时间没有稳定下降，模型仍可能多走步骤；自动扫描新安装工具的问题本轮按性能任务继续要求保持暂停，未宣称修复。旧600次模型尝试、原始判题结果未改写。保留必要证据与产物，验收进程/窗口已关闭。

[完整机器回执 / Full receipts](../.local/performance-startup-20261201/final-comparison.json) · [源码与产物 / Source and artifact identity](../.local/performance-startup-20261201/artifact-identity.json) · [Heap checks](../.local/performance-startup-20261201/heap-final-receipt.json)

跨轮稳定性补充：上一轮优化后 JSON 为30,007 Token、代码为36,059 Token；本轮对应为29,198和51,691。它们是不同时间的单次样本，不能作严格因果对照，但已经说明本轮配对下降不等于跨轮稳定下降。提示调整保留为已测候选，尚未证明稳定降低成本或步骤。

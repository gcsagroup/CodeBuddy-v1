# 刷新与会话菜单优化试验：未通过，已撤回

本轮没有新增可交付的提速代码。候选通过功能测试，但真实桌面刷新未改善、菜单首次打开变慢，已精确恢复两个文件，不将失败试验保留为“优化”。上一轮 Shell 编译复用及其他既有修改未动。

## 调查与候选

当前工作区 `D:\CodeBuddy-v1`，`main@77db4b63cb9bdef191d3ba9bb60142bf36373adb`，开始时 197 条 dirty 状态记录。使用当前源码、官方 `scripts/start-harness-preview.cjs`、已有隔离 profile 和 2514 条消息的长会话，没有新增模型调用。

修改前独立三次刷新为 6389 / 8214 / 7148 毫秒，对应后端历史加载约 298 / 389 / 571 毫秒。带 CPU 采样的一次刷新中，历史 store 处理累计 161 毫秒；React JSX 创建、组件构建及布局仍有开销。`SessionActionsContextMenu` 出现在采样栈内，但这不是它主导全部延迟的证明。首次开发预览在 Forge 构建阶段有明显等待；不把开发构建时间当作安装版启动数据，也不据此修改构建环境。

候选仅改 `ui/desktop/src/components/SessionActionsHeader.tsx`：推迟创建从未打开的会话菜单内容和相关弹层，首次打开后继续保持原来的挂载和关闭行为。追加测试位于同名 `.test.tsx`，验证未使用行不创建日志弹层、选定行首次菜单、重命名取消及再次打开。没有改变权限、持久化、协议、模型提示或努力级别。

## 真实桌面交错对照

同一个真实 Electron 进程，顺序 before / after / after / before / before / after。每次切换仅限候选文件，核对当前 SHA-256 属于已记录版本，再预热并刷新计时。没有并发运行类型检查或编译验收任务。测量包含实际历史可见、输入框可用和加载遮罩消失；每轮末尾距离均小于 4 px，菜单及重命名取消完成。各三次、小样本且机器其他负载未隔离，不宣称统计显著性。

| 指标（毫秒） | 修改前各轮 | 候选各轮 | 中位数变化 |
| --- | --- | --- | --- |
| 刷新 | 6376 / 6027 / 6670 | 6487 / 7502 / 6264 | 6376→6487，+1.7% |
| 重开会话 | 2919 / 2946 / 2570 | 2953 / 3071 / 2822 | 2919→2953，+1.2% |
| 首次菜单打开 | 478 / 394 / 424 | 546 / 547 / 513 | 424→546，**+28.5%** |

不能用减少未使用组件的静态推断，代替这些实际结果。候选没有满足保留条件。各轮在重开后采样的 DOM 节点均为 872、监听器均为 735；这是有限采样，不是多日零泄漏证明，也不能证明首次峰值内存没有变化。

## 实际命令、失败与恢复

已有 Node 24.20.0；前端命令 cwd 为 `ui/desktop`。

- `node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/components/SessionActionsHeader.test.tsx src/components/DiagnosticExportDialog.test.tsx src/components/Layout/NavigationPanel.test.tsx src/components/Layout/NavigationPanel.startup.test.tsx`：退出 0，54/54 通过。
- `node ../node_modules/typescript/bin/tsc --noEmit`：退出 0。
- `node ../node_modules/eslint/bin/eslint.js src/components/SessionActionsHeader.tsx src/components/SessionActionsHeader.test.tsx --max-warnings 0`：退出 0。
- 仓库 cwd：`node .local/performance-session-20261201/profile.cjs`：退出 0，采样完成。
- `node .local/performance-session-20261201/compare.cjs`：退出 1。六轮计时已经完成；最后日志导出收尾使用了错误按钮文案“保存此预览”，实际翻译为“保存这份预览”，定位超时。不能把整条脚本记为产品 E2E PASS。候选已因性能不通过而否决，没有重跑六轮或为此保留候选。
- 恢复两个文件后 `git diff --exit-code -- ui/desktop/src/components/SessionActionsHeader.tsx ui/desktop/src/components/SessionActionsHeader.test.tsx`：退出 0。文件内容与开始时快照逐字节相同，没有覆盖其他 dirty 修改。恢复后的校验不冒充新增功能测试。

恢复 SHA-256：组件 `11eb24434bef638aeba76c01754d4486153c5b5757277aba45881660f459a452`；测试 `de4e446f675c8f4ec406fd6bafe9e6f288f0e776dc63a7a06e3403686586241d`。证据、两版源码、CPU 采样和决定保留在 `.local/performance-session-20261201/`，其中 `decision.json` 明确标记 rejected-and-restored。两个预览均正常关闭，桌面退出 0；没有留下实验窗口。

## 结论边界

功能测试通过不代表性能通过；局部 CPU 热点不代表修改它就会使完整流程变快。本轮拒绝候选，没有新增提速收益，也没有把等待转移到首次点击后继续交付。

启动、刷新、真实 Token 和模型任务时间仍需改善，当前证据不能承诺所有任务都能显著变快。已有失败指引保持撤回，未降低验证要求或擅自减少努力级别。没有消费付费模型额度、重跑旧 600 次评测、安装依赖、打包、更新用户安装版、提交或推送。本轮最终新增仅为三语试验记录及不提交的本地证据。

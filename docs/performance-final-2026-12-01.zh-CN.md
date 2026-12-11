# 性能优化最终验收记录

工作目录：D:\CodeBuddy-v1；分支 main；基线 77db4b63cb9bdef191d3ba9bb60142bf36373adb，加原有及本批未提交修改。仅本地构建与隔离测试，不修改现有安装、不推送、不重跑原 600 次模型评测。

## 实际优化

- runtime/compat.mjs：历史图片准备最多四条并行，保留去重、有序回放和无图片同步路径。
- ui/desktop/src/acp/adapter/shared.ts：复用消息快照弱引用索引；前轮局部基准中位数 298.45 → 129.60ms。
- ui/desktop/src/acp/chatSessionStore.ts：同一不可变历史列表复用已发布消息列表，每个读取者仍得到独立数组。2500 条消息、1500 次读取、7 轮局部基准，中位数 73.96 → 4.57ms。此为重复读取开销，不代表整个应用加速比例。
- runtime/harness/shell-description-contract.mjs、sdk-budget/shell-description-patch.mjs、index.mjs、windows-preparation-contract.mjs：为缺少展示描述的 Shell 调用提供缺省，仍校验命令、类型及执行权限，减少确定性的无效重试。
- 正式打包进一步发现 Windows 描述兼容层误加载未随包分发的 Bash。已修正为 Windows 由既有 PowerShell 合同处理、其他平台仅加载 Bash，并增加无 Bash 包的隔离启动回归。发行验证直接执行不带 description 的真实 Shell 命令。
- scripts/stage-harness-distribution.cjs：按 UI 依赖实际归属暂存 smol-toml、yaml、zod 及依赖闭包。原先将能力导入使用的 smol-toml 错当 Harness 依赖导致打包失败；不改动其他未提交能力导入功能、不安装依赖。隔离暂存回归验证真实 TOML 往返、YAML 和 Zod，解析路径均落在暂存目录。
- HarnessConversation.test.tsx：修正过时的组合文字断言，验证独立停止回执、两分钟实际耗时与折叠状态。产品行为未为测试改变。
- NavigationPanel.tsx、pets/petMain.ts：真实打包版发现窗口早于宠物 IPC 注册而发出初始查询，产生未处理拒绝。导航保留原有会话状态并处理这次可选查询失败，宠物 owner 在初始化完毕后通过既有 pet-changed 发布真实初始快照；不增加轮询，不阻塞主窗口，不把查询失败当作任务状态。新增相应组件与 owner 回归。

## 自动验证

以下均使用已有 Node 24.20.0，证据在 .local/performance-final-20261201。每项测试均使用隔离夹具；本地模拟服务不代表真实模型效果。

| 项目 | 结果 | 日志 |
| --- | --- | --- |
| 相关 ACP、历史、启动、工具发现、技能及 Shell 合同 | 74/74，退出 0 | runtime.log |
| 快照、通知适配、会话存储及控制器 | 174/174，退出 0 | frontend.log |
| App、后端健康、服务生命周期和启动诊断 | 50/50；同批旧对话断言失败另行修复 | startup-ui.log |
| 对话显示、停止回执、折叠和渐进加载修复后 | 120/120，退出 0 | conversation-ui.log |
| TypeScript --noEmit | 退出 0 | typecheck.log |
| 打包依赖闭包与真实隔离模块加载 | 4/4，退出 0 | packaging-tests.log |
| Shell 平台修复与工具发现补充回归（与前组重叠） | 22/22，退出 0 | shell-platform.log |
| 评测客户端离线回归 | 4/4，退出 0 | benchmark-offline.log |
| 宠物初始化、导航恢复及原有交互 | 41/41，退出 0 | pet-startup.log |
| 最后前端修复后的 TypeScript --noEmit | 退出 0 | typecheck-final.log |
| 本批 9 个 TypeScript 文件定向 ESLint | 退出 0 | lint.log |

主要命令：

```powershell
node --test runtime/tests/acp-contract.test.mjs runtime/tests/history-image-loading.test.mjs runtime/tests/history-list-latency.test.mjs runtime/tests/history-replay-compaction.test.mjs runtime/tests/harness-server-startup.test.mjs runtime/tests/tool-error-diagnostics.test.mjs runtime/tests/shell-description.test.mjs runtime/harness/test/tool-discovery.test.mjs runtime/harness/test/skill-discovery.test.mjs
node --test scripts/harness-dependencies.test.cjs scripts/ui-runtime-packaging.test.cjs
# ui/desktop 下执行
node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/acp/adapter/shared.test.ts src/acp/__tests__/sessionNotificationAdapter.test.ts src/acp/__tests__/chatSessionStore.test.ts src/acp/__tests__/chatSessionController.test.ts
node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/App.test.tsx src/backendStatus.test.ts src/__tests__/harnessService.test.ts src/components/HarnessConversation.test.tsx src/startupDiagnostics.test.ts src/startupDirectory.test.ts
node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/components/HarnessConversation.test.tsx src/components/ProgressiveMessageList.test.tsx src/components/ProgressiveMessageList.process.test.tsx
node ../node_modules/typescript/bin/tsc --noEmit
```

## 正式构建与产品验收

使用 README 正式入口 node scripts/build-harness-windows.cjs --installer=inno。首次退出 1，原因是 UI 依赖归属错误；第二次退出 1，真实暂存验证发现 Windows 错误加载 Bash。两者修复后第三次构建退出 0，但真实窗口验收发现宠物初始化竞态，因此该包不作为最终交付。修复后第四次正式构建退出 0，最终包真实桌面验收通过。

上轮旧安装版 Playwright Electron 启动器超时已定位：真实 D:\CodeBuddy\CodeBuddy.exe 的 EnableNodeCliInspectArguments fuse 为 DISABLE（installed-fuses.json）；Playwright 启动器使用 --inspect=0 并等待 Node debugger。当前脚本启动真实候选程序并通过浏览器 CDP 控制窗口，不修改发行 fuse。这个自动化超时与后端首次读取耗时是两件事。

第三次候选的历史首次打开、重开、刷新均显示 2514 条消息，但捕获 desktop-pet 未注册的异常，明确记为失败。该轮后台同时压缩安装包，其 4.97 秒启动、3.44 秒历史打开、0.68 秒重开和 2.31 秒刷新不作为空闲性能基准。失败日志和截图保留，最终修复验收写入独立目录，不覆盖失败记录。

最终产品验收在打包结束后进行，使用包内 CodeBuddy.exe、独立 profile 和真实历史内容（2514 条消息、1219 条工具结果）。两轮正常打开、重开、刷新均通过，另一次工作目录丢失与重试通过；页面异常为空，真实宠物 owner 已就绪，所有测试程序已关闭。已人工查看正常及错误恢复截图。此夹具复用客户导出的会话内容，并由原生 owner 新建权限状态；缺少原客户原生执行日志，不认证旧任务检查点续跑。未请求模型或重执行历史工具。

| 实际窗口计时 | 第一轮 | 第二轮 |
| --- | ---: | ---: |
| 进程启动至历史入口可见 | 5.19 秒 | 6.05 秒 |
| 点击历史入口、选择会话至内容和输入框可见 | 5.15 秒 | 4.64 秒 |
| 热重开同会话 | 0.96 秒 | 0.59 秒 |
| 刷新至内容和输入框可见 | 3.36 秒 | 3.47 秒 |

应用自身 load_start → visible_commit 分别为 4287/3844ms，热重开 251/186ms，刷新 2033/2924ms。它不包含全部自动化点击与等待，不能与上表混用。两轮仍有明显波动；与早期开发版或旧安装版不是严格控制变量的启动对照，不能给出稳定整体加速比例，重启操作系统后的冷启动未验证。

命令均退出 0：

```powershell
node .local/performance-final-20261201/packaged-acceptance.cjs packaged-final
node .local/performance-final-20261201/packaged-acceptance.cjs packaged-missing missing
node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/pets/petMain.test.ts src/components/Layout/NavigationPanel.test.tsx src/components/Layout/NavigationPanel.startup.test.tsx
node --test runtime/tests/shell-description.test.mjs runtime/harness/test/tool-discovery.test.mjs
python E:/CodeBuddy-Bench-20261123/agent-comparison-150-20261125/optimization-20261130/test_offline.py
```

前两条对应 packaged-final/packaged-acceptance.json、packaged-missing/packaged-acceptance.json。组件命令在 ui/desktop 下执行，其余在根目录执行。真实发行验证还通过原生会话、不带 description 的 Shell、Office、代码导航、内置 MCP 发现/调用、合成凭据保护及兼容服务启动；不包含独立桌面输入工具验收。

最终本地候选 1.43.21：`ui/desktop/out/make/inno.windows/x64/build-DpyrKj/CodeBuddy-Setup.exe`，305310854 字节，2026-12-01 10:34 北京时间生成。安装器 SHA-256 `d60a63e048e67777e6fe635d5bee3860c92943862ececa90f982836374e8370d`；app.asar SHA-256 `e68874430e21ecb3790a412f97bef9f4c43ea252e46358ff08e25e015cc4accc`；Harness sourceDigest `e1d07450261be7d8c2585a3fb9009eac7ce80199247b494da5587bc1150ef236`。后者只标识 Harness 分发内容，前端以 app.asar 哈希和本批源码清单共同标识。

安装程序未执行，没有升级 D 盘或 Program Files 中的现有安装。验收对象是该安装器的实际打包输入，未覆盖安装/升级/卸载、macOS/Linux 或全仓无关功能；本批相关自动化、原生发行检查和 Windows 产品场景已通过。未提交或推送任何变更。

补充完整性验证：`node .local/performance-final-20261201/finalize-evidence.mjs` 退出 0。两种场景关闭后持久化的全部 3125 条更新均与原始会话导入投影逐项相等，2514 条消息保留；安装器和实际验收 app.asar 的 SHA-256 与构建回执相等。本批 20 个源码/测试文件哈希及 revision 见 final-receipt.json，保留其他未提交改动清单见 git-status-final.txt。

清理状态：测试应用与构建进程均已退出。自动审批拒绝删除本轮三个废弃 target/harness-package-* 目录及 build-s5L5MA 旧候选，返回 blocked by policy，未提供具体原因；没有尝试绕过，故这些废弃产物仍保留，不能算清理完成。最终交付目录仅为 build-DpyrKj。

## Token 与任务耗时

用户已明确授权三组真实模型前后对照。使用原评测既有连接信息，仅在代理进程内使用，不输出或复制凭据。六次返回模型均为 deepseek-v4.1-flash:1017，实际发送 max_tokens=32000、reasoning_effort=max；每次独立新会话和工作目录，不覆盖历史尝试。

对照使用同一当前源码，仅在实验进程内关闭／启用本批 Shell 描述缺省，不是重跑历史版本。每组一次，顺序为第一组 before/after、第二组 after/before、第三组 before/after。独立校验文件内容、JSON 分类合计及 Node 求和函数的空数组、负数和普通输入。六次全部通过。首次本地预检缺少输出容量声明，在 HTTP 请求前被拒绝，0 请求、0 用量；原记录保留，修正实验配置后使用新目录。

| 场景 | 请求数前→后 | 总 Token 前→后 | 耗时前→后 |
| --- | --- | --- | --- |
| 明确复现缺省 description | 5→4 | 40156→31963 | 10.23→11.82 秒 |
| 常规 JSON 汇总 | 5→5 | 37811→37666 | 9.70→9.90 秒 |
| 常规代码修复与验证 | 9→8 | 80009→71832 | 20.92→19.90 秒 |
| 合计 | 19→17 | 157976→141461 | 40.85→41.62 秒 |

该小样本总 Token（含缓存输入）减少约 10.45%，总耗时未改善。实际 isError 工具回执确认：复现组基线多一次 description 必填拒绝；普通代码修复组基线多一次读取不存在的 package.json，不能将后一差异直接归因于描述缺省优化。复现组包含刻意省略描述的测试指令，不代表日常任务分布；单次采样、服务缓存、模型随机性及本机同期打包 I/O 都限制因果推广。不能声称所有任务稳定减少 10.45% 或更快。原始服务用量、模型身份、请求预算和独立校验见 model-summary.json 与 model/*/*/result.json。保留按需工具发现、历史、权限、压缩事实及官方执行核心；没有使用模拟服务或字符数冒充真实 Token。

原评测 headless 工具暴露、未知带 ID 请求回执、超时保留候选及来源审计改动另存于 E:\CodeBuddy-Bench-20261123\agent-comparison-150-20261125\optimization-20261130；原成绩未覆盖。视觉服务能力核验与参考来源隔离未因本轮性能测试而自动认证。

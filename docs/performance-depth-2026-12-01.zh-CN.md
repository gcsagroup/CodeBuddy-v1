# 深度性能与长任务稳定性验收

工作目录 D:\CodeBuddy-v1，main@77db4b63cb9bdef191d3ba9bb60142bf36373adb，加原有及本批未提交修改。沿用当前工作区，不新建分支、不安装依赖、不推送、不修改现有安装。证据目录：.local/performance-depth-20261201。本文继续上轮性能工作，不能将上轮候选或旧进程视为本批验收。

## 实际问题与修复

1. **重复写入整份历史。** 真实桌面 WebSocket 记录显示，启动、重开和刷新会调用 config/extensions/add。RuntimeSettings.saveExtension 发现配置相同后虽然返回 false，仍通过未限定字段的 store.update 复制并写入整个状态。改用既有分字段事务和 skipUnchanged；普通扩展同步只处理 extensions、retiredExtensions，聊天安装仍在同一事务内包含 sessions，保留回滚、权限与订阅失效规则。未改保存格式、持久化强度或权限 owner。
2. **历史通知产生无人读取的快照副本。** chatSessionStore 的通知回执原先立即复制消息列表。现在捕获不可变消息版本，在读取 messages 时才生成该快照的独立数组。旧快照即使延迟读取，也不会看到后续流式修改；消息、工具结果和完成边界不裁剪。
3. **打开过的历史无限留在渲染进程。** 原缓存只在删除会话时释放。现在在原 Map 内淘汰最久未用的无人订阅、已空闲历史，保留最多八个旧空闲会话及当前写入项，旧空闲消息合计上限 20000。运行中、加载中、等待权限/输入/取消、工作区待确认及有订阅的会话不淘汰。磁盘历史不删除，重新打开走原加载链路。这是可重载展示缓存，不是原生执行状态迁移。
4. **启动提前加载图像原生库。** inspect-image 注册工具时即导入 sharp，哪怕没有图片任务。改为实际分析图片时加载，正常校验与真实像素处理保持不变。
5. **长图上下文的重复文字与临时索引。** image-context 原先为所有历史图片建立索引数组、Set 和嵌套 Map，并为每张省略图片重复长提示。改为两遍计数/投影，保留最近八张图片、原文、路径及逐图位置，缩短省略提示，仍说明原图保留、并非生成失败、按需 read_image、不得重新生成。没有删持久化历史，也没有降低模型预算或替换 Harness。

## 已执行的离线对照

| 项目 | 修改前 | 修改后 | 范围 |
| --- | ---: | ---: | --- |
| 同一 19 MB 状态，重复同步相同扩展 12 次 | 3524.48 ms，12 次写入 | 5.69 ms，0 次写入 | 真实 Store，历史逐项相等 |
| 2514 条消息完整回放，七轮中位数 | 1283.65 ms | 402.51 ms | 同一真实历史，最终消息摘要相等 |
| 图像工具注册模块导入，五个新进程中位数 | 146.37 ms | 17.80 ms | 不等于整个应用启动时间 |
| 连续打开 120 个各 600 条消息的空闲会话 | 保留 120 个，新增堆 75.09 MB | 保留 9 个，新增堆 6.09 MB | 强制 GC 后的隔离测试进程 |
| 旧快照对象实际回收 | 0/120 | 111/120 | WeakRef + GC，当前缓存仍保留 |

内存测试还完成 12 轮、每轮 2000 条消息的创建/释放，修改后回收后堆从约 118.98 MB 到 119.04 MB，未见同规模重复操作引起的持续增长。这里不将缓存占用直接叫作不可回收泄漏，不把有限压力测试当作多日运行保证；正在执行的大任务仍需要保存其合法历史，未设置破坏内容的硬内存截断。

对照脚本仅在隔离测试进程加载本批修改前的文件或精确关闭本批变更，不切换/回写工作区源码。早期 replay-before.log 与最终受控重测区分；以 replay-before-controlled.log、replay-before.json 和 replay-after.json 为最终局部对照。脚本首次语法错误已修正，未触及产品或模型请求。

## 自动验证与命令

已有 Node 24.20.0；没有下载或安装工具。

- `node --test runtime/tests/extension-sync-latency.test.mjs runtime/tests/settings.test.mjs runtime/tests/session-extensions.test.mjs runtime/tests/chat-install.test.mjs runtime/tests/capability-import.test.mjs runtime/tests/harness-server-startup.test.mjs runtime/tests/image-context.test.mjs runtime/tests/development-tools.test.mjs`：39/39，退出 0。
- ui/desktop：`node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/acp/adapter/shared.test.ts src/acp/__tests__/sessionNotificationAdapter.test.ts src/acp/__tests__/chatSessionStore.test.ts src/acp/__tests__/chatSessionController.test.ts`：176/176，退出 0。
- ui/desktop：`node ../node_modules/typescript/bin/tsc --noEmit`：首次新增测试使用 Array.at 不符合当前 target，已改为索引，最终退出 0。
- 定向 ESLint：chatSessionStore.ts、chatSessionStore.test.ts，退出 0。定向 git diff --check 通过。
- `node ui/node_modules/vitest/vitest.mjs run --config .local/performance-depth-20261201/stability.config.mts --maxWorkers=1`：before/after 各 1/1，退出 0；这是缓存及回收压力测试，不是计费模型长任务。

## 模型与产品验收

用户另行授权三组原评测模型对照，独立记录，不覆盖先前三组或原 600 次评测。普通 JSON、代码修复作为无图片对照，长图回执组只测生成的文字回执，明确排除模型视觉能力结论。服务凭据仅在代理内存使用，不输出或复制。结果及本批真实产品构建验收见下文。

### 新增真实模型对照（六次全部通过）

实际返回模型均为 deepseek-v4.1-flash:1017，maxTokens=32000、reasoningEffort=max。只在 before 进程内加载本批修改前的图片投影，其余源码相同；两组无图任务是波动对照。每项只有一对，不具备统计归因能力。

| 任务 | 总 Token 前→后（包含缓存读取） | 耗时前→后 | 请求数前→后 |
| --- | ---: | ---: | ---: |
| JSON 汇总 | 37837→38134 | 10.87→11.36 秒 | 5→5 |
| 代码修复 | 57031→81872 | 14.59→20.29 秒 | 7→9 |
| 文字图片回执 | 78273→79692 | 15.39→18.72 秒 | 6→7 |
| 合计 | 173141→199698（增加 15.34%） | 40.85→50.37 秒（增加 23.31%） | 18→21 |

缩短提示让生成回执从 24937 降至 14953 字节（减少 40.04%），两边实际请求均读到全部 64 个省略标记；紧随读取回执的请求，输入加缓存读取从 12366 降至 10499 Token（减少 15.10%）。但 after 先读了尚未写入的 summary.json，再写入并重读，比 before 多一轮。代码 after 额外读取验证技能并多次执行命令。因此本轮**未证明任务总 Token 或任务总耗时下降**，不能将短提示等同整题收益，也不能从无图控制任务的波动推断图片投影造成退化。没有为单题加字符串控制规则、关掉验证或降低推理预算。六次任务已用完本轮额度，没有追加重试。

JSON/回执均独立检查输出字段；代码另用 Node 验证空数组、负数、普通输入，退出 0。结果、逐请求计量及工具回执见 `.local/performance-depth-20261201/model-summary.json` 和 `model/`；这些是新增实验，不是原始 pass@1 成绩。

## 本批文件与交付边界

产品修改：`runtime/settings.mjs`、`runtime/harness/image-context.mjs`、`runtime/harness/skills/media-quality/inspect-image.mjs`、`ui/desktop/src/acp/chatSessionStore.ts`。回归：`runtime/tests/extension-sync-latency.test.mjs`、`runtime/tests/image-context.test.mjs`、`ui/desktop/src/acp/__tests__/chatSessionStore.test.ts`。三语报告为 `docs/performance-depth-2026-12-01.*.md`。原有其他 dirty 修改保留，不归入本批新增修复。

`node scripts/build-harness-windows.cjs --installer=inno` 使用已有 Node 24 和项目入口。原生分发验收已验证会话创建、原生子进程、Office 载荷、代码导航、内置 MCP 发现与调用、隔离凭据保护及兼容服务。它的 `desktopInputVerified=false`，不能替代后面的真实桌面历史交互验收，也不表示电脑控制功能已完成全套验收。

本轮不安装、不覆盖 D:\CodeBuddy 或 C:\Program Files\CodeBuddy，不提交或推送。上一轮无用构建目录删除被自动审批以 `blocked by policy` 拒绝，未给出更具体理由；未绕过该拒绝，旧目录仍保留。当前有用的前后对照、测试 profile 和构建证据保留备查。

## 首轮候选的真实桌面验收（后续发现 IPC 泄漏，非最终候选）

完整 Windows 构建退出 0，约 15 分钟（运行时资源复制/校验、Electron 编译/打包、安装包压缩），这不是应用启动时间。新安装包：`ui/desktop/out/make/inno.windows/x64/build-HbOY5D/CodeBuddy-Setup.exe`，305288672 字节。运行时 sourceDigest：`4cd07d94f8bde546d5a3cc1ce2bc98bed8021b95a67a3304491844f1c3a9f041`；app.asar SHA256：`5d853b0c0e4d526e386da2d85b9444df4c0ad67db8e46ab4819a26c8a5be646d`；安装包 SHA256：`c5dde9cdf73d56b9da3a918e706aead77beb5ce43d4374b1cff762b96ed08566`。

通过真实打包 Electron 窗口、Playwright/CDP 操作历史列表、会话、刷新、重试，未修改 DOM 伪造状态；先核对包内运行时与当前源码一致。普通历史两轮及缺失工作区一轮均通过，进程已关闭，页面错误为 0，没有调用模型。截图已查看：正常历史可见、输入框可用；缺失工作区正确提示不匹配，重试后没有永久加载或误入历史执行。

| 真实桌面指标（两轮平均） | 前 | 后 | 变化 |
| --- | ---: | ---: | ---: |
| 进程启动至历史入口可见 | 4446.82 ms | 4418.80 ms | -0.63%，未证明明显改善 |
| 点击长会话至内容与输入框可见 | 3945.68 ms | 3075.10 ms | -22.06% |
| 重开同一会话 | 771.21 ms | 675.25 ms | -12.44% |
| 刷新并恢复会话 | 3943.79 ms | 3406.40 ms | -13.63% |

每轮恢复 2514 条消息，首屏虚拟化显示 16 个回合；不能用首屏数量代替全历史数量。额外两轮各 8 次重开，GC 后堆首尾增加约 1.04 MB 和 0.92 MB，不能仅凭这 8 次宣布无泄漏，另做 80 次扩展检查。前后各两轮属于本机探索性测量，不是统计显著性或冷启动保证。启动和整题 Token/耗时目标未获得明显改善证据，不能宣布“全部优化到位”。

执行命令：`node .local/performance-depth-20261201/packaged-acceptance.cjs packaged-final`、`node .local/performance-depth-20261201/packaged-acceptance.cjs packaged-missing missing`，均退出 0。汇总见 `desktop-comparison.json`。本批未执行新安装/升级安装流程、多日模型任务或其他平台验收。

## 80 次重开后发现并修复的 IPC 订阅泄漏

首轮候选连续 80 次重开后，GC 后堆由 57050652 增至 60460272 字节，后段仍增长。因此继续采集第 20 次、第 80 次及空闲 15 秒后的堆快照，没有把 8 次回收测试写成无泄漏。

保留路径明确指向 IpcRenderer._events：set-initial-message、pet-open-session、pet-pause-session、pet-create-session、new-chat、open-shared-session 从各 41 个监听器增至 161 个；四个查找事件各从 21 个增至 81 个。preload 已提供关闭原注册代理的 disposer，但这些界面仍调用 off(channel, originalCallback)，跨 contextBridge 再传回调无法可靠保持注册代理身份。除了内存占用，还可能造成一次事件重复执行旧回调。

修复 10 个消费者组件、22 处注册/注销配对，全部使用现有 on 返回的取消订阅函数；不改变 preload 公共 API、事件内容、权限或 owner。文件：App.tsx、contexts/ThemeContext.tsx、pets/DesktopPet.tsx、pets/PetSettings.tsx、components/conversation/SearchView.tsx、components/ExtensionInstallModal.tsx、components/Layout/{AppLayout,NavigationContext,NavigationPanel}.tsx、components/ui/BackButton.tsx，均位于 ui/desktop/src。

新增 App、SearchView 重复导航/活动会话切换及卸载回归，mock 模拟 contextBridge 的代理身份及既有 disposer 合同。首轮测试中的新测试数量假设、mock 和 TypeScript 泛型错误已修正。AppLayout.panels 的旧“Collapse navigation”断言经隔离回退本批修改仍失败，随后仅更新测试为当前既有 Search conversations 行为：入口唯一、位于侧栏旁、点击打开对话搜索；不改产品设计，2/2 通过。最终 10 文件门禁为 103/104，重建负载期间一项启动测试未等到 reactReady；打包结束后原样单独复测 1/1、退出 0（其余 32 个 App 用例已在集中门禁通过，因此该次过滤跳过）。受影响 104 个组件用例均有最终通过回执，未宣称单次集中门禁 104/104 或全仓库测试通过。最终类型检查、定向 ESLint 退出 0。

证据：packaged-soak、packaged-heap、heap-comparison.json、heap-retainers.json、ipc-before.log、ipc-after.log、ipc-corrected.log、layout-baseline.log、types-ipc-final.log、lint-ipc.log。真实 Electron 新候选验收另列；源码变更后按 README 使用新暂存目录完整重建，首轮安装包不能证明这次修复。

最终新增门禁回执：ipc-final.log（103/104，退出 1）、startup-retest.log（原失败项 1/1，退出 0）、search-final.log（4/4）、layout-final.log（2/2）、types-delivery.log、lint-delivery.log。构建期间发生的单次启动测试失败保留为稳定性观察项，尚未确认产品回归。

## 最终候选、计时与长时交互结果

最终安装包为 `ui/desktop/out/make/inno.windows/x64/build-JJvcTY/CodeBuddy-Setup.exe`，305380771 字节，构建退出 0。仍是当前 main@77db4b63cb9bdef191d3ba9bb60142bf36373adb 加 dirty 修改，未提交、未推送、未安装。sourceDigest 仍为 `4cd07d94f8bde546d5a3cc1ce2bc98bed8021b95a67a3304491844f1c3a9f041`；最终 app.asar SHA256 为 `01c5d530278ed02b156b1c5463268329f5381925aac67b936191d1225cf77aa0`，安装包 SHA256 为 `ad7d36f6a83853f87461dd92b19dd2975fa6976d744709198cd417c2a5b5ff2d`。两者实际重算校验通过。

最终两轮计时在 `packaged-delivery`：哈希读取移至窗口关闭后，避免在计时前主动预热 app.asar。较早 `packaged-fixed` 的功能验收通过，但其计时因校验预热不作最终性能结论；记录保留。前一进程在 03:51:22 UTC 已关闭，正式计时在 03:51:27 UTC 开始，没有交叉运行。

| 最终桌面指标（两轮均值） | 修改前 ms | 最终 ms | 变化 |
| --- | ---: | ---: | ---: |
| 启动至历史入口 | 4446.82 | 4489.60 | +0.96%，没有改善 |
| 首次打开长会话 | 3945.68 | 3711.87 | -5.93% |
| 重开同会话 | 771.21 | 738.32 | -4.26% |
| 刷新恢复 | 3943.79 | 3539.98 | -10.24% |

这是本机小样本观察，不能用首轮更好的数字替代最终结果，也不能把局部重放提速 69% 宣称成整个界面提速 69%。同一 19 MB 状态重复扩展同步的零写入收益、快照延迟复制和空闲历史释放均已独立验证。

最终真实 Electron 80 次重开，加空闲 15 秒后：已识别的六个导航/消息事件和四个查找事件，在第 20 次和最终堆快照里均各 **1 个监听器**；旧版对应为 41→161、21→81。没有 MaxListenersExceededWarning 或页面错误。堆为首轮 56935320、第 20 次 58094876、第 80 次 59301760、空闲后 59302196 字节；剩余增长主要出现在代码/编译字节数组等快照分类，不能据此保证全进程恒定内存或多日无其他泄漏。确认的是本次 IPC 强引用链消除，以及独立 120 会话缓存压力测试的回收边界。

最终普通历史、工作区缺失、80 次重开三组均退出 0，截图已查看，测试窗口均关闭，没有模型调用。磁盘中 2514 条消息对应的 3125 条更新与原始导出的规范投影逐项相等。夹具采用新建的 owner 权限记录，原客户原生执行 journal 未包含在会话导出内；不把历史显示验收写成旧执行 checkpoint 恢复成功。

最终证据：`final-receipt.json`（37 个来源文件哈希及持久化逐项比较）、`native-distribution-receipt.json`、`desktop-comparison-final.json`、`heap-final-receipt.json`、`packaged-fixed-heap/heap-comparison.json`。三组原模型任务六次均通过，但本轮整题 Token 增加 15.34%、耗时增加 23.31%；**启动和整题 Token/耗时尚未达成显著改善，不宣称全部性能目标完成**。未运行多日任务、其他平台或安装升级验收。

最终追加命令（工作目录 ui/desktop）：
```text
node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/App.test.tsx src/components/conversation/SearchView.test.tsx src/components/ExtensionInstallModal.test.tsx src/components/Layout/AppLayout.test.ts src/components/Layout/AppLayout.panels.test.tsx src/components/Layout/NavigationPanel.test.tsx src/components/Layout/NavigationPanel.startup.test.tsx src/pets/DesktopPet.test.tsx src/pets/DesktopPet.composer.test.tsx src/pets/PetSettings.test.tsx
node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/App.test.tsx -t "mounts the window before model readiness"
```
仓库根目录：`node .local/performance-depth-20261201/packaged-acceptance.cjs packaged-delivery`、`... packaged-fixed-missing missing`、`... packaged-fixed-heap normal 80 1 heap`、`node .local/performance-depth-20261201/assert-final-heaps.mjs`，均退出 0。新增普通组件测试总计 104 项最终通过（含上述单项复测），与 39 项后端、176 项会话相关测试分开记录。

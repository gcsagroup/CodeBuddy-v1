# 启动、会话加载、任务耗时与 Token：最终续验

2026-12-01 · D:\CodeBuddy-v1 · main@77db4b63cb9bdef191d3ba9bb60142bf36373adb + dirty

本批实现、相关自动验证与真实 Electron 验收完成；刷新加载和所有任务稳定降低 Token/耗时的目标仍未完成。未新建分支、安装依赖、提交、推送或覆盖现有安装；保留其他未提交修改。以下三组新模型实验独立保存，不覆盖或重跑历史 600 次评测。

## 实际修改及职责

- `model-catalog.mjs` 使用官方 `/models` 子入口；单独导入优化和并行启动的两批六次桌面对照均无实质启动收益，证据分别保留在 desktop-import-only.json 和 desktop-parallel.json；已撤回并行启动改动。最终在既有 SDK 计量补丁内保留原生序列化，仅将 OpenAI HTTP 客户端加载放回真正的流式请求创建时。请求内容、预算、权限、就绪条件和原生模块身份保持不变。
- `tool-discovery.mjs` 在真实文件工具成功后提供已允许的文件工具组；验证技能提供检查工具。现有权限、角色、16 项上限与回合重置保留，不从用户文本猜测授权。
- 压短 verification-before-completion 技能及目录说明，复用当前产物的有效验证回执，保留相关检查和真实产品验收；附简体、繁体、英文。
- 按用户批准的方案 A，由官方 API Session owner 保留 create/resume/fork 的原生句柄，沿现有删除清理 journal 请求回收。子任务 owner 将准备期纳入现有 materializations，先保护活动任务、排队输入、后台 jobs，再沿原生 drain/dispose 释放。没有替换执行循环或改 ACP、权限和历史持久化语义。
- `driver.mjs` 清除已结束的配置串行链和已释放会话的计量引用；`server.mjs` 补齐真实懒加载代理的删除前空闲检查；`compat.mjs` 在异步准备遇到删除时返回会话 owner 的明确缺失结果。
- 新回归位于 `runtime/tests/native-session-release.test.mjs`；更新删除和工具发现测试。原生版本及 SHA 锁定记录在 `runtime/harness/PROVENANCE.json`，批准边界同步到权威地图。

## 真实桌面计时

同一当前构建，仅在本地测试产物中临时恢复旧 SDK 导入及 HTTP 客户端提前加载 作为前组，每次测完校验恢复。两组均没有运行时 hook，保留相同的回收修复和既有编译缓存机制。按前后、后前、前后交替，六次启动各用独立 profile；不是清空操作系统文件缓存的冷启动，也不是统计显著性证明。本批启动前组范围 3.77–6.32 秒，后组 3.84–4.03 秒，中位数 4.95→3.97 秒；前组波动明显，单对出现退化。刷新均值 3.37→3.50 秒，尚未改善。最初 NODE_OPTIONS 控制被 Electron 忽略，该无效对照保留但不纳入统计。完整样本、均值、中位数和范围见 desktop-comparison.json。

| 指标 | 前均值 ms | 后均值 ms | 变化 |
| --- | ---: | ---: | ---: |
| 启动至历史入口 | 5,012.21 | 3,947.87 | -21.24% |
| 首次打开 2514 条消息 | 3,599.19 | 3,393.91 | -5.7% |
| 再次打开会话 | 684.41 | 597.33 | -12.72% |
| 刷新恢复会话 | 3,369.71 | 3,496.09 | 3.75% |

## 真实原模型对照

模型 deepseek-v4.1-flash:1017；真实 ACP、桌面默认主 Agent、workspace-write，主请求 max/32000；计时为 session/prompt 完成耗时，会话创建、启动及独立结果校验不计入。六次均通过独立结果检查。包含辅助标题请求，使用服务端原始 usage；缓存输入是 prompt_tokens 的子集，没有重复相加。每题每版仅一次，网络、抽样和服务端缓存有变动；代码修复单项 Token 增加 6.93%，不能宣称所有任务都更省。 下表三组在最终 HTTP 客户端延迟加载修改前完成；新增首任务对照单独列出，不能混合两种不同控制变量来宣称最终版本稳定降低总耗时。

| 任务 | Token 前→后 | 耗时秒 前→后 | Token 变化 |
| --- | ---: | ---: | ---: |
| JSON 汇总 | 40,668 → 27,153 | 17.38 → 10.69 | -33.23% |
| 代码修复 | 39,818 → 42,579 | 18.53 → 12.55 | 6.93% |
| 文字回执汇总 | 57,386 → 32,777 | 26.51 → 23.1 | -42.88% |
| 三组合计 | 137,872 → 102,509 | 62.42 → 46.35 | -25.65% |

三组合计: requests 21 → 17; elapsed -25.76%.

## 最终客户端加载：追加原模型首任务对照

两次均通过结果校验，但后组增加两个工具回合：将数值 2.0 改写为 2，再重读文件。首次主请求 request_sent 为 24→150 ms（+126 ms），整题耗时增加不能全部归因于客户端加载，也不能从单对样本排除其他波动。这是实际退化，保留原始记录，不重试挑选好成绩。稳定减少所有任务的 Token/耗时仍未证实。

Token: 27,505 → 43,471 (58.05%); seconds: 9.1 → 16.67 (83.16%); requests: 5 → 7.

## 稳定性与内存

真实 ACP 连续删除 30 个会话：旧版残留 30 个原生 Agent，当前版本为 0，产品列表和清理队列也归零。120 轮大历史生成、释放、磁盘恢复、再次释放后，原生注册表始终只保留故意留下的 1 个对照会话；第 20/120 轮 GC 堆为 67,174,000/66,691,104 B，没有随循环持续增长。另有真实原生文件工具大回执、fork、活动根任务/子任务/job、子任务准备期、真实 ACP 删除前准入、重复释放和历史恢复回归。

当前候选桌面连续 80 次重开并空闲 15 秒；已识别的 10 个 IPC 事件在第 20 次及最终快照中均各 1 个监听器，没有页面错误或 MaxListeners 警告。第 20 到 80 次 GC 堆增加约 1.23 MB，快照增长主要为 V8 code 条目；并非堆完全不增长。有限循环不能保证多日、所有长任务或所有后台资源永不泄漏；本轮不运行更多真实长模型任务。

GC heap (B): first 56,919,488, cycle20 58,104,028, cycle80 59,335,352, idle 59,332,548.

## 命令及验收

集中后端门禁 85/85；代理转发修复后 25/25；大工具回执回归 5/5；最终启动、退出、原生回收与集成 29/29；计划任务相关 21/21，均退出 0。这些集合重叠，不相加计数。损坏 journal 场景验证启动失败仍解除 profile 锁且能重新启动。前端 21 个相关源码/测试文件与上一批回执哈希一致，复用有效组件测试和类型检查，未冒称重新运行前端全套。 源码启动/退出/原生回收/集成最终 29/29。SDK 计量、恢复、流式处理 73 项首次 72/73；新增测试误将 JSON 中省略的 undefined 属性视为协议差异，按实际 wire JSON 修正夹具后受影响合同套件 4/4，退出 0；其余 69 项原回执有效。

真实 Electron：六次受控计时、原生无 hook 的 80 次重开、工作区缺失/重试、永久删除/刷新/持久化及工作区文件保留均通过。保留场景的 2514 条消息、3125 条更新逐项等于原始导出的规范投影；原客户原生执行 journal 缺失，不能据此声称旧执行 checkpoint 已恢复。截图、日志和 GC 快照均保留在本地证据目录，测试窗口已关闭；窗口关闭后脚本会结束自身残留的后台进程，不将该清理作为优雅退出证明，退出语义由独立回归覆盖。桌面验收没有模型请求。

Node 24.20.0; commands (exit 0 unless explicitly noted):

```text
node --test runtime/harness/test/request-fit-contract.test.mjs runtime/harness/test/request-fit-integration.test.mjs runtime/harness/test/stream-completion.test.mjs # initial 72/73; fixture-only correction below
node --test runtime/harness/test/request-fit-contract.test.mjs # 4/4, exit 0
node .local/performance-next-20261201/model-client-acp.mjs <before|after> json-summary live
node --test runtime/harness/test/native-schedule.test.mjs runtime/harness/test/native-schedule-pause.test.mjs runtime/tests/schedules.test.mjs
node --test runtime/tests/harness-server-startup.test.mjs runtime/tests/server-shutdown.test.mjs runtime/tests/native-session-release.test.mjs runtime/tests/harness-integration.test.mjs
node --test runtime/tests/native-session-release.test.mjs runtime/tests/session-deletion.test.mjs runtime/tests/native-delegation.test.mjs runtime/tests/cancelled-subagent-retest.test.mjs runtime/tests/session-lifecycle.test.mjs runtime/tests/harness-integration.test.mjs runtime/harness/test/tool-discovery.test.mjs runtime/tests/model-catalog-connections.test.mjs runtime/tests/model-thinking-preferences.test.mjs
node --test runtime/tests/native-session-release.test.mjs runtime/tests/session-deletion.test.mjs runtime/tests/harness-integration.test.mjs
node --test runtime/tests/native-session-release.test.mjs
node --expose-gc .local/performance-next-20261201/deleted-session-retention.mjs
node --expose-gc --test --test-name-pattern="native owner releases" .local/performance-next-20261201/native-history-soak.mjs
node .local/performance-next-20261201/model-acp.mjs <before|after> <json-summary|code-repair|media-receipts> live
node scripts/build-harness-windows.cjs --installer=inno
node .local/performance-next-20261201/packaged-acceptance.cjs <lazy-before-N|lazy-after-N> normal 2 1 none <before|after>
node .local/performance-next-20261201/packaged-acceptance.cjs lazy-soak normal 80 1 heap native
node .local/performance-next-20261201/packaged-acceptance.cjs lazy-missing missing 2 1 none native
node .local/performance-next-20261201/packaged-acceptance.cjs lazy-delete normal 2 1 none native delete
```

## 源码及交付

- sourceDigest: `587a8023edf6fc231d9953d433db84a34044506013ceb333d045ce301f4059dd`
- app.asar SHA256: `01c5d530278ed02b156b1c5463268329f5381925aac67b936191d1225cf77aa0`
- installer SHA256: `df4e5350f30e5eb93b98d5ff82fdbfad91007a3756d0334147b8ed23ef1b869c`
- candidate: `D:\CodeBuddy-v1\ui\desktop\out\CodeBuddy-win32-x64`
- evidence: `.local/performance-next-20261201/final-receipt.json`, `model-comparison.json`, `desktop-comparison.json`, `heap-final-receipt.json`, `native-distribution-receipt.json`
- backend logs: `final-gate-85.log`, `acp-release-final.log`, `native-release-with-tool.log`, `native-history-soak.log`, `deleted-retention-final.log`

仅 Windows 当前源码候选验收；未做安装升级、其他平台或多日压力验证。版本锁定的原生补丁在升级 SDK 时必须重新审查。现有用户安装未替换，因此运行旧安装不会自动获得这些改动。

自动审批审查拒绝删除本轮已取消的临时构建目录，返回 blocked by policy，未提供更具体原因；没有改用其他删除方式绕过。无用中间暂存目录仍保留，测试证据和候选产物保留备查。

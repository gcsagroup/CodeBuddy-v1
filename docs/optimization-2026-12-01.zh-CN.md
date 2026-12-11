# 启动、安装器与执行效率优化（2026-12-01）

本轮继续此前未达标项目。源码位于 `D:\CodeBuddy-v1`，分支 `main`，revision `77db4b63cb9bdef191d3ba9bb60142bf36373adb`，包含已有未提交改动。未切换工作区、提交、推送或发布；不把开发启动与安装版启动混作同一指标。

## 已修改

1. `scripts/installer/scope-page.iss`：交互子安装器返回后恢复外层窗口，使 Inno 继续原生导航并退出。修复前隔离成功子进程已退出，外层却停留在隐藏的 wpReady 页直至 10 秒验证超时。Inno 的 `ShouldSkipPage` 在向导隐藏时强制保留 wpReady，早于 DisableReadyPage 判断；[上游源码](https://github.com/jrsoftware/issrc/blob/main/Projects/Src/Setup.WizardForm.pas)与实际 6.7.3 复现一致。保留失败反馈、重试、退出码和静默安装逻辑，没有新增强杀式退出。
2. `ui/desktop/src/styles/main.css`：使用 Tailwind `source(none)`，仅声明真实 HTML 入口和 src 源文件。原自动扫描包含本地会话、测试日志和夹具，产生不必要的文件读取及候选类。采用[官方显式来源机制](https://tailwindcss.com/docs/detecting-classes-in-source-files#disabling-automatic-detection)，不改工具链、清缓存或禁用真实界面样式。
3. `runtime/harness/driver.mjs`：精简执行指引，鼓励可确定的本地计算、写入和必要断言合并在同一脚本；破坏性、交互性、依赖批准的步骤分开，继续复用有效回执。仅模型指引，不新增宿主动作判定、关键词门禁或官方 Harness 执行核心。
4. 新增 `scripts/installer-exit.test.cjs` 与 `ui/desktop/scripts/renderer-style-sources.test.mjs`，覆盖交互成功退出、失败后重试、释放安装包，以及样式来源边界和实际入口样式编译。

## 安装器恢复与回归

用户机器上原 PID 1412、27304 的身份、启动时间、父子关系与安装完成日志再次核实后，仅结束该残留临时安装器，外层随之退出。桌面安装包独占读取从失败变为成功，文件保留；没有卸载或修改已安装应用。证据 `.local/optimization-20261201/installer-recovery.json`。截图中的微信目录文件与桌面副本未建立同一性，不宣称替用户删除了截图中的文件。

修复后的交互成功、失败后重试均可退出 0，测试程序能立即重命名安装包。该测试使用真实外层 Inno 与无副作用的子程序，不能替代全产品安装升级验收。中间尝试对隐藏按钮发送点击仍失败，已撤销，不在最终实现中。

## 性能对照

独立扫描采用同一安装的 Tailwind Scanner：自动来源 8609 文件，其中本地 `.local` 文件 7129，候选 82223；明确来源 1169 文件，本地文件 0，候选 21374。顺序自动→明确→明确→自动，耗时 9053 / 571 / 517 / 1396 毫秒。首次磁盘缓存等因素不同，不能将 9053/517 当作稳定倍数。

真实 Electron 开发预览，官方入口、同一隔离 profile，无模型调用：

| 指标（秒） | 修改前 1 | 修改前 2 | 修改后 1 | 修改后 2 |
| --- | ---: | ---: | ---: | ---: |
| 启动至可用 | 80.704 | 35.379 | 29.356 | 30.742 |
| 首开长会话 | 4.743 | 3.134 | 4.010 | 3.433 |
| 刷新 | 4.731 | 4.419 | 4.465 | 3.879 |
| 再次打开 | 1.728 | 1.946 | 1.082 | 0.995 |

首开并未每轮改善。前测首轮存在较大波动，样本只有各两次，系统其他工作未被强行终止；不能把全部差异归因于代码。扫描机制移除了已证实的无关工作，但不是所有机器、所有安装版都能获得同样降幅。

## 已执行检查

证据统一保留在 `.local/optimization-20261201/`，使用已有 Node 24.20.0；部分安装器测试由现有系统 Node 执行。

- `node --test scripts/installer-exit.test.cjs scripts/installer-ui.test.cjs scripts/installer-update-exit.test.cjs ui/desktop/scripts/renderer-style-sources.test.mjs`：11 项通过，退出 0。新增失败重试场景后单独重跑 `scripts/installer-exit.test.cjs` 通过，退出 0。
- `node --test runtime/harness/test/driver.test.mjs runtime/tests/native-session-release.test.mjs runtime/tests/session-deletion.test.mjs`：32 项通过，退出 0；覆盖取消、批准边界、原生会话释放、删除恢复及活动任务保护。
- 最终指引文字确定后，单独重跑 `node --test runtime/harness/test/driver.test.mjs`：19 项通过，退出 0；`driver-final.log/.exit`。
- ACP before/after dry-run：均退出 0，仅本地假模型验证入口与配置，不计为真实 Token 或任务效果。
- 官方桌面前后各两轮：均退出 0。修改后另行真实交互访问 100 个唯一工具记录、展开回执、折叠后重开，通过且无页面错误，预览正常退出 0；`tools-acceptance.json/png`。
- `git diff --check`：受影响已有文件退出 0。

此前 60 轮长短会话切换未出现持续监听器增长；本轮未改变相关监听器实现，复用该有效证据，不将局部回归扩张为多日零泄漏承诺。模型指引的最终措辞收短后仅影响文本，实际模型效果以本轮新对照为准。

## 真实模型对照：四次已完成

采用真实 ACP／主 Agent 配置、原评测模型 `deepseek-v4.1-flash:1017`、max 思考与 32000 输出上限。对照只替换本轮执行指引，前版 489 字节、后版 439 字节；不替换整个历史 revision。四次均产物校验通过、退出 0，无重跑。数据见 `.local/optimization-20261201/comparison.json`、`model-run-exits.json` 与 `live/` 下独立回执。此次额度已用完，没有重跑旧 600 次评测。

| 任务 | 耗时前→后（秒） | 总 Token 前→后 | 主请求前→后 | 工具调用前→后 |
| --- | ---: | ---: | ---: | ---: |
| JSON 汇总 | 11.076→13.691 | 27218→28536 | 4→4 | 3→3 |
| 代码修复 | 26.365→15.642 | 50858→43785 | 7→6 | 6→5 |

总 Token 含辅助标题请求的输入和输出，主请求不含标题。两题合计 Token 降低 7.4%、耗时降低 21.7%，但不能用合计掩盖 JSON 退步：其耗时增加 23.6%、Token 增加 4.8%。每类仅一组，缓存命中、服务延迟和模型采样不同，不能推导稳定百分比收益。

调用证据：JSON 后版生成较长的计算／写入脚本，之后仍单独校验；代码后版少了一次无必要的目录查询，但最终读回仍重复执行 Node 检查。因此“减少全部重复验证”与“所有任务更省 Token”尚未达标。不能依据这两个任务加入字符串特判或把成功回执强制变成模型停止指令。夹具位于仓库 `.local`，两组均继承仓库规则，结论不代表所有用户工作区。

## 本地构建与打包应用验收

`node scripts/build-harness-windows.cjs --installer=inno` 退出 0，使用已有 Node 24.20.0、Inno 与已校验 Electron 缓存；没有安装或下载依赖。构建包含当前 dirty 工作区，不仅本轮五个文件。

- 安装包：`ui/desktop/out/make/inno.windows/x64/build-2UuI4N/CodeBuddy-Setup.exe`，305340477 字节，版本仍为 1.43.21，以哈希区分本轮构建。
- 安装包 SHA256：`2e14853bc47d6458b2f7e87f6e9c522b686df0346bd8411d746f8b29a0e880f2`。
- app.asar SHA256：`2f587089d051469909914d0dacf34ea88e177aad04716dd90a8cb5ae0fbf4358`。
- 打包源码摘要：`5d2f01e64b81399916d0346aebed97b88580c0ffb0eb06c68b40cd839f61e63a`；关键运行时文件逐一核对当前源码哈希。

实际启动该构建的 `ui/desktop/out/CodeBuddy-win32-x64/CodeBuddy.exe`，使用隔离 profile、2514 条消息夹具，没有模型调用。两轮记录：

| 指标（秒） | 第 1 轮 | 第 2 轮 |
| --- | ---: | ---: |
| 启动至历史入口可见 | 5.086 | 4.070 |
| 首开长会话 | 3.763 | 3.239 |
| 再次打开 | 0.539 | 0.413 |
| 刷新恢复 | 3.904 | 3.419 |

这是新构建的绝对值，没有同口径旧安装包对照；不能与开发入口约 30 秒相除得出产品加速倍数。每轮再打开 12 次，页面错误与监听器警告均为 0；首开后／末次 GC 堆为 55344664→56566136 与 55348308→56492804 字节。样本短且堆略有增加，不能认证多日无泄漏。证据 `packaged/packaged-acceptance.json`、截图与日志，脚本退出 0。

上述两轮脚本调用 `window.close()` 实际进入预期托盘保活，故 `gracefulExit:false`；测试最终只清理自己启动的 PID 树，不能将该字段记为正常退出通过。随后另行真实操作原生“文件→退出”，窗口消失，进程正常退出 0，未残留本轮打包应用进程；证据 `quit-result.json`。没有为测试改变关闭到托盘的产品规则。

未执行向真实安装目录覆盖安装、升级和卸载。本轮完成源码修复、相关回归、构建与隔离打包应用验收；完整安装升级验收、JSON 效率、重复验证稳定消除、多日内存稳定性仍未完成。未提交、推送或发布，所有验收应用已退出，证据保留用于复核。

## 后续深查与第二批修改（同日，尚未打包）

这部分晚于上面的安装包；该包不包含以下修改。当前工作区仍是同一 main/revision 加 dirty。新证据在 `.local/optimization-followup-20261201/`，源码哈希见 `source-identity.json`。

深查原四次请求及调用回执，区分三件事：

1. JSON 第二次脚本是必要校验，第一段脚本没有断言，不能为缩短耗时删掉它。额外复杂度来自手写 StringBuilder 序列化和维护用户没有要求的键顺序。将原样脚本放入独立夹具，分类名含引号、反斜杠、中文及换行时，进程退出成功但产生非法 JSON；原样数据并未覆盖这些边界。诊断对照用已有 ConvertTo-Json 序列化并做往返断言，通过，结果见 `serialization/result.json`。这是旧生成脚本的边界复现，不是 Agent 重新生成成功，也不是新模型成绩。
2. 代码修复的 Node 检查已经通过，新增 proof.txt 后又读取源文件并重跑同一行为测试，确有重复。不能据此声称所有读回都多余，新增 proof 文件本身仍可能需要按合同验证。
3. 现有宿主没有强制重复验证：真实调用链是模型提案；回归也确认没有额外审查模型和审查驱动重试。纯文件请求却持续携带不适用的浏览器流程和辅助视觉说明，属于可确定减少的输入开销。并未证实整个提示过大或压缩失效。

已修改四个文件：`runtime/harness/profile.mjs` 拆分浏览器操作说明，并把辅助视觉回执用法移入已有桌面回执说明；`driver.mjs` 注册已有机制下的独立提示段，明确优先直接工具、短命令和现成序列化器，新增报告不使未改代码的测试失效；`tool-discovery.mjs` 仅在 browser_control 实际可见时附带浏览器流程，保留通用同意／拒绝规则和工具不可用时的询问路径，并去掉文件候选提示中强制先读的措辞；`test/tool-discovery.test.mjs` 验证能力加载前后的说明、权限变化及辅助视觉说明。没有修改权限 owner、执行循环、协议或自动完成条件。

验证：

- `node --test runtime/harness/test/tool-discovery.test.mjs runtime/harness/test/driver.test.mjs runtime/tests/agent-profile-harness.test.mjs`：42 项通过，退出 0。
- `node --test runtime/harness/test/mcp-vision.test.mjs`：9 项通过，退出 0；辅助视觉、原始图片、前台交接规则仍保留。
- 当前 ACP／主 Agent 的本地脚本模型前后各一次：真实执行 read→write→pwsh，产物通过、退出 0，均为 4 次主请求。系统文本各次减少 445 UTF-8 字节（4130→3685，后续 4406→3961），完整请求减少 435–437 字节。路径长度有微小差异。这里没有真实模型调用，不能把字节降幅当实际 Token／任务耗时降幅，亦不能说步骤已减少。
- 原生成脚本边界复现／原生序列化诊断及 `git diff --check` 通过，旧模型结果与安装包未覆盖。

第二批实现及上述自动验证完成，真实模型效果、产品模型 E2E 与新安装包未完成。此前额度已用完，已单独请求 JSON 一组共两次原模型对照授权；未取得回复前不执行。没有以离线脚本模型冒充真实改善。完整安装升级和多日稳定性仍沿用上述未验收状态。

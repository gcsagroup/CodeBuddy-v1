# 性能深查与验收

2026-12-01，D:\CodeBuddy-v1，main@77db4b63cb9bdef191d3ba9bb60142bf36373adb，加原有及前轮未提交改动。没有新建分支、提交、推送、安装或修改现有安装目录。

## 启动检查

存在 D:\CodeBuddy 和 C:\Program Files\CodeBuddy 两份 1.43.21。版本号相同但运行时 index.mjs 哈希不同，且均缺少当前 shell-description-contract 导入；两份 compat.mjs 均保留串行 imageRepairs。新源码改动没有自动进入安装版。

D 盘安装版用全新隔离 profile 尝试启动：日志记录运行时导入约 22.8 秒、后端服务约 33.7 秒就绪；Playwright Electron 自动化发生 60 秒超时，退出 1。因此不是安装版 UI 验收通过，也不把自动化超时认定为产品崩溃。

随后使用同一已有 Node 24.20.0 直接启动实际 desktop-entry.mjs，独立 profile、每组两轮：当前源码约 2014/1912ms，D 盘安装目录约 1984/1968ms，Program Files 安装目录约 24120/2021ms。六次均收到 ready，完整结果保存在 .local/performance-20261201/backend-startup.json。后端探针使用同一外部 Node 控制变量，不等同于完整安装版使用其打包 Node 的启动。缓存未清理，未模拟断电冷启动；不能用这组结果证明源码修复让 33.7 秒变成 2 秒。首次模块加载、文件缓存和环境是待核实因素，不擅自归咎杀毒软件或模型。

空白 profile 启动中观察到后台 provider inventory/schema 元数据请求；未提交推理任务、未读取或输出用户凭据。不把“无模型推理”写成“无任何网络请求”。

## 会话加载检查

在当前源码标准启动链路运行 CPU 剖析版真实 Electron 用例，两个场景通过：正常可写历史打开、重开和刷新重连，以及目录缺失重试仍不执行历史任务。保持 2514 条消息、1219 条工具结果和完整摘要一致，查看了目录缺失截图。原生执行 journal 不属于此历史夹具，不声称恢复客户缺失检查点。

剖析轮约 8.25 秒窗口内，React 工作累计约 2.13 秒（渲染、提交等相互嵌套，不能相加），SDK 接收累计约 0.71 秒；idle 约 2.85 秒、program 约 2.34 秒。后两项不能直接解释成网络。剖析增加开销，本轮不作为新的提速成绩；前轮非剖析对照仍单独保留。没有为了压指标删除消息、工具结果或权限恢复。

## 任务耗时与 Token 检查

继续验证已有渐进工具发现：10/100/1000 个 MCP 工具下首轮模型请求仍受现有 14000 字符测试界限约束，未加载的完整 schema 不进入首轮；这是请求体字符数合同，不是 Token 数。技能、动态撤销、权限与重启恢复均经过回归。

本轮修正评测端遗漏：原生询问工具真实名称为 ask_user_question；codebuddy-run.mjs 的 desktopOnly 除 browser_control、ask_user 外增加该名称，防止无界面评测暴露不可回答的工具。原先未知请求明确拒绝的行为保留，不自动批准询问。对应 test_offline.py 同步验证。只修改本地评测脚本，未部署、未重跑原 600 次、未变更历史成绩。

没有新的真实模型同题对照，不能报告 Token 或总任务耗时节省比例。没有证据支持重做规划器、删压缩事实或降低权限门槛。

## 测试与命令

均使用已有 Node 24.20.0；完整可重复脚本与日志保存在 .local/performance-20261201。

- node --test runtime/harness/test/tool-discovery.test.mjs runtime/harness/test/skill-discovery.test.mjs runtime/tests/shell-description.test.mjs：退出 0，32/32。
- node ui/node_modules/@playwright/test/cli.js test --config .local/customer-history-20261130/cpu-final.config.cjs --output .local/performance-20261201/cpu-profile：退出 0，2/2。
- python E:\CodeBuddy-Bench-20261123\agent-comparison-150-20261125\optimization-20261130\test_offline.py：退出 0，4/4。
- installed-startup.cjs：退出 1，安装版自动化超时，不能计 PASS；生成的后端日志仅作定位证据。
- node .local/performance-20261201/backend-startup.cjs：直接后端诊断，六次均收到 ready，完整输出已落盘；执行会话退出码未保留，不补记为 0，不作为桌面验收。收尾核对没有该批次仍运行的 Node/Electron/CodeBuddy 进程。
- 定向 git diff --check 通过，仅提示工作区 CRLF 转换。

源码身份见 source-identities.json，CPU 原始文件见 cpu-profile 下 restore.cpuprofile，合同日志 token-tool-contract.log。保留必要证据 profile，测试关闭其拥有的进程，不动用户 CustomBot。安装版升级、完整安装版 UI 验收、首次冷启动因果定位、真实模型 Token/任务耗时对照，以及四组评测视觉/网络隔离仍未完成；这不是“全部优化完毕”的报告。

# 性能退化撤回与 Windows Shell 验收

本轮撤回未通过效率验收的两批执行指引，保留已验证的安装器、Tailwind 扫描范围和会话渲染改动；另完成一项 Windows Shell 编译复用优化。不能宣称所有性能目标达标。

## 原因和实际改动

上批八次真实模型任务全部产物正确，但后版 JSON 平均耗时增加 92.9%、Token 增加 105%；代码任务分别增加 29.1%、27%。更短的单次提示没有抵消额外请求、预查、读回及校验表达式纠错的成本。日志没有证明宿主强制增加模型步骤，也不能把采样差异归结为某一句提示的唯一影响。因此停止叠加指引，恢复上批实测 baseline，而不是宣称新提示已成功。

- `runtime/harness/driver.mjs`、`profile.mjs`、`tool-discovery.mjs`：恢复为 `.local/optimization-rounds-20261201/` 的三份 before 快照。恢复前核对当前文件与该批 source-identity 完全一致，备份被撤版本；保留更早未提交改动。对应删除最近新增的一项指引文本测试。
- `runtime/harness/windows-sandbox-native.mjs`：每个现有 native provider 首次使用仍编译原有 C#，仅复用其 11776 字节编译结果。后续调用将它写入本次临时控制目录加载，结束后删除；provider 释放时清除内存。没有新增全局磁盘缓存、常驻服务、权限结果缓存或模型规则。每次仍扫描权限、检查目录身份，保留原取消和超时逻辑。源码 `WorkspaceLabelAccess.cs` 未改。
- `runtime/tests/windows-label-preparation.test.mjs`：补充新增文件仍被扫描、取消恢复、临时 DLL 清理、保留 provider 引用时仍释放编译数据的回归。
- `runtime/tests/windows-sandbox-responsiveness.test.mjs`：修复两个既有测试在异步策略解析后仍假设同步入队的问题。等待真实 worker/队列状态，并在夹具内保持一个 IPC 请求待处理；原失败、截止时间和恢复断言保留。

复用方式依据现有 PowerShell 5.1 的 [Add-Type 源码编译与程序集加载接口](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.utility/add-type?view=powershell-5.1)。职责仍属于现有 native provider，权限扫描算法和公共协议未变化。开发时修改 C# 后需要重启 provider；没有跨进程持久化旧程序集。

## 真实本地对照

没有调用付费模型。用当前工作区 Node 24.20.0，实际运行相同的可写 Shell 命令并独立解析落盘 JSON。三组串行对照，顺序为 before/after、after/before、before/after；每个进程首次一次、复用三次，共 24 次输出均正确。before 通过仅限基准脚本的模块 hook 加载本轮改动前源码，并在真实 worker 内记录加载证据；after 使用当前源码。没有复制或切换工作区。初始化耗时另存，未混入 Shell 调用。

单位：秒。热调用是同一进程后三次的均值。

| 组 | 首次 before→after | 热调用 before→after | 热调用变化 |
| --- | ---: | ---: | ---: |
| 1 | 3.875→3.408 | 2.894→2.236 | -22.7% |
| 2 | 3.805→3.497 | 2.625→2.681 | **+2.1%** |
| 3 | 3.823→3.747 | 2.958→2.597 | -12.2% |
| 均值 | 3.834→3.551 | 2.826→2.505 | -11.4% |

全部调用均值 3.078→2.766 秒，下降 10.1%。真实链路中的热权限准备阶段平均 724→408 毫秒，下降 43.6%，三组均下降。独立五组交错原型测量为 528→348 毫秒。两个测量环境不同，不能合并。首次仍需编译，其耗时差异不能全归因于复用；系统负载、缓存及进程创建仍影响完整耗时，第二组热调用变慢已保留。以上不是模型端到端任务、桌面启动或 Token 对照。

## 实际验证命令与结果

下列 `node` 均为已有 Node 24.20.0；cwd 为 `D:\CodeBuddy-v1`。证据目录 `.local/optimization-recovery-20261201/`。

- `node --test --test-concurrency=1 runtime/harness/test/driver.test.mjs runtime/harness/test/tool-discovery.test.mjs runtime/harness/test/mcp-vision.test.mjs runtime/tests/agent-profiles.test.mjs runtime/tests/agent-profile-harness.test.mjs runtime/tests/agent-profile-integration.test.mjs`：退出 0，67 项通过。
- `node --test --test-concurrency=1 runtime/tests/windows-label-preparation.test.mjs runtime/tests/windows-label-eligibility.test.mjs runtime/tests/windows-label-deadline.test.mjs`：最终退出 0，13 项通过。首次实现使用私有字段不兼容 Cordis Proxy，退出 1；改用既有 provider 状态模式后复测通过，原失败日志保留。
- `node --test --test-concurrency=1 runtime/tests/windows-sandbox-lifecycle.test.mjs runtime/tests/windows-sandbox-responsiveness.test.mjs runtime/tests/windows-sandbox-control.test.mjs`：首次退出 1，25/27 通过。两个失败用改前源码单独复现，仍退出 1。修复测试时序后 `node --test runtime/tests/windows-sandbox-responsiveness.test.mjs` 退出 0，11/11 通过；没有无故重跑已通过的 120 秒用例。
- `node --test --test-name-pattern="repeated label preparation" runtime/tests/windows-label-preparation.test.mjs`：加入释放断言后退出 0，1/1 通过。
- `node .local/optimization-recovery-20261201/measure-label.mjs`、`shell-compare.mjs`、`summarize.mjs`：正式采集及汇总退出 0。基准脚手架早期两次失败分别为 Windows import URL 格式及无法从被忽略的 worker stderr 收证；修复为 file URL 和独立 witness 后才形成完整对照。没有付费模型失败重跑。
- `git diff --check`：退出 0。

合并有效结果覆盖 107 个相关回归。真实 ACP 的 120 秒锁等待恢复通过；期间会话导出 3 毫秒、日志导出 35 毫秒、新建会话 49 毫秒；单独取消测试 75 毫秒。模型端均为本地夹具。测试覆盖进程崩溃、队列截止时间、任务取消、TEMP 保留和退出释放，不是多日零泄漏证明。测试自建进程和临时夹具已按原清理路径退出，原始证据保留。

## 源码身份和未达标项

`main` / `77db4b63cb9bdef191d3ba9bb60142bf36373adb` 加既有 dirty worktree；逐文件 SHA-256 见 `summary.json`、恢复核对见 `rollback.json`。本轮没有提交、推送、下载依赖、改凭据、重跑原 600 次评测或消耗真实模型额度。代码修改不等于用户安装版已更新；没有重新打包、覆盖安装版或完成当前桌面产品 E2E。

本轮确认了局部 Shell 收益并撤回已失败的候选；没有新证据证明真实 Token 总量下降、额外读回消失、启动/刷新稳定改善，或多日内存无泄漏。上批真实模型和桌面数据保留在 [多轮对照报告](performance-rounds-2026-12-01.zh-CN.md)，不能将历史 baseline 数字冒充恢复后重新测得的数据。

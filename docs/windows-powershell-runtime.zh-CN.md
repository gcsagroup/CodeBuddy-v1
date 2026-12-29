# Windows PowerShell 执行环境固定

2026-12-07。Windows x64 默认 Harness 执行器通过既有 profile 的 pwshPath 固定使用官方 PowerShell 7.6.10 LTS / .NET 10.0.15，不再继承启动者 PATH 中偶然出现的工具。命令正文、模型、权限预设、Job、取消和真实回执的 owner 不变；不自动换模型、不重放失败命令。

本机原失败实际选中了 Codex 私有 PowerShell 7.7 / .NET 11。[微软 SafeFileHandle 实现](https://github.com/dotnet/runtime/blob/main/src/libraries/System.Private.CoreLib/src/Microsoft/Win32/SafeHandles/SafeFileHandle.Windows.cs) 的异步路径创建未指定显式描述符的命名管道；[默认管道权限](https://learn.microsoft.com/en-us/windows/win32/ipc/named-pipe-security-and-access-rights)与限制令牌写访问不兼容。同一受限令牌下，7.7 捕获输出失败，7.6.10 捕获、二进制重定向、Unicode 通过，工作区外写入仍拒绝。证据：`.local/agent-integration-20261204/comparison-fresh-20261207/pwsh-pipe-runtime-result.json`。

采用固定载荷并复用 assets 分发；拒绝修改上游 DLL、增加管道代理、把用户加入 restricting SIDs 或扩大 Everyone 权限。这解决默认交付环境的兼容性，不宣称 .NET 11 已修好。PowerShell 为 MIT；7.6 LTS [官方支持期](https://learn.microsoft.com/en-us/lifecycle/products/powershell)至 2028 年。代价是 Windows 包体积增加及 LTS 安全更新维护。

显式准备：`node scripts/prepare-powershell-runtime.cjs`，或 `node scripts/prepare-powershell-runtime.cjs --archive <官方ZIP路径>`。校验归档 SHA256，复用桌面 Electron 依赖中的 extract-zip 解压，不全局安装、不改 PATH、不覆盖不同载荷。来源和关键文件摘要在 `runtime/assets/powershell-runtime.json`，二进制在 Git 忽略的 `runtime/assets/powershell/`。安装包和打包检查均要求完整载荷。仅 Windows 源码预览在载荷目录完全缺失时保留沙箱服务并停用命令工具。目录存在但校验失败时仍阻止启动。不退回宿主，也不自动下载。macOS 不变。

会话、Agent 与权限数据无需迁移；重启后生效。显式自定义执行器配置沿用 SDK 规则，其他版本不在此固定载荷保证范围。回滚须使用匹配源码、manifest 和载荷。验证覆盖原后台重定向失败、服务检查与停止、协作、Unicode、read-only、其他会话 TEMP 和显式拒绝边界；以本批实际日志为准，不将准备成功当成项目验收。

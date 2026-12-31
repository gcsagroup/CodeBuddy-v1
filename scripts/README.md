# CodeBuddy 脚本入口

在仓库根目录执行，使用已有依赖；完整准备步骤见 [README](../README.md)。

| 用途 | 命令 |
| --- | --- |
| Windows 源码预览 | `.\start-preview.ps1` |
| Windows Inno 安装包 | `node scripts/build-harness-windows.cjs --installer=inno` |
| Inno 可选输出目录（独立子目录） / 自訂輸出目錄（獨立子目錄） / Optional output in a new subfolder | `node scripts/build-harness-windows.cjs --installer=inno --output-dir=C:/Builds` |
| Windows PowerShell 工具准备（显式下载） | `node scripts/prepare-powershell-runtime.cjs`；已有官方 ZIP 可用 `--archive <路径>` |
| macOS 构建 | 按 [Mac 说明](../docs/macos.zh-CN.md)执行 `scripts/build-harness-macos.cjs` |
| 启动器回归 | `node --test scripts/start-harness-preview.test.cjs scripts/root-pnpm-launcher.test.cjs` |
| 文档渲染兼容回归 | `node --test ui/desktop/scripts/dsh-document-preview-assets.test.mjs` |
| Office 环境准备 | [Office 构建器](office-builder/README.md) |

`stage-harness-distribution.cjs` 与 `verify-harness-stage.mjs` 由打包入口调用。`accept-*`、`inspect-*` 和 `preview-*` 是验收辅助脚本，使用前检查目标、profile 和副作用。旧 CLI 基准、下载和发布脚本已移除；历史内容可从 Git 恢复。

Windows x64 源码预览允许缺少 Git 未分发的可选 MCP 工具。终端和 `logs/preview/launch.json` 会列出缺失文件，相关工具不可用。已提供的工具仍须通过校验，校验失败会阻止启动。Mac 仍在原生工具准备完成后检查。

Windows 预览将 Node 和经校验的 Electron 运行副本放在 `%LOCALAPPDATA%\CodeBuddy\Preview\Cache`，避免继承工作区的低完整性标签。启动器不下载依赖，不修改原文件或权限。升级 Electron 时，未登记解压后摘要的版本需要安装器缓存中有对应的官方 ZIP。

前端修改可热更新；Electron 主进程或主进程导入的模块修改后，`target built src/main.ts` 只代表编译完成。当前 Forge 插件不会自动重启主进程；通过本仓库启动器运行时，请停止预览，再通过同一入口和同一 profile 重新启动。验收新增 IPC 功能前必须完成此步骤，不能用页面刷新代替。

## 繁體中文

Windows 固定 PowerShell 載荷須顯式準備：`node scripts/prepare-powershell-runtime.cjs`，詳見[說明](../docs/windows-powershell-runtime.zh-TW.md)。

從倉庫根目錄使用既有依賴執行上述命令。Windows 以 `start-preview.ps1` 啟動，安裝包由 Harness 建構入口產生；macOS 參閱[平台說明](../docs/macos.zh-TW.md)。Office 準備涉及下載，詳見其說明。驗收輔助腳本須先確認目標、隔離 profile 與副作用。舊 CLI 基準、下載及發布腳本保留於 Git 歷史。

Windows x64 預覽允許缺少選用 MCP 工具，已提供的工具校驗失敗仍會阻止啟動。啟動器在工作區外使用經校驗的執行副本，不下載相依套件或修改權限。Mac 在既有原生工具準備完成後核對。

## English

Explicitly prepare the pinned Windows PowerShell payload with `node scripts/prepare-powershell-runtime.cjs`; see the [runtime note](../docs/windows-powershell-runtime.en.md).

Run the commands above from the repository root with existing dependencies. Windows preview starts through `start-preview.ps1`; packaging uses the Harness build entry points. Follow the [macOS guide](../docs/macos.en.md) on a Mac. Office preparation downloads dependencies; consult its guide first. Review targets, isolated profiles and side effects before running acceptance helpers. Retired CLI benchmark, download and release scripts remain available in Git history.

Windows x64 preview allows missing optional MCP tools but rejects invalid binaries. It uses verified runtime copies outside the workspace without downloading dependencies or changing permissions. On Mac, validation follows the existing native tool preparation.

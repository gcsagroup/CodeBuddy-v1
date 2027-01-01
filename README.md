<p align="center"><strong>简体中文</strong>　·　<a href="documentation/codebuddy/GITHUB_OVERVIEW_ZH_hant.md">繁體中文</a>　·　<a href="documentation/codebuddy/GITHUB_OVERVIEW_EN.md">English</a></p>

<h1 align="center">CodeBuddy</h1>

<p align="center">
  <strong>在项目里改代码、查差异，也能把一段会议记录变成可跟进的任务。</strong><br>
  Windows x64 与 Apple Silicon Mac 桌面应用 · 1.43.27
</p>

<p align="center">
  <a href="https://github.com/gcsagroup/CodeBuddy-v1/releases/download/codebuddy-1.43.27/CodeBuddy-1.43.27-windows-x64.exe"><strong>下载 Windows x64 安装程序</strong></a>　·　<a href="https://github.com/gcsagroup/CodeBuddy-v1/releases/download/codebuddy-1.43.27/CodeBuddy-1.43.27-macOS-arm64-GCSA-Notarized.dmg"><strong>下载 Mac Apple Silicon 磁盘映像</strong></a>
  <br><a href="https://github.com/gcsagroup/CodeBuddy-v1/releases/tag/codebuddy-1.43.27">版本说明与校验值</a>
</p>

<p align="center">
  <a href="docs/assets/readme/role-library.png"><img src="docs/assets/readme/role-library.png" width="990" alt="按分类浏览 35 个角色，或从界面优化、会议纪要和问题排查开始"></a>
</p>

## 安装与连接模型

- **Windows x64**　运行 EXE。升级时沿用原来的安装范围和目录。此版本的 Windows 安装程序未签名，下载后请对照发布页核验 SHA-256。 Windows 自带定制版 Node.js 24.22.1，包含 [libuv 子进程管道修复](https://github.com/libuv/libuv/pull/5467)，用于解决受限工作区捕获命令输出时的 `EPERM` 错误。安装程序不会替换系统 Node.js。
- **macOS · Apple Silicon**　打开 DMG，把 CodeBuddy 拖到“应用程序”，然后从那里启动。DMG 使用 Developer ID 签名并通过 Apple 公证。ZIP 用于应用内更新。

首次打开时，在“连接模型”页面输入 Loop API 密钥，点**验证并进入**。用其他服务时，点**使用其他模型服务**，选择**自定义连接**或**本地 Ollama**。验证可能消耗模型额度。之后可在**设置 → 模型设置 → 模型连接**管理连接，在输入框下方切换当前对话的模型。

> 项目文件保存在电脑上。使用云端模型时，请求可能包含你选中的文件内容和工具结果。发送前请确认服务商、权限和材料范围。

## 从一段会议记录开始

打开 **智能体与团队 → 办公数据 → 会议纪要助手**。点一条示例，内容会先填进输入框。你可以改任务、补材料，确认后再发送。

<p align="center">
  <a href="docs/assets/readme/meeting-notes.mp4"><img src="docs/assets/readme/meeting-notes.gif" width="950" alt="在办公数据中搜索决议，选择会议纪要助手并补充记录"></a>
</p>

[查看高清录屏](docs/assets/readme/meeting-notes.mp4) · MP4 · 14 s

录屏使用简体中文界面、虚构会议记录和本地测试模型，演示到发送前的草稿。

如果你想先试一条任务，可以直接粘贴下面这段话。

> 把周会记录分成已决定、待办和待确认三部分。每条待办列出负责人和期限，没提到的写“待确认”。
>
> 周三前由林晓确认样品，陈宇负责周五发布。预算还没定，下次会上再讨论。

## 把一次修改做完

1. **先读项目**　在“新任务”中选择本地文件夹。也可以在新建项目时选择“从 GitHub 克隆”，按提示连接账号并选择仓库。
2. **给出边界**　例如“先查明登录失败时按钮为何一直转圈，再修复并补测试。保留我没提交的修改，先别推送。”
3. **检查结果**　在会话里核对改动和测试回执。打开 Git 面板查看分支、已暂存和未暂存差异。只暂存这次要交付的文件。
4. **决定何时提交**　根据暂存内容生成提交标题，核对标题和文件后再提交。要发到远端时，先确认目标仓库和分支。

## 需要多人分工时

内置 **35 个智能体和 4 个团队**。例如“界面优化团队”由 UI 设计师负责，前端开发工程师和 QA 工程师按任务参与。选择“自定义”可以更换成员、修改职责。同名的默认角色和个人副本会标明“默认”或“我的”。

<p align="center">
  <a href="docs/assets/readme/interface-team.png"><img src="docs/assets/readme/interface-team.png" width="930" alt="界面优化团队的三人分工与示例任务"></a>
</p>

## 按任务选择工具

在工具箱管理内置工具、技能和外部 MCP 服务。整理表格可以先检查文档工具，处理代码先看开发工具。操作电脑或浏览器前，确认要控制的窗口、工作目录和权限。

<table>
  <tr>
    <td width="50%" valign="top"><a href="docs/assets/readme/toolbox-view.png"><img src="docs/assets/readme/toolbox-view.png" alt="工具箱的内置能力、技能和外部 MCP 分类"></a><br><sub>工具箱的内置能力、技能和外部 MCP 分类</sub></td>
    <td width="50%" valign="top"><a href="docs/assets/readme/meeting-draft.png"><img src="docs/assets/readme/meeting-draft.png" alt="使用会议纪要助手起草任务，发送前可改写内容"></a><br><sub>使用会议纪要助手起草任务，发送前可改写内容</sub></td>
  </tr>
</table>

## 继续了解

[使用文档](docs/README.zh-CN.md) · [Mac 安装](docs/macos-installation.zh-CN.md) · [应用内更新](docs/updates.zh-CN.md) · [数据目录](docs/storage-layout.zh-CN.md)

[源码启动与构建](docs/development.zh-CN.md) · [参与贡献](CONTRIBUTING.md) · [安全反馈](SECURITY.md) · [报告问题](https://github.com/gcsagroup/CodeBuddy-v1/issues) · [获取安装包](https://github.com/gcsagroup/CodeBuddy-v1/releases)

<p align="center">
  <img src="ui/desktop/src/images/icon-512.png" width="112" alt="CodeBuddy" />
</p>

<h1 align="center">CodeBuddy</h1>

<p align="center">
  <strong>在项目文件夹里,让 AI 改代码、写文档、跑测试。</strong><br />
  一个开箱即用的桌面 AI 协作者 —— 本地运行,面向真实项目,不只是聊天。
</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-1.43.23--preview-6C5CE7?style=for-the-badge" alt="version" />
  <img src="https://img.shields.io/badge/Windows-x64-0078D4?style=for-the-badge&logo=windows&logoColor=white" alt="Windows" />
  <img src="https://img.shields.io/badge/macOS-Apple%20Silicon-000000?style=for-the-badge&logo=apple&logoColor=white" alt="macOS" />
  <img src="https://img.shields.io/badge/Electron-TypeScript-47848F?style=for-the-badge&logo=electron&logoColor=white" alt="Electron" />
  <img src="https://img.shields.io/badge/MCP-Rust%20Tools-DEA584?style=for-the-badge&logo=rust&logoColor=black" alt="MCP" />
</p>

<p align="center">
  简体中文 · <a href="documentation/codebuddy/GITHUB_OVERVIEW_ZH_hant.md">繁體中文</a> · <a href="documentation/codebuddy/GITHUB_OVERVIEW_EN.md">English</a>
</p>

<p align="center">
  <a href="https://github.com/gcsagroup/CodeBuddy-v1/releases/download/codebuddy-1.43.23-preview-20261202/CodeBuddy-1.43.23-windows-x64.exe"><img src="docs/assets/readme/download-windows.svg" alt="下载 Windows x64 · 1.43.23" /></a>
  <a href="https://github.com/gcsagroup/CodeBuddy-v1/releases/download/codebuddy-1.43.20-preview-20261122/CodeBuddy-1.43.20-macos-arm64.dmg"><img src="docs/assets/readme/download-macos.svg" alt="下载 macOS Apple Silicon · 1.43.20" /></a>
  <br />
  <a href="https://github.com/gcsagroup/CodeBuddy-v1/releases">查看所有版本 →</a>
</p>

<p align="center">
  <img src="docs/assets/readme/agents.png" alt="选择助手的界面,含开发工程师、产品经理和数据分析师等六个角色" width="900" />
</p>

---

## ✨ 为什么选择 CodeBuddy

| | 亮点 | 说明 |
|---|---|---|
| 📂 | **面向项目文件夹** | 选一个目录即可开工,AI 直接读取、修改并验证你的真实文件。 |
| 🧑‍💼 | **六种专业角色** | 开发工程师、产品经理、数据分析师等助手,各司其职。 |
| 🛠️ | **丰富的工具箱** | 基于 MCP 的工具生态,Rust 独立工具轻量、稳定、可扩展。 |
| 🌐 | **浏览器与电脑控制** | 能操作网页与桌面应用,把重复劳动交给 AI。 |
| 🎯 | **长期目标** | 为复杂任务设定长期目标,跨会话持续推进。 |
| 🎨 | **图片 / 视频生成** | 文档、原型、素材一站式搞定。 |
| 🐾 | **桌面宠物** | 陪你写代码,让等待也有一点温度。 |
| 🔒 | **本地优先、自带模型** | 在「设置」中连接你自己的模型,数据留在本机。 |

## 🖼️ 界面一览

<table>
  <tr>
    <td align="center" width="50%">
      <a href="docs/assets/readme/workspace.png"><img src="docs/assets/readme/workspace.png" alt="任务工作区" /></a><br />
      <sub><b>任务工作区</b> · 过程可见,结果可查</sub>
    </td>
    <td align="center" width="50%">
      <a href="docs/assets/readme/toolbox.png"><img src="docs/assets/readme/toolbox.png" alt="工具箱" /></a><br />
      <sub><b>工具箱</b> · 按需启用能力</sub>
    </td>
  </tr>
</table>

## 🚀 三步上手

```text
1. 下载安装      →  选择上方 Windows / macOS 安装包
2. 连接模型      →  「设置」中配置你的模型
3. 新建任务      →  选择项目文件夹,开始提问
```

**试试第一个任务**,发送下面这句话:

> 这个项目怎么启动?从仓库里找到启动命令,附上文件路径。

## 🧱 技术架构

<p align="center"><a href="docs/assets/readme/architecture-zh-cn.svg"><img src="docs/assets/readme/architecture-zh-cn.svg" width="820" alt="桌面通过 ACP 与运行时交换消息。Harness 调用配置的模型，并通过工具读写项目文件、运行命令或调用 MCP 服务。" /></a></p>

## 📚 文档导航

| 我想… | 前往 |
|---|---|
| 了解使用方法 | [使用文档](docs/README.zh-CN.md) |
| 搭建开发环境 | [开发指南](docs/development.zh-CN.md) |
| 查看新功能 | [应用内更新](docs/updates.zh-CN.md) |
| 反馈问题 | [提交 Issue](https://github.com/gcsagroup/CodeBuddy-v1/issues) |
| 参与贡献 / 安全反馈 | [贡献指南](CONTRIBUTING.md) · [安全政策](SECURITY.md) |

---

<p align="center">
  如果 CodeBuddy 对你有帮助,欢迎点亮 ⭐ Star 支持我们!<br />
  <a href="https://github.com/gcsagroup/CodeBuddy-v1/issues">💬 反馈建议</a> ·
  <a href="https://github.com/gcsagroup/CodeBuddy-v1/releases">📦 下载</a>
</p>

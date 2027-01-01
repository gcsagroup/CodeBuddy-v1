<p align="center"><a href="../../README.md">简体中文</a>　·　<a href="GITHUB_OVERVIEW_ZH_hant.md">繁體中文</a>　·　<strong>English</strong></p>

<h1 align="center">CodeBuddy</h1>

<p align="center">
  <strong>Edit code in a project, review a diff, or turn meeting notes into a list of tasks with owners and deadlines.</strong><br>
  Desktop app for Windows x64 and Apple Silicon Macs · 1.43.27
</p>

<p align="center">
  <a href="https://github.com/gcsagroup/CodeBuddy-v1/releases/download/codebuddy-1.43.27/CodeBuddy-1.43.27-windows-x64.exe"><strong>Download Windows x64 installer</strong></a>　·　<a href="https://github.com/gcsagroup/CodeBuddy-v1/releases/download/codebuddy-1.43.27/CodeBuddy-1.43.27-macOS-arm64-GCSA-Notarized.dmg"><strong>Download Apple Silicon disk image</strong></a>
  <br><a href="https://github.com/gcsagroup/CodeBuddy-v1/releases/tag/codebuddy-1.43.27">Release notes and checksums</a>
</p>

<p align="center">
  <a href="../../docs/assets/readme/role-library.png"><img src="../../docs/assets/readme/role-library.png" width="990" alt="Browse 35 agents or start with a task such as UI review, meeting notes or debugging"></a>
</p>

## Install and connect a model

- **Windows x64**　Run the EXE. For an upgrade, keep the existing install scope and directory. The Windows installer is unsigned. Compare its SHA-256 against the release checksums before you run it. CodeBuddy for Windows includes a custom build of Node.js 24.22.1 with a [libuv pipe fix](https://github.com/libuv/libuv/pull/5467) for `EPERM` errors when capturing command output in restricted workspaces. The installer leaves your system Node.js unchanged.
- **macOS · Apple Silicon**　Open the DMG, drag CodeBuddy into Applications and launch it from there. The DMG is signed with Developer ID and notarized by Apple. The ZIP is for in-app updates.

On first launch, enter your Loop API key and select **Verify and enter**. For a different provider, choose **Use another model service** and select **Custom connection** or **Local Ollama**. Verification may use paid credits. Later, manage connections in **Settings** or switch models below the composer for the current conversation.

> Project files stay on your computer. When you use a cloud model, selected file contents and tool results may be sent to the provider. Check the model, permissions and material before sending.

## Start with meeting notes

Open **Agents & Teams**, choose the office and data category, and open the meeting notes assistant. Select an example to put it in the composer. You can change the task and add your notes before sending.

<p align="center">
  <a href="../../docs/assets/readme/meeting-notes.mp4"><img src="../../docs/assets/readme/meeting-notes.gif" width="950" alt="Find the meeting notes assistant, select an example and add notes to the draft"></a>
</p>

[Watch the full-resolution recording](../../docs/assets/readme/meeting-notes.mp4) · MP4 · 14 s

The recording uses the Simplified Chinese interface, fictional notes and a local test model. It ends with an unsent draft.

Try this as your first message.

> Separate these notes into decisions, action items and open questions. Give each action an owner and a deadline. Mark any missing detail as unconfirmed.
>
> Lin will check the sample by Wednesday. Chen will publish on Friday. The budget is still open for discussion at the next meeting.

## Take a change through review

1. **Open a project**　Start a task in a local folder. To use a remote repository, choose **Clone from GitHub** when adding a project, connect your account and pick a repository.
2. **Set the scope**　Try “Find out why the button keeps spinning after a failed sign-in. Fix it and add a regression test. Preserve my uncommitted edits and leave the changes local.”
3. **Review the result**　Check the edits and test output in the conversation. Open the Git panel to compare branches, inspect staged and unstaged changes and stage only the files you want.
4. **Decide when to commit**　Generate a title from the staged diff, review it alongside the files and commit. Check the destination repository and branch before pushing.

## Work with a team

Choose from **35 built-in agents and 4 teams**. For a UI review, the designer leads and brings in a frontend developer and QA engineer as needed. Customize the team to swap a member or change a responsibility. When a personal copy shares a name with a built-in agent, the labels “Mine” and “Default” identify their sources.

<p align="center">
  <a href="../../docs/assets/readme/interface-team.png"><img src="../../docs/assets/readme/interface-team.png" width="930" alt="A UI team with a designer, frontend developer and QA engineer, plus sample tasks"></a>
</p>

## Choose the tools for the job

Manage built-in capabilities, skills and external MCP services in the toolbox. Check document tools before working on a spreadsheet and developer tools before editing code. Confirm the target window, project folder and permissions before allowing computer or browser actions.

<table>
  <tr>
    <td width="50%" valign="top"><a href="../../docs/assets/readme/toolbox-view.png"><img src="../../docs/assets/readme/toolbox-view.png" alt="Built-in tools, skills and external MCP services in the toolbox"></a><br><sub>Built-in tools, skills and external MCP services in the toolbox</sub></td>
    <td width="50%" valign="top"><a href="../../docs/assets/readme/meeting-draft.png"><img src="../../docs/assets/readme/meeting-draft.png" alt="An editable meeting notes draft with the selected agent"></a><br><sub>An editable meeting notes draft with the selected agent</sub></td>
  </tr>
</table>

## Resources

[Documentation](../../docs/README.en.md) · [Install on Mac](../../docs/macos-installation.en.md) · [In-app updates](../../docs/updates.en.md) · [Data location](../../docs/storage-layout.en.md)

[Run and build from source](../../docs/development.en.md) · [Contribute](../../CONTRIBUTING.md) · [Security reports](../../SECURITY.md) · [Report an issue](https://github.com/gcsagroup/CodeBuddy-v1/issues) · [Downloads](https://github.com/gcsagroup/CodeBuddy-v1/releases)

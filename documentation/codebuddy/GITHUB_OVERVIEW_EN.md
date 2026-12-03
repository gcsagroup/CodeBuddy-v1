<div align="center">

<img src="../../ui/desktop/src/images/icon-512.png" alt="CodeBuddy" width="72" />

# CodeBuddy

[简体中文](../../README.md) · [繁體中文](GITHUB_OVERVIEW_ZH_TW.md) · English

</div>

Work with an AI assistant on your desktop. Read a codebase, edit a document or run a test, then inspect the files and results in the same conversation.

**[Download for Windows x64 · 1.43.23 preview](https://github.com/gcsagroup/CodeBuddy-v1/releases/download/codebuddy-1.43.23-preview-20261202/CodeBuddy-1.43.23-windows-x64.exe)** · **[Download for macOS Apple Silicon · 1.43.20 preview](https://github.com/gcsagroup/CodeBuddy-v1/releases/download/codebuddy-1.43.20-preview-20261122/CodeBuddy-1.43.20-macos-arm64.dmg)** · [All releases](https://github.com/gcsagroup/CodeBuddy-v1/releases)

[Start with one small task](#start-with-one-small-task) · [Run from source](#start-from-source) · [Documentation](../../docs/README.en.md)

![New Task with the Data Analyst role selected and a draft requesting a weekly report from three tickets](../../docs/assets/readme/workspace.png)

A weekly report starts with three sample tickets and the Data Analyst role. The prompt is still a draft. The screenshots show the Simplified Chinese interface in the Windows 1.43.23 source preview.

## Start with one small task

1. Connect a model in Settings. If you use a local model, start its service first.
2. Open New Task and choose a project folder or the default workspace. To explore an unfamiliar repository, try:

   > Read this project without changing any files. List its startup entry point and test commands, and cite the file paths where you found them.

3. Open the files cited in the reply. When you are ready to edit, specify the scope in the same conversation and ask the assistant to run the relevant tests.

Already on Windows 1.43.22? Check the preview channel in General settings. Starting with 1.43.23, a Download update button appears beside Settings when a compatible release is found. [In-app updates](../../docs/updates.en.md)

## Inside the workspace

### Choose an assistant for the task

Open Custom Agents and select Use now on the Data Analyst card to return to the composer shown above. The role uses the conversation’s model and permissions.

![Six role templates, including a developer, product manager and data analyst](../../docs/assets/readme/agents.png)

### Choose the tools you need

Filter the Toolbox by built-in capability, skill or external MCP service. Each card shows whether a tool is enabled and whether it has been verified. For a PDF task, start with the PDF and web files card.

<details>
<summary>Show the Toolbox screenshot</summary>

![Built-in tool cards for development, project memory and PDF and web files](../../docs/assets/readme/toolbox.png)

</details>

## Start from source

The desktop is built with Electron and TypeScript. The official DeepSeek Harness handles agent execution, permissions and context compaction. Rust powers standalone MCP tools. [Runtime guide](../../runtime/harness/README.en.md)

Prepare Git, Node.js 24.x, the pnpm version pinned in `ui/package.json`, and existing project dependencies. Building independent native tools also requires the Rust toolchain pinned in `rust-toolchain.toml`, Visual Studio C++ Build Tools, Windows SDK and LLVM/Clang.

From the repository root:

```powershell
.\start-preview.ps1
```

The launcher uses existing dependencies and starts the runtime and Electron. Preview and packaged data default to `~/.CodeBuddy`, with launch logs under `logs/preview` and default workspaces under `workspaces`. Configure your model in Settings. Existing projects keep their locations. See the [storage layout](../../docs/storage-layout.en.md) for overrides and migration.

## Windows package

```powershell
node scripts/build-harness-windows.cjs --installer=inno
```

The installer defaults to `ui/desktop/out/make/inno.windows/x64/CodeBuddy-Setup.exe`. If that file exists, the build writes the new installer and its receipt to a fresh `build-*` subdirectory. It uses existing Inno Setup 6.7+ and the Simplified Chinese translation; see the [build instructions](../../README.md). The Squirrel compatibility path remains available with `--installer=squirrel`. The default data directory is `~/.CodeBuddy`; older data directories are not imported or overwritten automatically.

The installer shows the current operation and component directly above its progress bar. Internal paths and file-level details remain in diagnostic logs; there is no expandable details panel. See the [installer UI guide](../../docs/windows-installer-ui.en.md).

Prepare `runtime/py` and `runtime/office` using the [Office builder](../../scripts/office-builder/README.md) before first packaging. Preparation downloads dependencies; ordinary packaging copies and verifies existing files. The package includes Node and the required runtime payload. Project-specific development toolchains remain project prerequisites.

Prepare independent MCP tools in `runtime/tools/bin` according to `runtime/tools/provenance.json`. The offline build command is:

```powershell
cargo build --offline -p goose-mcp --features rustls-tls --bin codebuddy-tools --jobs 1
```

When replacing an artifact, update and verify its size and SHA256 in the provenance record and `runtime/builtin-artifacts.mjs`. Runtime dependencies are pinned in `runtime/harness/package-lock.json`.

Windows staging copies release `vcruntime140.dll` and its upstream license from the prepared Python payload beside the native tools. Missing payload fails the build; nothing is downloaded or installed. Stage verification compares the DLL with its source so a developer machine's system runtime cannot hide a missing dependency.

`node scripts/build-harness-windows.cjs <stage-directory> --make-only` resumes packaging only when the existing application and stage match the same source. Use `--finalize-only` when NuGet completed but Squirrel finalization stopped; archive identity is checked first. Source changes require a fresh build and stage.

## Use and verification

1. Configure the model endpoint, credentials and model in Settings.
2. Open a task in the default workspace or select a project.
3. Start with a read-only project analysis, then specify the intended changes and acceptance conditions.
4. Check file differences, tool receipts and test exit codes. A model's completion message is not an independent acceptance result.

Skills and external MCP services retain their own configuration and permissions. GitHub account authentication and GitHub MCP activation are separate. Never commit credentials or local chat data.

From `ui/desktop`, run `corepack pnpm run typecheck`, `corepack pnpm run test:run` and `corepack pnpm run lint:check` for desktop checks. Runtime integration tests live under `runtime/tests` and `runtime/harness/test`.

Windows checks do not establish macOS or long production-project acceptance. See [delivery and acceptance records](../../docs/reconstruction) for evidence and remaining work. Historical version names and results remain historical facts. Third-party licenses, copyrights and source records are retained, including `runtime/harness/PROVENANCE.json`.

[Documentation](../../docs/README.en.md) · [Security](../../docs/security.en.md) · [Contributing](../../docs/contributing.en.md) · [Issues](https://github.com/gcsagroup/CodeBuddy-v1/issues)

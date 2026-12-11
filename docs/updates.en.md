# In-app updates

[简体中文](updates.zh-CN.md) · [繁體中文](updates.zh-TW.md)

Windows users on 1.43.20 or 1.43.21 need to install 1.43.22 over their existing installation once from GitHub Releases. The old update URL returns HTTP 301 after the repository transfer. Connect your GitHub account in settings to check releases from `gcsagroup/CodeBuddy-v1`. In general settings, select stable or preview, check, download, then restart to update. Stable excludes prereleases. Save files, finish running tasks and close terminals first. Updates retain the installation location, data directory, chats, settings and workspaces; do not delete user data beforehand.

The Electron main process uses the existing GitHub CLI credential transiently. It never embeds credentials in packages, manifests, logs or renderer state and does not use MCP tokens. Recheck after switching accounts. Downloads can be retried; resume and automatic downgrade are not supported in this first release.

Windows uses Inno EXE packages. Mac updates require a signed `.app` ZIP with the same signing identity; DMG is for first installation. Apple Development is for this internal acceptance only. External distribution needs Developer ID Application signing and notarization. Intel requires a separate x64 build.

Increment the semantic version in `ui/desktop/package.json`. Use tag `codebuddy-<version>` or `codebuddy-<version>-<batch>`. Generate the manifest with the existing Node runtime:

```text
node scripts/create-update-manifest.cjs 1.43.14 codebuddy-update.json win32:x64:CodeBuddy-1.43.14.exe darwin:arm64:CodeBuddy-1.43.14.zip
```

Keep the Release as a draft until all packages and `codebuddy-update.json` are uploaded and remote sizes/SHA-256 hashes verified. Legacy releases without a manifest are skipped. Use a new version for replacement packages. Internal acceptance releases should be prereleases; publish to stable only after acceptance.

Electron owns authentication, selection, download and integrity state. Harness prevents shutdown during admitted requests or tasks and flushes state before exit. The Windows helper waits for process exit, invokes Inno at the original path and checks the installed version. Electron/Squirrel handles Mac signature verification and application replacement. Cached bytes are checked again before installation. Windows failure receipts live under `updates` in Electron user data and are reported on next launch. There is no business-data migration rollback mechanism.

Automated tests and real installed-version upgrade acceptance must be reported separately. Compare chats, preferences and encrypted credentials before and after, and verify the running version and resource provenance.

References: [Electron](https://www.electronjs.org/docs/latest/tutorial/updates), [Inno](https://jrsoftware.org/ishelp/topic_setupcmdline.htm), [Apple ATS](https://developer.apple.com/documentation/bundleresources/information-property-list/nsapptransportsecurity/nsallowslocalnetworking). Existing components are reused; no new updater framework was added.

The Windows helper acknowledges startup and installation handoff before the application exits. Earlier internal previews had a helper startup defect and were withdrawn; manually install this build over those versions. Acceptance uses a fixed internal 1.43.12 fixture upgrading to 1.43.13. Mac automatic-upgrade acceptance is deferred at the user’s request; this batch distributes only Windows x64 through the update manifest.

Install GitHub CLI and sign in with a personal account that can read the repository. The Windows helper uses system PowerShell modules to avoid conflicts with inherited PowerShell 7 module paths. It validates the installer before the application exits, and checks it again before installation.

Starting with 1.43.14, the default channel is preview, including prereleases. Users can still select stable explicitly. The renderer, main process and calls without an explicit channel use the same default.

The installed app checks 15 seconds after readiness and every six hours after a successful check. Settings show waiting, checking, failure, last check time and next scheduled time for the current run. Network consent and a connected GitHub account are required. Transient network, timeout and server failures retry after 1, 5 and 15 minutes, then return to the six-hour interval. Account and release configuration errors do not receive rapid retries. Focus, system resume and network recovery request another check at most once per minute, without interrupting downloads or installation.

A compatible release shows a six-second notification once per version in the same user profile, while the sidebar Download update action remains available. Downloads and installation require user action. Choose Later at restart confirmation to keep working with the download ready. An ordinary quit does not install the update.

Acceptance uses separate user profiles, workspaces and caches. A temporary installation directory alone does not isolate the production installer's shared uninstall registration and URL protocol changes. Full overwrite-upgrade acceptance requires an isolated operating system.
## Update panel and recovery

The sidebar opens a compact update panel without leaving the conversation. Closing it does not cancel downloads. Preferences and diagnostics are expandable; the main process owns all update state.

Download records are atomically stored in Electron user data at `updates/download.json`, without credentials or download URLs. Startup validates version, channel, platform, architecture and the complete file's size/SHA-256. Complete downloads return to ready; interrupted downloads offer an explicit retry, without automatic installation or partial-file resumption. Legacy clients without a record retain normal discovery; a manual check can verify and reuse an existing complete package. Incompatible or obsolete records are ignored, while invalid records allow a new check. Recovered installation also requires validation against the authenticated release source; offline failures retain the file for retry.

Installation environment checks run before task settlement. Windows portable copies, Mac DMG/App Translocation and unwritable Mac installation directories show actionable errors and retain downloads without stopping work, closing terminals or starting an installer. Native signature checks remain owned by the system updater. Passing preflight does not guarantee that antivirus or the OS will subsequently allow installation.

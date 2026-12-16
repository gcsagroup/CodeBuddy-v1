# In-app updates

[简体中文](updates.zh-CN.md) · [繁體中文](updates.zh-TW.md)

If the old client cannot check for updates, quit and install 1.43.25 or later over the existing copy. Keep the original data directory. Clients running 1.43.24 still use the old sign-in flow until upgraded.

Allow network access in General settings. Installed builds read public releases from gcsagroup/CodeBuddy-v1 anonymously. No GitHub account, CLI or token is needed. Automatic checks can be disabled.

Windows uses Inno EXE packages. Mac updates require a signed `.app` ZIP with the same signing identity; DMG is for first installation. This internal build does not use a company certificate. External distribution needs Developer ID Application signing and notarization. Intel requires a separate x64 build.

Increment the semantic version in `ui/desktop/package.json`. Use tag `codebuddy-<version>` or `codebuddy-<version>-<batch>`. Generate the manifest with the existing Node runtime:

Place build-receipt.json, artifacts.json, CodeBuddy-1.43.25-windows-x64.exe and CodeBuddy-1.43.25-macos-arm64.zip in the staging folder. Use the actual product version in package names. The command below checks versions, sizes and SHA-256 and creates the manifest without publishing. Ad-hoc Mac packages are for internal tests only.

```text
node scripts/create-update-manifest.cjs --release-dir ./release
```

Keep the Release as a draft until all packages and `codebuddy-update.json` are uploaded and remote sizes/SHA-256 hashes verified. Legacy releases without a manifest are skipped. Use a new version for replacement packages. Internal acceptance releases should be prereleases; publish to stable only after acceptance.

Electron owns release selection, download and integrity state. Harness prevents shutdown during admitted requests or tasks and flushes state before exit. The Windows helper waits for process exit, invokes Inno at the original path and checks the installed version. Electron/Squirrel handles Mac signature verification and application replacement. Cached bytes are checked again before installation. Windows failure receipts live under `updates` in Electron user data and are reported on next launch. There is no business-data migration rollback mechanism.

Automated tests and real installed-version upgrade acceptance must be reported separately. Compare chats, preferences and encrypted credentials before and after, and verify the running version and resource provenance.

References: [Electron](https://www.electronjs.org/docs/latest/tutorial/updates), [Inno](https://jrsoftware.org/ishelp/topic_setupcmdline.htm), [Apple ATS](https://developer.apple.com/documentation/bundleresources/information-property-list/nsapptransportsecurity/nsallowslocalnetworking). Existing components are reused; no new updater framework was added.

The Windows helper confirms handoff before exit and rechecks the file before installation. Recovered downloads require validation against the public release.

Checks start 15 seconds after readiness and repeat every four hours. Temporary failures retry after 1, 5 and 15 minutes. Rate limits defer checks until the next cycle. Fresh profiles default to stable and saved channel choices are respected. Stable ignores prereleases. Both channels skip drafts and incompatible platforms or architectures. A dot by Settings and the sidebar button indicate an update. Downloads start on click and installation requires confirmation.

A compatible release shows a six-second notification once per version in the same user profile, while the sidebar Download update action remains available. Downloads and installation require user action. Choose Later at restart confirmation to keep working with the download ready. An ordinary quit does not install the update.

Acceptance uses separate user profiles, workspaces and caches. A temporary installation directory alone does not isolate the production installer's shared uninstall registration and URL protocol changes. Full overwrite-upgrade acceptance requires an isolated operating system.
## Update panel and recovery

The sidebar opens a compact update panel without leaving the conversation. Closing it does not cancel downloads. Preferences and diagnostics are expandable; the main process owns all update state.

Download records are atomically stored in Electron user data at `updates/download.json`, without credentials or download URLs. Startup validates version, channel, platform, architecture and the complete file's size/SHA-256. Complete downloads return to ready; interrupted downloads offer an explicit retry, without automatic installation or partial-file resumption. Legacy clients without a record retain normal discovery; a manual check can verify and reuse an existing complete package. Incompatible or obsolete records are ignored, while invalid records allow a new check. Recovered installation also requires validation against the public release source; offline failures retain the file for retry.

Installation environment checks run before task settlement. Windows portable copies, Mac DMG/App Translocation and unwritable Mac installation directories show actionable errors and retain downloads without stopping work, closing terminals or starting an installer. Native signature checks remain owned by the system updater. Passing preflight does not guarantee that antivirus or the OS will subsequently allow installation.

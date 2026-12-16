# Capability import and removal of video generation and calling

2026-11-30. Implements original items 2 and 3, including Claude Code compatibility. Agent unification is excluded.

[简体中文](capability-import-and-removal.zh-CN.md) · [繁體中文](capability-import-and-removal.zh-TW.md)

Open Settings → **Import and export** → Scan. Optional locations include custom Codex/Claude Code roots, a selected project and additional skill directories. Review sources, compatibility and conflicts, then import selected items. Skills can be copied with relative resources or shared from their original directory. Sharing detects source changes without writing back. New skills and MCP connections start disabled; enable them through their management pages. Review MCP commands, addresses, credentials and connectivity first. Import success does not prove connection or tool execution success.

Supported sources: Codex Home skills, user/project `.agents/skills`, Codex `config.toml`; Claude `.claude/skills`, user `.claude.json`, explicitly selected project entries and `.mcp.json`. Supports standard local `SKILL.md`, basic stdio/HTTP MCP, static environment variables/headers, credential-variable references, Codex nonempty tool allow lists, startup timeouts (`startup_timeout_sec`) and tool timeouts. Configure referenced variables in CodeBuddy; login sessions are not transferred.

The scanner checks enabled Codex plugins with a single locally cached version. You can select portable MCP configurations. Search by name to see why plugin instructions or host-dependent services need adaptation. The scanner flags services disabled at the source and checks explicit working directories and executable paths. Test commands resolved through PATH, dependencies and authentication in Toolbox. When services share a tool name, verify the service name in discovery and in the actual call.

Host-specific Claude hooks, fork context, agent/model/allowed-tools, dynamic commands and argument substitution require adaptation. Unsupported MCP fields such as SSE, dynamic header helpers, command-argument expansion and deny lists are rejected rather than silently ignored. Legacy commands, cloud plugins and built-in tools are not automatically converted. Scans execute/install nothing and do not log in. Connection-bound snapshots expire after ten minutes; sources are rechecked before import. MCP uses existing encrypted storage. Conflicts never overwrite files. Copying follows existing safe-tree rules and can reject internal symbolic links. MCP does not synchronize bidirectionally; edit imported connections through tool management.

Removed: right-side Call tab, main-chat call action, dedicated realtime UI and service; obsolete panel selection returns to the start view. Video generation is no longer registered or offered in model selection/discovery/tests. Speech input, read-aloud, image generation, the media library and historical videos remain. No destructive migration of user media occurs.

References: [Codex skills](https://learn.chatgpt.com/docs/build-skills), [Codex MCP](https://learn.chatgpt.com/docs/extend/mcp?surface=cli), [Claude skills](https://code.claude.com/docs/en/skills), [Claude MCP](https://code.claude.com/docs/en/mcp). Existing parsers and host APIs are reused; no dependency or external implementation was added.

Validation source: `D:\CodeBuddy-v1`, `main`, revision `77db4b63cb9bdef191d3ba9bb60142bf36373adb` plus these uncommitted changes. Related Node/Vitest checks cover import, sharing, encryption, Library/Compat integration, UI and media. Results are recorded under `.local/capability-*.log`. Desktop acceptance uses `start-preview.ps1` with the isolated `.local/capability-import-acceptance/profile`; this does not establish live-model, paid-provider or macOS acceptance. Nothing was committed or pushed.

Environment incident: the initial Corepack/pnpm test invocation unexpectedly reconciled dependencies and generated the SDK. It was stopped when observed. Output reported zero downloads, but dependency contents changed. No manual reinstall or cache cleanup followed; subsequent tests used existing npm scripts. Generated source has no additional Git content diff.

## Final verification

Related Node tests: 58 passed, exit 0, including real ACP shared registration. Related UI tests: 25 passed, plus the earlier 60 image/workspace tests; typecheck and targeted ESLint passed. English extraction consistency and both Chinese locale validations passed. All-locale validation still fails on four pre-existing sessionDraft keys in each of 13 locales, confirmed against HEAD. New import navigation labels are present in all locales.

Current-source Electron verified Codex copying, Claude sharing, disabled defaults, enable confirmation and persistence. Claude enablement survived restart. HTTP MCP import, listing and saved enablement passed. Image settings expose only image models; the workspace call tab is absent and push-to-talk remains. MCP connection testing stayed pending without a success receipt: complete MCP tool execution E2E has NOT passed. Live models, cloud services, macOS and installers were not accepted.

Source hash: 2f371df4895b9b066ffbd312b26f61b9743163f086e43e63b5627243a95eca18. Evidence: .local/capability-import-acceptance/. No commit or push. i18n:extract also invoked pnpm internally and repeated dependency reconciliation; it was interrupted, without manual reinstall or restoration.

## UI · 2026-11-30

UI reference update: category switches, an import result summary, and counted scan-detail tabs. Individual selection and copy/share options are collapsible; Add directory opens source settings. This only changes the import UI. Current-source desktop acceptance verified batch selection/import, the result summary, directory expansion and detail tabs.

![Import categories reference](assets/agent-center-plan-2026-11-30/import-categories-reference.png)

![Import result reference](assets/agent-center-plan-2026-11-30/import-result-reference.png)

## Completed follow-up acceptance · 2026-11-30 (supersedes earlier pending results)

Scope: requested items 2 and 3 and related regressions, Windows source checkout main / 77db4b63c plus uncommitted changes. Source hash 407d5e8dac4b19679ea1e37952c9e9ac3013638c8f98c82b55a936a697fc3f4f; restartRequired=false. No packaging, commit or push.

Related Node suites: 79 passed; full ACP contract suite: 30 passed; media library/speech playback: 18 passed. Six related UI files: 99 passed. All exited 0. Typecheck, English extraction consistency and both Chinese locale checks passed. The pre-existing sessionDraft omissions in other locales remain; this is not an all-repository gate claim.

Real Electron imported Codex stdio with a disabled default and tested its connection successfully (177 ms, one tool); Claude HTTP also succeeded (36 ms, one tool). An invalid loopback address produced a visible failure; unsaved form changes were discarded. The actual configured Gemma model completed project session 4493597b-123f-44b8-8d55-54e02290e482 in about 29 seconds, loading both skills, reading the copied reference and updated shared source through the native read tool, and calling both imported MCP tools. Native receipts and server wire logs verify CODEX_STDIO_VERIFIED_2648 and ACCEPTANCE_MCP_VERIFIED_7319. No write/edit/shell calls occurred. An earlier main-conversation attempt repeatedly chose an MCP resource reader for local files and was stopped, not counted as passed.

Acceptance exposed leftover video-tool references in media polling and cancellation. runtime/compat.mjs now handles only image jobs and rejects video operations while preserving historic video files; runtime/tests/acp-contract.test.mjs covers this regression. No new media polling errors occurred after restarting the fixed build.

Evidence: .local/capability-import-acceptance/final-real-model-evidence.json, MCP wire logs and connection/model screenshots. Coverage is Windows source preview, controlled local MCP services and an actual LAN model, not macOS, installers or arbitrary third-party OAuth/cloud compatibility. No human microphone/audio listening test was performed. Earlier pending MCP acceptance is superseded by real success/failure receipts; the old waiting incident was not conclusively attributed.

Cleanup: both fixture MCP entries were disabled in the isolated preview and their helper processes stopped. Acceptance conversations, evidence and the latest preview remain available for inspection.

## Export skills and MCP configuration

The settings page is now “Import and export”. An “Export content” card below scan details opens the ZIP save dialog. Expand “Choose content and learn more” to select skills and/or MCP. Cancel creates no file; write failures are displayed.

Exports global and registered shared skills with companion files, and configured MCP servers including disabled connections. Excludes bundled plugin skills, project-only skills, conversations and login sessions. Duplicate skill names use separate folders. Exports exceeding 32 MiB or 4096 files fail explicitly. Unreadable skills are not silently omitted; symlinks inside skill trees are rejected.

The ZIP contains `skills/`, disabled MCP configuration in `config.toml`, and a `manifest.json` inventory of content and required variables. Environment/header values become variable references; URL query values become `REPLACE_ME`. Commands, arguments and original skill files can still contain sensitive material: review before sharing. ZIP is not encrypted. Export does not start servers or modify sources.

To import again, extract the ZIP and set Codex Home under Scan locations to that directory. Scan and import, then fill variables, URL query values and machine paths before enabling. Tool allow lists and timeouts are preserved; restrictions that cannot be represented cause export to fail.

Reuses fflate 0.8.3 (MIT) from the locked Harness distribution without dependency installation. [ZIP API](https://github.com/101arrowz/fflate/blob/master/docs/functions/zip.md). Library management owns skill reads, settings owns MCP configuration, and desktop saving reuses existing interfaces.

### Acceptance (2026-11-30)

Source: `main / 77db4b63` plus local edits, launched with official `start-preview.ps1`. Backend `node --test runtime/tests/capability-import.test.mjs`: 9 passed; four settings component test files: 22 passed; `npm run typecheck` and locale compilation: exit 0. Real Windows desktop native save produced a 5,253,188-byte ZIP with 184 files, 6 skills and 5 MCP configurations. Relative resources, scanning the extracted archive through the actual import UI, and cancelling the native save dialog passed. Connections were not reimported or enabled. Evidence: `.local/capability-import-acceptance/export-evidence.json`. Automatic approval blocked deletion of the extracted acceptance directory, so it remains. No commit, push, installer build or macOS acceptance.

### UI simplification (2026-11-30)

The default page has two cards: import and export. Scan locations/results and export options expand on demand. No-content results hide category selectors and the zero-item import button. Duplicate headings, scan buttons and decorative borders were removed. Frontend-only change. All 6 relevant component tests passed; real desktop checks passed for scanning, empty state, expanded directories/results, export selection and one-screen visibility.

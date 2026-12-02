# Performance optimization acceptance

Workspace: D:\CodeBuddy-v1, main at 77db4b63cb9bdef191d3ba9bb60142bf36373adb plus existing and current uncommitted edits. Local builds and isolated tests only. Existing installations, original benchmark attempts and scores remain unchanged. Nothing pushed.

## Changes

- History image preparation uses four concurrent receipt workers with deduplication, ordered replay and the original synchronous path when no repair is needed.
- Adapter publication reuses weak message indexes; the previous isolated benchmark measured a median 298.45 → 129.60ms.
- Session-store reads reuse the published list for unchanged immutable history, returning an independent array to each caller. With 2500 messages, 1500 reads and seven rounds, median overhead measured 73.96 → 4.57ms. This is not overall application latency.
- Shell description defaults remove avoidable validation retries while retaining execution arguments, types and permission checks.
- Staged verification caught Windows trying to resolve an unshipped Bash plugin. Windows now uses its existing PowerShell contract; other platforms load only Bash. An isolated no-Bash regression passes, and distribution verification executes a real shell command without description.
- Packaging now stages the UI-owned smol-toml, yaml and zod dependency closures from their actual owners. The first build incorrectly resolved smol-toml from Harness. An isolated test verifies real TOML round trips, YAML parsing and Zod using only staged paths. No dependency installation or alteration of the separate capability-import changes.
- A stale conversation assertion now verifies the separate native stop receipt, precise elapsed time and folded state. Product behavior was not changed to satisfy it.
- Real packaged-window acceptance exposed a pet IPC startup race. Navigation now handles an unavailable optional initial query while retaining session status; the existing pet owner publishes its initial snapshot through pet-changed after initialization. No polling, blocked main-window startup or invented task state. Component and owner regressions cover recovery.

## Verification

Existing Node 24.20.0; evidence: .local/performance-final-20261201. Commands are recorded in the Simplified Chinese counterpart.

| Check | Result |
| --- | --- |
| ACP, history, startup, tool discovery, skills and Shell contracts | 74/74, exit 0 |
| Snapshot, notification adapter, store and controller | 174/174, exit 0 |
| App, health check, service lifecycle and startup diagnostics | 50/50; the separately identified stale conversation assertion was repaired |
| Conversation, stopping, folding and progressive loading after repair | 120/120, exit 0 |
| TypeScript --noEmit | exit 0 |
| Dependency closure and isolated staged module execution | 4/4, exit 0 |
| Local benchmark adapter regressions | 4/4, exit 0 |
| Platform-aware Shell bootstrap and discovery follow-up (overlapping earlier coverage) | 22/22, exit 0 |
| Pet initialization, navigation recovery and existing interactions | 41/41, exit 0 |
| TypeScript after the last frontend fix | exit 0 |
| Targeted ESLint for nine changed TypeScript files | exit 0 |

## Build and product acceptance

The documented Windows command is node scripts/build-harness-windows.cjs --installer=inno. The first attempt exited 1 due to dependency ownership; the second exited 1 due to unintended Bash loading. The third build exited 0, but its real-window acceptance caught the pet startup race and therefore failed. That package is not the final delivery. The fourth build includes the fix, exited 0 and passed real packaged-window acceptance.

The prior installed-app automation timeout was traced to the actual D-drive executable's disabled EnableNodeCliInspectArguments fuse: Playwright Electron waits for the Node debugger started by --inspect=0. Current acceptance uses the real packaged window over browser CDP without changing fuses. This is separate from first-load backend latency. The failed third candidate retained all 2514 messages on open/reopen/refresh; its timings were collected during installer compression and are not idle-machine benchmarks. Failure evidence is retained separately.

After packaging finished, two real-window runs passed open/reopen/refresh with 2514 messages and 1219 tool results. A separate missing-workspace/retry run passed. No page errors; the actual pet owner was ready. Normal and recovery screenshots were visually inspected, and all test applications were closed. The fixture preserves exported customer history but creates fresh native permission state; the customer's original native execution journal is unavailable. Checkpoint continuation is therefore not certified. No model or historical tool execution occurred.

| Real-window measurement | Round 1 | Round 2 |
| --- | ---: | ---: |
| Process start to visible history entry | 5.19s | 6.05s |
| History navigation to visible conversation and composer | 5.15s | 4.64s |
| Reopen same session | 0.96s | 0.59s |
| Refresh to visible conversation and composer | 3.36s | 3.47s |

Internal load_start → visible_commit measurements were 4287/3844ms, hot reopen 251/186ms, refresh 2033/2924ms. These exclude some automation interaction/wait time and must not be mixed with the table. These runs are not a controlled startup comparison with earlier development or installed versions; OS cold boot was not tested.

Both `node .local/performance-final-20261201/packaged-acceptance.cjs packaged-final` and the corresponding `packaged-missing missing` command exited 0. Their directories contain independent receipts. Distribution verification also passed native sessions, real no-description shell execution, Office, code navigation, built-in MCP discovery/calls, synthetic credential protection and compatibility-server startup. Independent desktop-input tooling was not tested.

Local 1.43.21 candidate: `ui/desktop/out/make/inno.windows/x64/build-DpyrKj/CodeBuddy-Setup.exe`, 305310854 bytes, built 2026-12-01 10:34 Beijing time. Installer SHA-256: `d60a63e048e67777e6fe635d5bee3860c92943862ececa90f982836374e8370d`; app.asar: `e68874430e21ecb3790a412f97bef9f4c43ea252e46358ff08e25e015cc4accc`; Harness sourceDigest: `e1d07450261be7d8c2585a3fb9009eac7ce80199247b494da5587bc1150ef236`. The latter covers Harness distribution content; the frontend is identified by the app.asar hash and source inventory.

The installer was not executed and neither existing installation was overwritten. Acceptance covers its actual packaged input, not installation/upgrade/uninstallation, macOS/Linux or unrelated repository features. Relevant automation, native distribution checks and the Windows product scenarios passed. Changes remain local and uncommitted.

`node .local/performance-final-20261201/finalize-evidence.mjs` exited 0. All 3125 persisted updates in both scenarios match the original imported projection exactly, retaining 2514 messages. Installer and tested app.asar hashes match the build receipt. final-receipt.json records revision and hashes for 20 source/test files; git-status-final.txt records the dirty workspace.

Test applications and build processes have exited. Automatic approval review rejected deletion of this batch's three obsolete target/harness-package-* directories and the superseded build-s5L5MA installer with only “blocked by policy”; no specific reason was supplied. No bypass was attempted. Those obsolete artifacts remain, so cleanup is incomplete. Only build-DpyrKj is the final delivery.

## Model measurements

The user authorized three real-model pairs. All six returned deepseek-v4.1-flash:1017 with actual max_tokens=32000 and reasoning_effort=max. Existing credentials remained in proxy memory and were not printed or copied. Each attempt used a fresh session/workspace. Only this batch's optional Shell label patch was toggled in memory; this is not a rerun of historical versions. Execution order was before/after, after/before, before/after. All six passed independent artifact checks, including empty/negative/ordinary array inputs for the repaired code. One initial local configuration preflight made zero HTTP requests and consumed no tokens; its record was retained separately.

| Task | Requests before→after | Total tokens before→after | Seconds before→after |
| --- | --- | --- | --- |
| Explicit missing-description reproduction | 5→4 | 40156→31963 | 10.23→11.82 |
| Ordinary JSON aggregation | 5→5 | 37811→37666 | 9.70→9.90 |
| Ordinary code repair | 9→8 | 80009→71832 | 20.92→19.90 |
| Total | 19→17 | 157976→141461 | 40.85→41.62 |

This small sample used 10.45% fewer total tokens including cached input, but total time did not improve. Actual error receipts show one extra missing-description rejection in the reproduction baseline; the ordinary code baseline instead read a nonexistent package.json, so that difference cannot be directly attributed to the label patch. The explicit reproduction is not representative of normal task frequency. Single samples, service caching, model variation and concurrent packaging I/O prevent broad causal claims. Details: model-summary.json and model/*/*/result.json. No history trimming, planner replacement or permission weakening. Historical benchmark vision alignment and reference-source isolation are not certified by these checks.

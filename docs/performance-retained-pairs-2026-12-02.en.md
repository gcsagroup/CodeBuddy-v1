# Retained version, paired acceptance

The baseline is the working source at the start of this round. Each launch starts a new preview process and ends when the home input is enabled and history navigation is visible. The first pair starts without a trusted SDK cache receipt. Warm pairs follow AB, BA, AB. The OS file cache was retained. Installed-app cold starts were not measured.

## Full development preview startup and conversation navigation

| Round | Startup (s) | Reload (s) | Reopen (s) | First turn (s) |
| --- | ---: | ---: | ---: | ---: |
| Cache creation | 22.234 → 23.191 | 2.501 → 2.578 | 0.693 → 0.955 | 0.780 → 0.721 |
| 1 | 22.287 → 19.791 | 2.546 → 2.536 | 1.014 → 1.008 | 0.772 → 0.744 |
| 2 | 23.235 → 19.232 | 2.470 → 2.526 | 1.034 → 0.963 | 0.732 → 0.613 |
| 3 | 22.835 → 19.508 | 2.475 → 2.515 | 0.853 → 1.496 | 0.620 → 0.769 |

## Live JSON task

Three pairs used the original deepseek-v4.1-flash:1017 model at max effort with a 32,000 output limit on the actual desktop ACP main-agent configuration. All six saved outputs passed an independent exact key/value check. Token totals include titling. Task time runs from session/prompt to completion. The subsequent SDK change affects preview preparation only. Model-side source hashes match the corresponding desktop versions and all 30 generated SDK files match across runs.

| Round | Task duration (s) | Total tokens | Main requests |
| --- | ---: | ---: | ---: |
| 1 | 9.919 → 9.122 | 27,846 → 27,871 | 4 → 4 |
| 2 | 9.658 → 9.653 | 27,809 → 27,639 | 4 → 4 |
| 3 | 13.140 → 16.292 | 35,303 → 37,421 | 5 → 5 |

## Changes and scope

The default settings prompt now scopes inspection to named inputs and dependencies and accepts existing verification evidence. Custom prompts retain their precedence. Neither version listed the directory or read sum.cjs in any of the six runs. Both made the same number of main requests within each pair. In pair three the baseline rejected valid Int64 values and checked again. The retained variant rewrote equivalent JSON numbers from 2.0 and 7.0 to 2 and 7. In the preceding experiment the assistant reported discarding sum.cjs after finding subtraction there. The default instruction, directory-listing example in a tool label and filename are possible contributors, without individual causal attribution. Both variants inherited the same 13,065-byte repository instruction block.

The Windows preview uses the existing tsc, verifies its incremental state and each recorded output, and rebuilds missing or corrupted SDK files. Failed or interrupted compilation invalidates the cache receipt. SQLite releases the shared SDK lease on process exit. The MCP app renderer now loads when a card is displayed. The startup table includes both the initial cache build and all warm pairs.

D:/CodeBuddy-v1 · main@77db4b63cb9bdef191d3ba9bb60142bf36373adb · Local dirty working tree. No commit, push or release.

[ACP](D:/CodeBuddy-v1/.local/retained-pairs-20261202/audited.json) · [Electron](D:/CodeBuddy-v1/.local/retained-pairs-20261202/final-start.json) · [512 turns](D:/CodeBuddy-v1/.local/retained-pairs-20261202/extended-after.json) · [Launcher](D:/CodeBuddy-v1/.local/retained-pairs-20261202/launcher-tests.log) · [UI](D:/CodeBuddy-v1/.local/retained-pairs-20261202/ui-tests.log) · [Settings](D:/CodeBuddy-v1/.local/retained-pairs-20261202/settings-tests.log)

## Acceptance and limits

All desktop runs with 2,514 messages passed home, history, refresh, reopen and first/middle/last navigation checks. Reopening in warm pair three took 0.85→1.50 s. The local Harness fixture completed 512 turns and 480 real file reads and restored 5,129 events after reopening. All four transient owner maps emptied, and the last callback was collected. JS heap after forced GC grew from 47.12 to 68.63 MiB and settled at 68.60 MiB with history retained. Multi-day memory bounds remain unverified.

The first MCP card test stopped at the collapsed activity group. The second opened the group and observed the network-permission denial. With networking enabled in the isolated loopback-only fixture configuration, the real window displayed the chart. The renderer and proxy iframe loaded on expansion, with no renderer request on home reload. The first fixture required forced shutdown; all three recorded processes were confirmed gone. Automatic approval review rejected recursive cleanup of four verified experiment output directories. [MCP Electron](D:/CodeBuddy-v1/.local/retained-pairs-20261202/chart-profile-6AvWOF-receipt.json)

- `node --test runtime/tests/settings-runtime.test.mjs` — 16/16, exit 0
- `node --test --test-concurrency=1 scripts/prepare-preview-sdk.test.cjs scripts/start-harness-preview.test.cjs` — 12/12, exit 0. [SIGTERM](D:/CodeBuddy-v1/.local/retained-pairs-20261202/interrupt-test.log)
- `node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/components/ToolCallWithResponse.test.tsx src/components/ConversationTimeline.test.tsx src/components/ProgressiveMessageList.test.tsx` — 127/127, exit 0
- `node ../node_modules/typescript/bin/tsc --noEmit`, `eslint src/components/ToolCallWithResponse.tsx --max-warnings 0` — exit 0
- `node .local/retained-pairs-20261202/pairs.cjs`, `node .local/retained-pairs-20261202/final-start.cjs`, `node --expose-gc .local/retained-pairs-20261202/native-soak.mjs after --soak` — exit 0

[settings.mjs](D:/CodeBuddy-v1/runtime/settings.mjs) · [ToolCallWithResponse.tsx](D:/CodeBuddy-v1/ui/desktop/src/components/ToolCallWithResponse.tsx) · [start-harness-preview.cjs](D:/CodeBuddy-v1/scripts/start-harness-preview.cjs) · [prepare-preview-sdk.cjs](D:/CodeBuddy-v1/scripts/prepare-preview-sdk.cjs) · [prepare-preview-sdk.test.cjs](D:/CodeBuddy-v1/scripts/prepare-preview-sdk.test.cjs) · [.gitignore](D:/CodeBuddy-v1/.gitignore)

# Refresh, task-step and stability acceptance (2026-12-01)

This batch is implemented and verified. Refresh and aggregate task usage improved. Startup did not improve; task variability and redundant readbacks remain. This is not completion of every performance target.

## Changes and evidence

Actual Electron CPU samples identified repeated transcript scans and snapshot publication. Within the existing adapter, `ui/desktop/src/acp/adapter/shared.ts` indexes current owners and identities and copies changed messages while isolating each published list. `messages.ts` keeps append-only source arrays; `tools.ts` reuses identity lookup; `gooseSessionNotifications.ts` replaces arrays on structural insertion so indexes rebuild. `shared.test.ts` covers long replay, prior snapshots, identity changes, insertion and removal. No protocol, persistence, permission or native execution ownership changed.

`runtime/harness/driver.mjs` replaces only existing action guidance: batch independent reads/checks, combine compatible computation/write/assertions, verify requirements rather than incidental formatting, and reuse valid receipts. There are no benchmark-specific answers or keyword control rules. Guidance grew by 269 characters; measured savings arise from fewer round trips, not a shorter prompt.

## Desktop comparison

Three runs per candidate, same workspace, fixture and settings. Timings did not overlap builds, model experiments or heap analysis. Runs were blocked before/after rather than randomized, so order and OS cache remain confounders. Seconds below. All 2514 messages, 3125 projected updates and 1219 tool results remain identical.

| Metric | Before mean / median | After mean / median | Mean change |
|---|---:|---:|---:|
| Startup to history entry | 3.803 / 3.800 | 3.850 / 3.829 | +1.2% |
| First open | 3.809 / 3.437 | 3.102 / 3.299 | -18.6% |
| Reopen | 0.707 / 0.735 | 0.578 / 0.574 | -18.2% |
| Full refresh | 3.536 / 3.459 | 2.508 / 2.531 | -29.1% |

| Task | Token before → after | Seconds before → after | Requests before → after |
|---|---:|---:|---:|
| json-summary | 27,542 → 30,007 | 11.200 → 16.791 | 5 → 5 |
| code-repair | 91,696 → 36,059 | 34.087 → 17.349 | 12 → 6 |
| media-receipts | 41,985 → 32,665 | 16.479 → 10.534 | 6 → 5 |

## Experiment and acceptance limits

All six newly authorized ACP tasks passed independent artifact validation, using the original model deepseek-v4.1-flash:1017, max/32000, title budget512. Pair order B/A, A/B, B/A. Aggregate tokens161223→98731 (-38.8%), time61.767→44.674s (-27.7%), requests23→16 (main20→13). Cache tokens are an input subset. Historical600 attempts were untouched.

JSON regressed by9.0% tokens and49.9% time: an additional existence check and longer output despite unchanged request count. Code repair still included an extra proof-byte readback. Three pairs cannot establish universal stability or causal timing guarantees. Startup did not improve and this authorization is exhausted.

UI13 files/279 tests, runtime39 tests and native-release5 tests passed. Initial typecheck failed; corrected typecheck and ESLint exited0. Native large-history release120 cycles: GC heap68.84MB at20 and68.17MB at120, with one intentional control agent. Desktop60 reopens+20 full refreshes:56.99MB at20,59.69MB at80,59.85MB after idle. The2.86MB growth is retained, not described as zero leakage. One document remained and identified IPC channels each had one listener. Missing-workspace/retry, deletion/refresh and nine persisted scenarios passed.

Packaging was interrupted by an execution-environment change, then successfully resumed using README make-only with the same verified stage; exit0. Isolated windows closed; owned PIDs were cleaned when needed, which is not graceful-exit proof. Multi-day use, macOS and real-model long tasks remain untested.

Workspace D:\CodeBuddy-v1, main, revision77db4b63cb9bdef191d3ba9bb60142bf36373adb plus existing dirty work. No commit, push, install or release. The previously installed app does not contain these changes. Evidence: `.local/performance-followup-20261201/`, per-run comparison.json, six tasks under live/, one-shot authorization ledger, final-receipt.json covering27 source files and9 scenarios. Early overlapping diagnostics are excluded from clean-before/after. Offline replay219–408→37–93ms is not total product refresh time.

Source digest: `3c0d9c1c2df6bffd471e6c87643780a1631a18974ed0570617849aaf9d7a6f3a`

App ASAR SHA256: `1b3fd75b851d6b24a0c2a45901318d91043a1fa2cfec12cbde77fc05066078c8`

Installer SHA256: `dce952cfc01acf61e1f58fc7e4fb402b25ef06a95d2035b1721d7ce78f1a7a9d`

[Candidate installer](../ui/desktop/out/make/inno.windows/x64/build-Jc4GLK/CodeBuddy-Setup.exe) · [Evidence](../.local/performance-followup-20261201/comparison.json)

```powershell
# Node 24.20.0; cwd D:\CodeBuddy-v1
node scripts/build-harness-windows.cjs --installer=inno
node scripts/build-harness-windows.cjs target/harness-package-1796107298312/harness-distribution --installer=inno --make-only
node --test runtime/harness/test/driver.test.mjs runtime/harness/test/tool-discovery.test.mjs
node --expose-gc .local/performance-followup-20261201/native-history-soak.mjs
# cwd ui/desktop
node ../node_modules/typescript/bin/tsc --noEmit
node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/acp/adapter src/acp/__tests__/sessionNotificationAdapter.test.ts src/acp/__tests__/chatSessionStore.test.ts src/acp/__tests__/messageUsage.test.ts src/acp/__tests__/gooseSessionNotifications.test.ts src/acp/__tests__/chatNotifications.test.ts src/acp/__tests__/chatSessionController.test.ts src/acp/__tests__/createWebSocketStream.test.ts src/acp/__tests__/sessions.loadConcurrency.test.ts
node ../node_modules/eslint/bin/eslint.js src/acp/adapter/shared.ts src/acp/adapter/shared.test.ts src/acp/adapter/messages.ts src/acp/adapter/tools.ts src/acp/adapter/gooseSessionNotifications.ts --max-warnings 0
```

Local acceptance: `desktop.cjs clean-after-{1,2,3} normal 0 1 none after`; `desktop.cjs soak normal 80 1 heap after keep refresh`; `run-models.ps1` (six one-shot tasks; do not rerun); `summarize.py`; `finalize.mjs`. All completed exit 0.

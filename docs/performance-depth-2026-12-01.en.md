# Performance and long-task stability acceptance

Workspace D:\CodeBuddy-v1, main@77db4b63cb9bdef191d3ba9bb60142bf36373adb plus existing and current uncommitted changes. No new branch, dependency installation, push or existing-installation changes. Evidence: .local/performance-depth-20261201. Earlier packages do not validate this batch.

## Changes

- Actual desktop RPC traces showed repeated config/extensions/add calls. An unchanged extension returned false but still cloned and wrote the entire state. RuntimeSettings now uses existing scoped transactions and skipUnchanged. Chat installation still includes sessions in its atomic transaction; persistence and permission ownership are unchanged.
- Session notifications now capture immutable message versions and materialize the isolated message array only when read. Unread historical receipts no longer allocate unused copies. Delayed snapshots remain isolated from later streaming and deletion.
- The existing renderer Map now evicts least recently used, unobserved idle histories: at most eight older idle entries plus the current writer, with 20000 messages across older idle entries. Running/loading/permission/input/cancellation/reconfirmation states and subscribed sessions stay pinned. Durable history remains intact and reopens through the existing loader.
- Native image analysis loads sharp on first actual inspection instead of at tool registration. Real image validation and processing remain unchanged.
- Long image-context projection uses two counting/projection passes instead of per-image indexes. It preserves the latest eight images and all original text/paths, while shortening repeated omission notices. Notices still explain retained originals, no generation failure, read_image recovery and no regeneration. No canonical history deletion, budget reduction or Harness replacement.

## Offline comparisons

| Check | Before | After |
| --- | ---: | ---: |
| Twelve identical extension reconciliations against the same 19 MB state | 3524.48ms, 12 writes | 5.69ms, zero writes |
| Full 2514-message replay, median of seven rounds | 1283.65ms | 402.51ms |
| Image-tool registration import, median of five new processes | 146.37ms | 17.80ms |
| 120 idle histories, 600 messages each, retained cache | 120 | 9 |
| Added heap after GC in that test process | 75.09 MB | 6.09 MB |
| Old snapshot objects collected | 0/120 | 111/120 |

History content/digests remained equal. Import timing is not full app startup. Twelve further cycles of creating/releasing 2000-message transcripts ended at approximately 118.98–119.04 MB after GC. This finite stress test found no sustained growth for repeated equal workloads; it is not multi-day proof. Active tasks still retain their required history, with no destructive memory truncation.

Baseline code is selected only inside isolated tests, without rewriting or switching the workspace. Final replay comparison uses replay-before-controlled.log, replay-before.json and replay-after.json. An initial local benchmark syntax error was fixed before product/model execution.

## Verification

Existing Node 24.20.0. Exact commands are listed in the Simplified Chinese counterpart. Runtime settings, extension transactions, chat installation, capability import, startup, image context and real image processing: 39/39, exit 0. Frontend adapter/store/controller: 176/176, exit 0. TypeScript initially rejected Array.at in a new test under the current target; replaced with indexing and passed. Targeted ESLint and diff whitespace checks passed. Before/after memory pressure tests each passed, with explicit GC and WeakRef observations; they are not paid-model long-task tests.

## Model and product acceptance

The user separately authorized three pairs on the original benchmark model. Ordinary JSON and code tasks are no-image controls; the long-media case tests generated text receipts only and cannot certify vision capability. Credentials stay in proxy memory. No earlier pair or original 600 attempts is overwritten. Results and final candidate acceptance follow below.

## Additional live-model comparison

All six tasks passed independent output checks. The returned model was deepseek-v4.1-flash:1017, maxTokens=32000 and reasoningEffort=max. Only the image-context projection was switched in memory for the before variant. The two text-only controls do not exercise that change; one pair per task cannot establish statistical causality.

| Task | Total tokens before → after, including cache reads | Seconds before → after | Requests |
| --- | ---: | ---: | ---: |
| JSON summary | 37837 → 38134 | 10.87 → 11.36 | 5 → 5 |
| Code repair | 57031 → 81872 | 14.59 → 20.29 | 7 → 9 |
| Text image receipts | 78273 → 79692 | 15.39 → 18.72 | 6 → 7 |
| Total | 173141 → 199698 (+15.34%) | 40.85 → 50.37 (+23.31%) | 18 → 21 |

Receipt text shrank from 24937 to 14953 bytes (-40.04%); both variants delivered all 64 omission markers to the model. Input plus cache-read tokens on the request immediately after reading receipts fell from 12366 to 10499 (-15.10%). However, the after task read summary.json before creating it and added a round. The code control additionally loaded a verification skill and executed more commands. **This batch does not demonstrate lower total task tokens or duration.** No task-specific control rules, disabled validation, reduced reasoning budget or extra retries were introduced. The six authorized tasks are exhausted. These are new experiments, not original pass@1 scores. Evidence: `.local/performance-depth-20261201/model-summary.json` and `model/`.

## Files and delivery boundaries

Product files: `runtime/settings.mjs`, `runtime/harness/image-context.mjs`, `runtime/harness/skills/media-quality/inspect-image.mjs`, `ui/desktop/src/acp/chatSessionStore.ts`. Regression files: `runtime/tests/extension-sync-latency.test.mjs`, `runtime/tests/image-context.test.mjs`, `ui/desktop/src/acp/__tests__/chatSessionStore.test.ts`. Reports: `docs/performance-depth-2026-12-01.*.md`. Other pre-existing dirty changes were preserved.

Build command: `node scripts/build-harness-windows.cjs --installer=inno`, using existing Node 24. Native distribution acceptance passed session creation, native subprocesses, Office payload, code navigation, built-in MCP discovery/calls, isolated credential protection and compatibility service startup. Its `desktopInputVerified=false` is distinct from actual desktop history acceptance; this is not full computer-control acceptance.

No existing D:\CodeBuddy or C:\Program Files\CodeBuddy installation was replaced; nothing was committed or pushed. Previous cleanup of unused build directories was rejected by automatic approval with `blocked by policy`, without a more specific reason. The refusal was not bypassed; those directories remain. Useful comparison evidence, profiles and build receipts are retained.

## First candidate: actual desktop acceptance (superseded by IPC leak repair)

The full Windows build exited 0 in approximately 15 minutes (runtime staging/checks, Electron compilation/packaging and installer compression; not application startup). Installer: `ui/desktop/out/make/inno.windows/x64/build-HbOY5D/CodeBuddy-Setup.exe`, 305288672 bytes. Runtime sourceDigest: `4cd07d94f8bde546d5a3cc1ce2bc98bed8021b95a67a3304491844f1c3a9f041`; app.asar SHA256: `5d853b0c0e4d526e386da2d85b9444df4c0ad67db8e46ab4819a26c8a5be646d`; installer SHA256: `c5dde9cdf73d56b9da3a918e706aead77beb5ce43d4374b1cff762b96ed08566`.

Actual packaged Electron windows were operated through Playwright/CDP, without DOM substitution. Packaged runtime sources matched current source. Two normal-history rounds and one missing-workspace round passed with zero page errors, closed processes and no model calls. Screenshots were inspected: history and composer were visible; missing-workspace retry retained the proper error instead of hanging or executing history.

| Desktop metric, mean of two launches | Before ms | After ms | Change |
| --- | ---: | ---: | ---: |
| Process start to visible History entry | 4446.82 | 4418.80 | -0.63%; no material gain demonstrated |
| Open long history to content and composer | 3945.68 | 3075.10 | -22.06% |
| Reopen same chat | 771.21 | 675.25 | -12.44% |
| Refresh and restore | 3943.79 | 3406.40 | -13.63% |

Each round restored 2514 messages; 16 virtualized turns were visible, which is not the full-history count. Eight additional reopen cycles per round increased post-GC heap by 1.04 MB and 0.92 MB; that is insufficient to rule out leakage, so an 80-cycle check was added. Two launches per version are exploratory local evidence, not statistical significance or a cold-boot guarantee. Overall startup and total task token/duration goals remain unproven; this is not an all-goals-complete claim.

Commands `node .local/performance-depth-20261201/packaged-acceptance.cjs packaged-final` and `node .local/performance-depth-20261201/packaged-acceptance.cjs packaged-missing missing` both exited 0. See `desktop-comparison.json`. Fresh installation/upgrade, multi-day model tasks and other platforms were not accepted in this batch.

## IPC subscription leak found by the 80-cycle check

The first candidate grew from 57050652 to 60460272 post-GC bytes over 80 reopens. Snapshots at cycles 20 and 80, plus 15 seconds idle, identified retained IpcRenderer._events callbacks. Six navigation/pet/initial-message events grew from 41 to 161 listeners each; four search events grew from 21 to 81. Consumers called off(channel, originalCallback) across contextBridge, losing reliable identity with the registered proxy. The existing preload API already returned a disposer closing over that proxy. Duplicate callbacks also risk repeated actions.

Twenty-two subscription pairs in ten existing components now use that disposer. No public API, payload, permission or ownership changed. Files under ui/desktop/src: App.tsx, contexts/ThemeContext.tsx, pets/{DesktopPet,PetSettings}.tsx, components/conversation/SearchView.tsx, components/ExtensionInstallModal.tsx, components/Layout/{AppLayout,NavigationContext,NavigationPanel}.tsx and components/ui/BackButton.tsx.

App and SearchView regressions cover repeated navigation/active-chat changes and unmounting with proxy identity and the existing disposer contract. Initial fixture/count assumptions and the new test's TypeScript generic error were corrected. An obsolete AppLayout.panels “Collapse navigation” assertion also failed with this batch's change precisely reverted; its test now checks the existing Search conversations action, its location/uniqueness and opening the dialog (2/2), without changing product design. The final ten-file run passed 103/104; one startup test missed reactReady while rebuilding. After packaging, that unchanged case passed alone (1/1, exit 0; the other 32 App cases had already passed). All 104 affected component cases have successful final receipts, not a single 104/104 run or an all-repository pass. Final typecheck and targeted ESLint exited 0.

Evidence: packaged-soak, packaged-heap, heap-comparison.json, heap-retainers.json, ipc-before.log, ipc-after.log, ipc-corrected.log, layout-baseline.log, types-ipc-final.log and lint-ipc.log. A new full build/stage is required by README after source changes; the first installer does not validate this repair.

Final gate receipts: ipc-final.log (103/104, exit 1), startup-retest.log (the failed case, 1/1, exit 0), search-final.log (4/4), layout-final.log (2/2), types-delivery.log and lint-delivery.log. The one-off startup-test failure remains recorded as a stability observation; a product regression was not established.

## Final candidate and desktop results

Installer: `ui/desktop/out/make/inno.windows/x64/build-JJvcTY/CodeBuddy-Setup.exe`, 305380771 bytes; build exit 0. Source remains main@77db4b63cb9bdef191d3ba9bb60142bf36373adb plus dirty changes, with no commit, push or installation. Runtime sourceDigest remains `4cd07d94f8bde546d5a3cc1ce2bc98bed8021b95a67a3304491844f1c3a9f041`. Final app.asar SHA256: `01c5d530278ed02b156b1c5463268329f5381925aac67b936191d1225cf77aa0`; installer SHA256: `ad7d36f6a83853f87461dd92b19dd2975fa6976d744709198cd417c2a5b5ff2d`. Both hashes were recomputed successfully.

Final timings use `packaged-delivery`, with hashing after window closure to avoid prewarming app.asar. The earlier `packaged-fixed` functional run passed but its preflight hashing makes its timings unsuitable for the final comparison; evidence is preserved. That process closed at 03:51:22 UTC, before the final timing run began at 03:51:27 UTC.

| Final desktop metric, two-run mean | Before ms | Final ms | Change |
| --- | ---: | ---: | ---: |
| Startup to History entry | 4446.82 | 4489.60 | +0.96%; no improvement |
| Open long history | 3945.68 | 3711.87 | -5.93% |
| Reopen | 771.21 | 738.32 | -4.26% |
| Refresh/restore | 3943.79 | 3539.98 | -10.24% |

These are small local samples, not universal performance guarantees. Earlier favorable numbers do not replace final measurements; a 69% local replay improvement is not a 69% UI improvement.

In the final 80-reopen Electron run plus 15 seconds idle, all six identified navigation/message channels and four search channels had exactly **one listener** at cycle 20 and at the final snapshot, versus 41→161 and 21→81 before. No MaxListenersExceededWarning or page error occurred. Heap bytes: first 56935320, cycle 20 58094876, cycle 80 59301760, after idle 59302196. Remaining growth is mainly code/compiled-byte-array snapshot categories; this does not establish constant process memory or multi-day leak freedom. The identified IPC retention chain and separate 120-session cache-reclamation boundary are verified.

Normal history, missing workspace and 80-reopen scenarios all exited 0; screenshots were inspected, windows closed and no models invoked. All 3125 persisted updates for 2514 messages exactly match the original export projection. The fixture has fresh owner-created permission records; the customer's native execution journal was not exported, so historical checkpoint resumption is not claimed.

Final evidence: `final-receipt.json` (37 source hashes and persisted comparisons), `native-distribution-receipt.json`, `desktop-comparison-final.json`, `heap-final-receipt.json`, `packaged-fixed-heap/heap-comparison.json`. All six live-model tasks passed, but aggregate tokens rose 15.34% and duration 23.31%. **Overall startup and task-token/duration targets remain unproven, so not all performance goals are complete.** Multi-day tasks, other platforms and installation upgrades were not tested.

Final component commands (ui/desktop):
```text
node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/App.test.tsx src/components/conversation/SearchView.test.tsx src/components/ExtensionInstallModal.test.tsx src/components/Layout/AppLayout.test.ts src/components/Layout/AppLayout.panels.test.tsx src/components/Layout/NavigationPanel.test.tsx src/components/Layout/NavigationPanel.startup.test.tsx src/pets/DesktopPet.test.tsx src/pets/DesktopPet.composer.test.tsx src/pets/PetSettings.test.tsx
node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/App.test.tsx -t "mounts the window before model readiness"
```
From repository root: `node .local/performance-depth-20261201/packaged-acceptance.cjs packaged-delivery`, `... packaged-fixed-missing missing`, `... packaged-fixed-heap normal 80 1 heap`, and `node .local/performance-depth-20261201/assert-final-heaps.mjs`, all exit 0. The 104 component cases have successful final receipts including the isolated retry, separately from 39 backend and 176 session tests.

# History loading optimization and acceptance — 2026-12-01

The current worktree reduces median refresh/reopen times in the real development desktop. **Startup, model task latency and Token goals are not all met. The installed app has not been updated.**

## Source and changes

Workspace `D:\CodeBuddy-v1`, branch `main`, revision `77db4b63cb9bdef191d3ba9bb60142bf36373adb`, with substantial pre-existing dirty work preserved. No branch, commit, push, dependency installation or installed-app replacement.

- `ui/desktop/src/components/ElicitationDock.tsx`: reuse the immutable transcript array when there are no pending questions. Previously an unchanged history received a new array on unrelated updates, invalidating downstream calculations and rendering.
- `ui/desktop/src/components/ProgressiveMessageList.tsx`: memoize rendering; changed messages, sessions, permissions, streaming state and consumed contexts still update.
- `ui/desktop/src/components/BaseChat.tsx`: stabilize the session object, user-message predicate, append callback and history-commit callback. Keep active-session, loading and session-identity checks.

No history truncation, new global transcript cache, model prompt edit, official Harness change, ownership transfer or persistence change.

## Real desktop comparison

Started the README development entry `scripts/start-harness-preview.cjs` in the current worktree with an isolated profile. Fixture: 2514 messages, 3125 original updates, approximately 19 MB. No model task was submitted; model endpoint is an unavailable loopback address. Development timings cannot be compared directly with the previous packaged release.

One desktop process, alternating before / after / after / before / before / after. Only the three current changes were switched; candidate bytes were restored and verified. No DevTools Network event collection. Other project activity was present; three samples per variant do not establish statistical significance.

| Metric | Before rounds (ms) | After rounds (ms) | Median |
| --- | --- | --- | --- |
| Refresh to visible history and composer | 5005 / 5078 / 4388 | 4170 / 4903 / 3947 | 5005 → 4170, −16.7% |
| Reopen cached conversation | 2179 / 1304 / 1875 | 1135 / 2788 / 1123 | 1875 → 1135, −39.5% |

Worst candidate reopen was 2788 ms, worse than every baseline sample: variability remains. All six tail distances were zero. Actual desktop open/reopen/refresh, navigation to an early turn, and opening/closing search passed without page errors. Evidence: `.local/performance-replay-20261201/preview-comparison-final.json` and `preview-acceptance.png`.

## Rejected experiments

WebSocket compression in a controlled runtime overlay of the existing package yielded refresh times 2325 / 2437 ms versus uncompressed 2255 / 2231 ms. It was not adopted; packaged `runtime/server.mjs` was restored and matches the workspace SHA256. Memoization alone did not show dependable gains before fixing transcript identity. The first navigation script used an incorrect translated label and timed out; the corrected test passed. This was not classified as a product defect.

A CPU sample attributed approximately 620 ms inclusive time to React paths; this does not establish the entire loading bottleneck. About 11.9 MB of the 19 MB fixture is rawOutput; complete receipts were retained rather than dropping fields.

## Validation

Existing Node 24.20.0, desktop checks from `ui/desktop`, local acceptance scripts from the repository root:

- `node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/components/BaseChat.readonly.test.tsx src/components/ProgressiveMessageList.test.tsx src/components/ProgressiveMessageList.process.test.tsx src/components/ProgressiveMessageList.files.test.tsx src/components/useOrderedToolPresentation.test.tsx`: exit 1, 144 passed, one hundred-card test exceeded its original 15-second timeout.
- Same test entry, `src/components/ProgressiveMessageList.test.tsx -t 'shows a hundred action labels'`: exit 0, one passed in approximately 13.92 seconds, no timeout increase.
- Same test entry, `src/components/BaseChat.readonly.test.tsx src/components/ElicitationDock.test.tsx`: exit 0, 28 passed on the final array-reuse implementation.
- `node ../node_modules/typescript/bin/tsc --noEmit`: exit 0.
- `node ../node_modules/eslint/bin/eslint.js src/components/BaseChat.tsx src/components/ProgressiveMessageList.tsx src/components/ElicitationDock.tsx --max-warnings 0`: exit 0.
- `node .local/performance-replay-20261201/preview-accept-final.cjs`: exit 0, six real desktop measurements plus navigation/search.

The original timeout remains recorded; its successful retry alone does not prove an exclusively environmental cause. Existing relevant regressions were reused. Final cycle results follow below.

## Limits and delivery

No new startup or paid-model comparison was run. Previous model authorization is exhausted; no old benchmark attempts were repeated. Token use, repeated model verification, task latency and cold startup remain unresolved overall. PowerShell performs an encoding/version preparation probe before execution; its sandbox/encoding contract was not bypassed with an unreliable cache.

Delivery is current-worktree source validated through the development entry. No new installer or installed-app replacement. Short cycle tests cannot establish leak-free multi-day operation; prior-version stability results are not presented as fresh results. Acceptance processes close normally; local evidence is retained outside commits.

## Candidate SHA256

- `BaseChat.tsx`: `819626efd2468b44661cbdec1bf352b4f8f109027173b6cc56a6deeb07db47e6`
- `ProgressiveMessageList.tsx`: `7752ace92f1a1d2c43008b8ed4395cda57a7a281bcfa13d0ce09e8def797b33d`
- `ElicitationDock.tsx`: `7cc9a5017638ec623842675b98deb7b63b6241f637655d2799598f7775381f64`

## Final cycle acceptance

`node .local/performance-replay-20261201/preview-stability-accept.cjs` exited 0. All 30 reopens and 10 refreshes passed; tail distances and page errors were zero. After GC at refresh cycles 20/40, JS heap was 91.31/92.12 MB, DOM nodes 1481/1481 and listeners 625/625. At reopen cycles 10/30, heap was 90.09/90.26 MB and listeners 636/640. These samples do not prove absence of leaks; cycles containing reloads do not replace uninterrupted multi-day or long-task validation.

The slowest stress refresh was **10350 ms**: long-tail stalls remain. This development stress measurement is not packaged cold startup. Raw evidence: `.local/performance-replay-20261201/preview-stability-results.json`. Both development launch receipts report `stopped`, desktop exit code 0; all three candidate source SHA256 values match the comparison receipts.

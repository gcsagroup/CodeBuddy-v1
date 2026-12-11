# Continued refresh-path optimization and acceptance (2026-12-01)

The baseline is the workspace at this iteration's entry, already containing earlier optimizations, not the original unoptimized version. Workspace `D:\CodeBuddy-v1`, branch `main`, revision `77db4b63cb9bdef191d3ba9bb60142bf36373adb`; 171 dirty status entries initially, unrelated changes preserved. No new branch, commit, push, dependency installation or installed-app replacement.

## Changes

`runtime/compat.mjs` rereads transcript updates only when a native interruption actually requires reconciliation with the latest request. Normal history no longer takes that extra full copy. A new request arriving during asynchronous inspection remains protected. `ConversationTimeline.tsx` memoizes the timeline and individual preview ticks, updating changed visibility/text without rebuilding every tooltip subtree. Harness, permissions, persistence, ACP and ownership are unchanged.

Regressions in `runtime/tests/main-conversation.test.mjs` and `ui/desktop/src/components/ConversationTimeline.test.tsx` reproduced the extra read and eight tooltip renders instead of the four affected ticks before the fixes. They now pass, including preview updates and stable-ID navigation.

## Actual desktop measurements

Official `scripts/start-harness-preview.cjs` development entry, same isolated profile, 2,514 messages/3,125 updates. Each round exits normally and restarts, alternating before/after/after/before/before/after. Initial opening warms history before refresh/reopen measurement. No concurrent build checks. This is not cold-start testing; other projects and only three samples per variant limit generalization.

| Metric | Before ms | After ms | Median |
| --- | --- | --- | --- |
| Refresh to visible history/input | 4227 / 3270 / 3782 | 3250 / 4027 / 3349 | 3782 → 3349, 11.4% lower |
| Cached reopening through History | 1006 / 922 / 1058 | 948 / 1046 / 895 | 1006 → 948, 5.8% lower |
| Corresponding backend load | 254 / 333 / 337 | 226 / 266 / 236 | 333 → 236 |
| recoveryAndRun phase | 58 / 79 / 75 | 0 / 0 / 0 | Rounded milliseconds |

The second pair was slower after modification. These results do not establish universally stable acceleration. Tail offsets stayed below 4 px. After 20 reopens without refresh and with GC: JS heap 86.84 → 88.47 MB, native heap 7.28 → 7.36 MB, DOM nodes 853 → 852, listeners 601 → 593. This does not prove zero multi-day leaks.

## Checks and limits

Existing Node 24.20.0:

- `node --test runtime/tests/main-conversation.test.mjs runtime/tests/ordinary-chat-failure-replay.test.mjs runtime/tests/history-replay-compaction.test.mjs runtime/tests/history-image-loading.test.mjs runtime/tests/harness-authority-acp.test.mjs`: exit 1, 52/53 passed.
- From ui/desktop: `node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/components/ConversationTimeline.test.tsx src/components/BaseChat.readonly.test.tsx`: exit 0, 29/29. After adding the preview-update assertion, the two Timeline tests passed again.
- `node ../node_modules/typescript/bin/tsc --noEmit`: exit 0.
- `node ../node_modules/eslint/bin/eslint.js src/components/ConversationTimeline.tsx src/components/ConversationTimeline.test.tsx --max-warnings 0`: exit 0.

The existing main-conversation workspace-memory test supplies an ordinary session absent from Store; existing permission validation rejects it with workspace_identity_unavailable. Restoring pre-iteration compat reproduced the same failure. That old test and the permission boundary were not weakened; the full backend gate is not claimed green. Temporary component instrumentation had a CRLF matching error, was restored/corrected, and was removed from product source.

Startup, Token consumption and complete model tasks were not remeasured. No paid model calls or old benchmark reruns. Evidence remains under `.local/performance-load-20261201/`, not committed. Delivery is workspace source and development-entry acceptance, not an installer.

## Final desktop acceptance and evidence limits

The six-round `compare.cjs` command exited 1: timing and interaction assertions completed, but Playwright subsequently timed out waiting for fonts during screenshot capture. The failure remains in `failure.json`; the overall command did not pass. A targeted interaction follow-up, `accept-interactions.cjs`, exited 0: history switching, timeline previews and navigation, upward history loading, and conversation search passed in the real desktop, with no page errors or model calls. A native CDP screenshot, `acceptance.png`, was visually checked; font status was loaded. The six timing rounds were not repeated.

The final preview came from the current workspace and closed normally: stopped, desktopExitCode 0. SHA256 values for all four changed files match `source-identity.json`; the temporary BaseChat probe was restored byte-for-byte. Source identity: `77db4b63cb9bdef191d3ba9bb60142bf36373adb` plus local uncommitted changes. Nothing was committed, pushed, or installed over the installed application.

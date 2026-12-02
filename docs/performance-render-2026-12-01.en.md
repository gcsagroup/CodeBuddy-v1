# History rendering and development-memory acceptance (2026-12-01)

Implemented history rendering, cached reopening and development performance-entry retention fixes. Startup, real model latency and Token usage were not remeasured; this is not an all-targets-complete claim. The installed application was not replaced.

## Source and changes

Workspace `D:\CodeBuddy-v1`, branch `main`, revision `77db4b63cb9bdef191d3ba9bb60142bf36373adb`; 167 dirty status entries at entry, unrelated changes preserved. No branch creation, commit, push, dependency installation or installed-app replacement.

- `BaseChat.tsx`: existing initial history window target changes from 40 to 12 records, extending to a whole turn and retaining older-history access. Keeps positioning under the loading cover and removes the duplicate scroll after reveal.
- `ProgressiveMessageList.tsx`: the outer list consumes completion/navigation callbacks; the body is memoized without suppressing real content/context updates. Old DEV cleanup only ran when message length changed to a multiple of 20, missing repeated activation of unchanged history. The list now checks a 10,000-measure buffer threshold on commits; entries can temporarily exceed it before the next commit. No transcript, receipt or model context is discarded. Harness, permissions, persistence and ownership remain unchanged.
- `ProgressiveMessageList.test.tsx`: callback reactivation, actual message updates, older-history loading with 12/40-record windows, DEV cleanup and non-DEV retention coverage.

## Actual desktop results

Official `scripts/start-harness-preview.cjs` development entry, current worktree, isolated profile: 2,514 messages, 3,125 updates, approximately 19 MB. Additional short fixture: 60 messages. No model calls; not packaged cold-start acceptance.

Alternating before/after/after/before/before/after, three samples each, retaining the previous iteration in the baseline. This UI comparison preceded the DEV buffer fix:

| Metric | Before ms | UI candidate ms | Median |
| --- | --- | --- | --- |
| Refresh to visible history and input | 9151 / 6178 / 5266 | 4099 / 4047 / 6295 | 6178 → 4099, 33.6% lower |
| Reopen cached chat through History | 2098 / 2258 / 2254 | 787 / 1108 / 1846 | 2254 → 1108, 50.8% lower |

Final-source checks after the DEV fix (refresh/reopen ms): **5570/1459, 5324/1336, 5143/1414**. These are separate, non-alternating checks, not pooled with old samples to claim a final percentage. Multi-second delays and variance remain. Other projects were active and three samples do not establish statistical significance. Initial turn anchors decreased from 16 to 12; older history remains accessible. Tail offsets were below 4 px.

Alternating data is preserved in `controlled-failure.json`: six timed rounds completed, but the subsequent short-history five-second wait timed out before content appeared. That entire run is not E2E PASS. Earlier script errors used a nonexistent attribute and counted hidden cached loading elements; both were corrected. A timing run overlapping typechecking was excluded. An intermediate memo/scroll-only candidate worsened median refresh from 4716 to 5138 ms and was not reported as a gain.

## Retention

Before the DEV fix, 60 consecutive reopens without refresh and with GC grew native heap from 7.68 to 45.80 MB; 15-second idle GC left 45.49 MB. JS heap was about 92–94 MB; listeners increased from 601 to 732. Subsequent navigation/search accumulated approximately 318,000 measures.

| After-fix reopens | JS heap MB | Native heap MB | DOM nodes | Listeners | Measures |
| --- | --- | --- | --- | --- | --- |
| 0 | 92.95 | 8.88 | 855 | 597 | 10357 |
| 20 | 94.35 | 9.35 | 855 | 597 | 11238 |
| 40 | 93.45 | 8.43 | 852 | 593 | 10436 |
| 60 | 95.29 | 9.19 | 852 | 599 | 10858 |
| 15-second idle | 95.55 | 8.34 | 853 | 597 | Not sampled separately |

Native heap means Chromium embedderHeapUsedSize, not process RSS. This bounded test does not prove zero multi-day or long-task leaks. Full-history search still mounts additional content.

## Checks and delivery

Existing Node 24.20.0; cwd `ui/desktop`:

- `node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/components/ProgressiveMessageList.test.tsx src/components/BaseChat.readonly.test.tsx src/components/ProgressiveMessageList.process.test.tsx src/components/ProgressiveMessageList.files.test.tsx`: exit 0, 134 passed.
- `node ../node_modules/typescript/bin/tsc --noEmit`: exit 0.
- `node ../node_modules/eslint/bin/eslint.js src/components/BaseChat.tsx src/components/ProgressiveMessageList.tsx src/components/ProgressiveMessageList.test.tsx --max-warnings 0`: exit 0.

Two initial regression failures were corrected by retaining the covered initial scroll and testing state changes under a stable Intl provider; the scroll assertion was not weakened. No Rust changes, model spending or reruns of the original benchmark. Evidence retained under `.local/performance-render-20261201/`, not committed. Delivered workspace source and development-entry acceptance, not an installer.

Final repository-cwd command `node .local/performance-render-20261201/accept-delivery.cjs`: exit **0**. Real Electron acceptance passed three refresh/reopen checks, 60 consecutive reopens, older-history navigation and opening/closing search. Short history started with six turns and expanded to 30 through scrolling; the first question was visible and searching the first answer produced matches. Zero page errors, no model calls. Evidence: `delivery-results.json`, `delivery-retention.json`, `short-acceptance.json`; product-source hashes match the acceptance record.

Scoped `git diff --check` exited 0. Both preview receipts report stopped and desktop exit 0; windows and backends closed normally. Receipt repoRoot identifies this workspace; unchanged runtime source hash: `c21868b4b308a7dbcda24d5215ed64b7222b7d3975a4e1ba1d4f043e532b46a1`.

## Final SHA256

- `BaseChat.tsx`: `d797d3211c8318258feaeb6ecb463ed04319aca04a170b5fa6958022b3f7eb27`
- `ProgressiveMessageList.tsx`: `893f2a3a77c4ae71644f6fca87607c0e25df05202a1d5c99b10bddbc1864a259`
- `ProgressiveMessageList.test.tsx`: `46558acde7ccc3a85c874114d7447b364df2e224672c5a4998ec454a3e8041a2`

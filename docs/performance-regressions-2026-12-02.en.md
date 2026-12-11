# CodeBuddy performance regression follow-up

## Startup

Startup recovery previously rewrote the full history store once per conversation with a saved input queue. Recovery now commits all queue updates in a single atomic replacement and drafts only the queue field. Existing pause, revision, and uncertain-input rules still apply. The regression test covers a failed write, an independent reopen, and a retry.

For 32 saved queues and a 16,274,615-byte history store, code import through local status readiness took **5.76→2.25, 4.31→2.32, and 3.79→2.08 seconds**. The median was **4.31→2.25 seconds**, with **32→1** recovery commits in each pair. Queue fields and history matched.

Empty profiles made no queue commits on either side. Their six startup comparisons were **1.90→2.43, 1.80→1.78, 1.62→2.13, 1.58→1.49, 1.60→1.82, and 1.64→1.59 seconds**. The median was **1.63→1.80 seconds**. Most of the difference fell within code imports and native startup. Empty profiles failed the non-regression check. Installed startup still needs a comparison using builds from the measured sources.

## Conversation loading

The timeline prepares the question and last displayed reply for each turn. Its isolated median was **73.61→0.87 ms** for 2,514 messages and **609.76→7.24 ms** for 20,000 messages. Complete preview output matched across 40 interleaved pairs. [Preview comparison](D:/CodeBuddy-v1/.local/performance-balanced-20261202/timeline-compare.json)

The Windows Electron comparison held the backend, 2,514-message fixture, and launch options fixed. Only the timeline source changed. R1 yielded one complete pair. R2 yielded two pairs with alternating order. Each cell shows before→after.

| Metric, seconds | R1 complete pair | R2 pair 1 | R2 pair 2 |
| --- | ---: | ---: | ---: |
| Home renderer to input ready | 1.68→1.89 | 2.26→2.23 | 2.13→2.36 |
| Open from history | 2.91→1.50 | 2.60→2.15 | 2.05→2.11 |
| Refresh to input ready | 3.39→3.07 | 3.54→3.56 | 3.84→3.39 |
| Reopen to input ready | 1.18→1.06 | 2.01→1.75 | 1.24→1.71 |

R2 midpoints were **2.19→2.30 s** for home, **2.33→2.13 s** for opening, **3.69→3.48 s** for refresh, and **1.62→1.73 s** for reopening. The real window passed opening, refreshing, reopening, anchoring at the latest message, first-turn preview content, and keyboard navigation to turn 125. A separate attempt to navigate to the first turn timed out after 40 seconds. That code path mounts every turn from the destination to the tail and still needs work. [R2 desktop receipt](D:/CodeBuddy-v1/.local/performance-balanced-20261202/desktop-e2e-final.json)

## Task latency

The catalog still checks current policy, file changes, and canonical paths before use. Reads reuse directory-entry types and run in batches of up to eight with stable output order. For 144 skills, the isolated scan median was **47.58→14.24 ms** and P95 was **63.09→17.77 ms**. The complete catalog output hashes matched.

The native Harness ran against a controlled local endpoint with 21 primary requests and 160 successful reads. The 144-skill catalog's cumulative scan median was **2.26→0.82 seconds**. Whole-task comparisons were **9.15→8.65, 7.15→8.96, 7.19→6.64, and 5.39→5.57 seconds**, with a median of **7.17→7.64 seconds**. With zero skills, they were **6.63→6.09, 4.44→4.63, and 4.18→4.24 seconds**, with a median of **4.44→4.63 seconds**. Most of the increase in the slower samples fell between requests. That interval includes native tool execution, persistence, and request preparation.

## Long-running stability

Streamed presentation now retains urgent notice IDs for the current turn. A regression test exercises repeated IDs across turns and confirms animation timers are cleared on unmount. The input queue releases its serial operation reference after the last pending operation settles. A regression test covers rejection, concurrent ordering, and 128 idle sessions with no retained queue snapshots. The isolated native run completed **512 turns, 480 tool calls, and 573 local model requests**. Reopening restored **5,129 native events**. Pending runs, approvals, tool receipts, and child owners returned to zero, and the last callback was collected. Post-GC heap rose from **47.13 MiB** to **68.62 MiB**, then measured **68.60 MiB** at idle with history still resident. Multi-day and multi-window behavior needs separate measurements. [Native soak receipt](D:/CodeBuddy-v1/.local/performance-balanced-20261202/extended-after.json)

## Live model consumption

Two earlier high-consumption JSON tasks increased primary model requests from **4→8** and **4→7**. Total tokens were **27,359→60,025** and **27,639→52,706**. One initial system prompt fell from 4,172 to 3,677 characters. Its trace still included extra preliminary checks, a contradictory initial validation, a follow-up check, and readback. Each additional request carries earlier conversation and tool results, offsetting the shorter prompt.

One earlier code-repair pair kept seven primary requests and reduced total tokens from **56,309 to 51,691**. Cache-hit input fell from **43,008 to 32,512**, and cache-miss input rose from **11,421 to 17,294**. Invoice data for the gateway was unavailable. There were zero paid requests in this round. The local 160-tool request sizes matched. Live token reduction and fewer extra steps remain unverified for the current version. [High-consumption comparison](D:/CodeBuddy-v1/docs/performance-rounds-2026-12-01.en.md) · [Usage audit](D:/CodeBuddy-v1/.local/performance-balanced-20261202/model-audit.json) · [DeepSeek context caching](https://api-docs.deepseek.com/guides/kv_cache/)

## Build and verification

`D:\CodeBuddy-v1`, branch `main`, HEAD `77db4b63cb9bdef191d3ba9bb60142bf36373adb`, with pre-existing local edits. Node 24.20.0 and the official desktop preview launcher. The changes are local and uncommitted.

Backend regressions passed **69/69** and desktop component tests passed **118/118**. The two affected UI targets passed **18/18** after a lint-driven change to notice-set initialization. The final TypeScript check, ESLint, native soak, and real desktop workflow exited 0. After concurrent operations and 128 additional session polls, the old queue held **129** settled references and the current queue held **0**. The runtime identity for final desktop verification was `83fcf830e7f03330cdd303bb3cd7bd6efdc44724fb9da6c043c4d74848b9faa0`, matching current source. [Final desktop receipt](D:/CodeBuddy-v1/.local/performance-balanced-20261202/desktop-e2e-accepted.json) · [Backend tests](D:/CodeBuddy-v1/.local/performance-balanced-20261202/runtime-tests-checked.log)

[Full commands and evidence](D:/CodeBuddy-v1/docs/performance-regressions-2026-12-02.zh-CN.md)

## Long conversations and native tool results

The local main working tree was based on 77db4b63cb9bdef191d3ba9bb60142bf36373adb and included existing uncommitted changes. Two changes were retained. The timeline keeps turn anchors and mounts bodies for the destination, tail and turns entering the viewport. Search temporarily reveals bodies and releases those mounted exclusively for search. The tool result handler reads names from the native role-scoped registry view. Schema publication still uses the native schema API. Visibility is looked up afresh for each event.

The earlier desktop run timed out at 40 seconds jumping to the first turn. Three Windows Electron windows used the same 2,514 messages across 126 turns. First-turn jumps took 1.04, 0.88 and 0.98 seconds. The first window visited a recent turn before the jump. The other two jumped directly. The final window made ten jumps between the first, middle and last turns and checked the destination text and visible anchor each time. Mounted message nodes rose from 34 to 74 to 94 and then stayed at 94 for seven more jumps. The tail was within one pixel after opening, refreshing and reopening. The final development preview started in 32.79 seconds and opened, refreshed and reopened in 2.87, 3.26 and 1.63 seconds. The first automation attempt stopped at a misencoded Chinese menu selector. Its failure receipt was retained. [Electron](D:/CodeBuddy-v1/.local/performance-balanced-20261202/desktop-e2e-navigation-final.json) · [40 s](D:/CodeBuddy-v1/.local/performance-balanced-20261202/desktop-e2e-confirm.json)

Each paired local run read 160 different files with native tools using 21 controlled main requests. With an empty skill directory, wall time was 4.19→3.87 and 3.95→3.67 seconds. With 144 entries, it was 4.36→4.26 and 4.10→3.74 seconds. Full-registry schema snapshot calls dropped from 564 to 63 in every pair. Individual request lengths and independent tool receipt counts matched. This benchmark used local inference fixtures. [AB/BA](D:/CodeBuddy-v1/.local/performance-balanced-20261202/registry-task.mjs)

### Experiments excluded from the product

A fresh-profile candidate avoided reading a 5,457,408-byte executable. The four service-ready pairs took 1.51→1.64, 1.56→1.49, 1.63→1.74 and 1.59→1.54 seconds. A separate candidate fetched translations and the main app chunk concurrently. Home input readiness took 1.65→1.87, 1.73→1.58 and 1.61→1.58 seconds. Reload took 3.16→2.65, 2.78→2.52 and 2.54→2.68 seconds. Both source changes were reverted. [Electron AB/BA](D:/CodeBuddy-v1/.local/performance-balanced-20261202/desktop-e2e-renderer-start.json)

Two paid JSON pairs used the original model at max effort with a 32,000-token output cap, in AB and BA order. Only the scope of inspection in the built-in default prompt changed. All four isolated artifacts passed exact key/value checks. Both candidate runs reread summary.json. In pair 2, cumulative main HTTP time rose from 7.42 to 9.75 seconds and uncached input from 1,678 to 8,137 tokens. Billing data was unavailable. The candidate remains experimental. The December 1 earlier baseline of 27,359 and 27,639 tokens was measured on a different date and source snapshot. [ACP](D:/CodeBuddy-v1/.local/performance-json-navigation-20261202/comparison.json)

| Pair | Main requests | Total tokens | Seconds |
| --- | --- | --- | --- |
| 1 | 7→4 | 50,826→27,965 | 17.47→12.15 |
| 2 | 4→4 | 27,152→27,304 | 11.37→13.62 |

The native soak ran 512 turns, 480 tools and 573 local requests. Reopening restored all 5,129 events. Active run, approval, receipt and child-owner counts ended at zero, and the last callback was collected. With history retained, the JS heap after forced GC grew from 47.13 to 68.64 MiB and measured 68.61 MiB at idle. Multi-day memory bounds, multiple windows and continued visits to new history turns remain unverified. [512](D:/CodeBuddy-v1/.local/performance-balanced-20261202/navigation-registry-soak-after.json)

### Commands and delivery

The runs used the existing Node 24.20.0. The final Windows Electron preview closed normally with no page errors. Changes are local and uncommitted. No push, release or original benchmark rerun took place.

- `node --test --test-concurrency=1 runtime/harness/test/tool-discovery.test.mjs runtime/tests/comfyui-skill.test.mjs runtime/harness/test/skill-discovery.test.mjs` — 37/37. [Log](D:/CodeBuddy-v1/.local/performance-balanced-20261202/registry-tests-final.log)
- `node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/components/ProgressiveMessageList.test.tsx src/components/ConversationTimeline.test.tsx` — 74/74. [Log](D:/CodeBuddy-v1/.local/performance-balanced-20261202/navigation-ui-final.log)
- `node ../node_modules/typescript/bin/tsc --noEmit`, ESLint `--max-warnings 0` — 0.
- `node --expose-gc .local/performance-balanced-20261202/registry-soak.mjs after --soak` — 0.
- `node .local/performance-balanced-20261202/navigation-e2e-final.cjs navigation-final` — 0.
- `node .local/performance-json-navigation-20261202/run.cjs` — 4/4. [Exit codes](D:/CodeBuddy-v1/.local/performance-json-navigation-20261202/run-exits.json)

SHA-256 · ProgressiveMessageList `60bf919f5d0d1eb1f0ade687a8b64c73074a2caf8bf2a8a95caea2cc5c861c91` · tool-discovery `2c4426d82eb4b65a25d2f5ef3b1c1d4d720f73edbdbfe03352ff02769ba2698e` · Electron runtime `4519670946d4aef0926f9cf4ddac7ba181e82177aee86002aaab8c29e4ef3f59`.

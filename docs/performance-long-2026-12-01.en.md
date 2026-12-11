# CodeBuddy long-task stability and performance acceptance

This round fixes retention of request bodies, run callbacks, and closed drafts. It also eliminates whole-history copies at journal admission. Long tool-task latency, full startup time, and live model token consumption remain open.

## Implementation

- The transport observer detaches the callback that references a request body when its stream completes, fails, or is cancelled. The Harness adapter releases per-turn script lookup state and skips scanning the tool log when there are no question records.
- Journal admission reads the transcript watermark. The end-of-turn update reads the title and modification time. The existing history and recovery contracts still apply.
- The renderer keeps at most eight detached, saved drafts and accounts for up to 4 Mi text and attachment characters. Mounted drafts and pending submissions or writes stay resident. Edits with save errors remain available. Reopening hydrates evicted drafts from disk. Draft field reads run in parallel, and the main-process queue waits for all readers before starting a later write.

The implementation is in `D:\CodeBuddy-v1\runtime\harness\{transport-observation,driver}.mjs`, `D:\CodeBuddy-v1\runtime\{transcripts,compat}.mjs`, and `D:\CodeBuddy-v1\ui\desktop\src\{utils\newTaskDraft.ts,drafts\draftStore.ts,components\SessionDraftBoundary.tsx,components\ChatInput.tsx}`.

## Stability and task latency

| Check | Before | After |
| --- | ---: | ---: |
| Request bodies still reachable after GC, 300 streams | 300 | 0 |
| Heap growth after GC in the same stream test | 79.46 MB | 0.54 MB |
| Heap after GC across 512 turns in one conversation | 49.41→72.32 MB | 49.41→72.10 MB |
| Median turn in the 512-turn sample | 137.88 ms | 125.72 ms |
| Median task duration, 160 reads, four pairs | 11.48 s | 13.02 s |
| Task duration, 480 reads, one pair | 31.25 s | 32.91 s |
| Long conversation journal admission, median | 50.79 ms | 7.32 ms |
| Long conversation full journal write, median | 288.17 ms | 219.29 ms |
| Short conversation full journal write, median | 83.59 ms | 84.05 ms |

The transport fixture intentionally keeps asynchronous resources alive to represent pooled connections. Two hundred streams complete and a hundred cancel. The 512-turn test runs native Harness against a loopback model protocol fixture. Both versions complete and restore 5,129 native events after restart with zero new model requests. The candidate releases the last run callback at idle. The run, approval, tool receipt, and child ownership maps are empty after completion. Retained session history grows with each turn. Multi-day runs, sustained cloud failures, and memory limits remain untested.

The paired 160-tool durations are 11.38→12.92, 10.33→15.21, 11.59→13.11, and 14.07→10.88 seconds. Each of the six additional runs produced 160 receipts over 21 loopback model requests. Within each run the measured model streams total about 1.01–1.39 seconds. Most of the observed timing difference occurs between model requests. The specific operation remains unidentified. Two focused checks for 600 empty question-state lookups after 6,000 tool calls took 939.94→10.19 ms and 837.24→13.96 ms.

One diagnostic CPU profile pair includes startup and teardown. Idle sampling time was 2.71→3.41 seconds and GC was 272→267 ms. Higher CPU samples included property lookups in a Harness dependency, path resolution, and file-stat calls. More granular phase timing is needed to identify the end-to-end regression. Profiled runs are excluded from the performance comparison. [CPU profile summary](D:/CodeBuddy-v1/.local/performance-long-20261201/task-cpu-diagnostic.json)

Both variants sent 1,065,992 bytes in the 160-tool comparison and 6,891,012 in the 480-tool comparison. Body size measures transport volume. Billing comes from model service receipts. This round made zero paid requests. Previous DeepSeek comparisons recorded 26.88→24.51 seconds and 55,609→29,198 tokens for the JSON task, and 18.94→23.37 seconds and 56,309→51,691 tokens for the code repair. The reviewed deferred-tool responses already contain names only. [Previous paid comparison](D:/CodeBuddy-v1/docs/performance-finish-2026-12-01.en.md) · [DeepSeek context caching](https://api-docs.deepseek.com/guides/kv_cache/) · [DeepSeek tool calls](https://api-docs.deepseek.com/guides/tool_calls/)

## Startup and desktop

Each draft read fixture had 100 alternating pairs. Medians for an empty window, a startup with saved drafts, and reopening a draft with an attachment were 2.98→0.76, 7.04→2.86, and 4.24→2.27 ms. The corresponding P95s were 5.27→1.43, 13.84→7.47, and 7.42→4.39 ms.

The experiment that overlapped application and locale loading was withdrawn. Across three Electron pairs, median renderer startup was 3.90→3.68 seconds, with one slower sample. Long history refresh was 6.56→5.69 seconds. First opening was 4.17→4.38 seconds, with two slower pairs. Full development startup includes runtime preparation and the Electron build. There is no paired installed-build comparison in this round. The server processed 2,514 history updates in 108–179 ms for most samples, with one 617 ms cold permission sample. The desktop still took substantially longer to become interactive. [Electron performance guide](https://www.electronjs.org/docs/latest/tutorial/performance) · [VS Code list virtualization](https://github.com/microsoft/vscode/wiki/Lists-And-Trees)

The final desktop used the same Electron process for three alternating comparisons of the draft-related renderer files. Both variants shared the main-process draft store and the renderer entry point. The long conversation had 2,514 updates.

| Median time until input was available | Before | After | Change |
| --- | ---: | ---: | ---: |
| Home renderer startup | 2.81 s | 3.00 s | 6.8% slower |
| First long conversation open from History | 4.04 s | 3.49 s | 13.6% faster |
| First open from the conversation row | 2.65 s | 2.48 s | 6.3% faster |
| Refresh of the long conversation | 5.45 s | 5.34 s | 2.0% faster |
| Reopen the long conversation | 2.50 s | 2.60 s | 3.8% slower |

Initial opening and reopening each slowed in one pair. Refresh slowed in two. Full development startup took 145.39 seconds in one run, including build and process preparation. Renderer startup slowed in all three pairs. The overall startup and history-loading performance gate remains open.

The production loader and IPC in Electron read 120 drafts of about 512 KiB each. After GC, retained drafts fell from 120 to 7 and heap growth fell from 62.95 to 3.70 MB. Both runs recorded 290 listeners. Reloading the oldest evicted draft restored the expected text and attachment content length. UI acceptance covered typing and saving, refreshing, conversation isolation, and arriving at the end of a long conversation. The desktop reported no page errors and closed normally, exit 0. [Per-run desktop evidence](D:/CodeBuddy-v1/.local/performance-long-20261201/desktop-final-check.json)

## Execution record

Source came from `D:\CodeBuddy-v1` on `main`, HEAD `77db4b63cb9bdef191d3ba9bb60142bf36373adb`, with pre-existing dirty files. The baseline uses pre-change files from the same directory. The desktop runs through the official preview launcher with a dedicated fixture profile. Receipts are in `D:\CodeBuddy-v1\.local\performance-long-20261201`. This round's changes remain local and uncommitted. [Source and build identity](D:/CodeBuddy-v1/.local/performance-long-20261201/source-identity-final.json)

- Node 24.20.0, `node --expose-gc --test --test-concurrency=1` across the retention, transport, transcript, persistence, native release, question, Windows script, and ACP authority tests. 62/62, exit 0. The retention regression checks the old module and fails as expected, exit 1.
- From the desktop directory, `node ../node_modules/vitest/vitest.mjs run --maxWorkers=1` across draft utilities, boundary, composer queue, and disk store tests. 90/90, exit 0. Desktop TypeScript, targeted ESLint, and Git whitespace checks exited 0.
- Both resource tests and both native soak variants, the three extra 160-tool pairs, both extended native runs, the draft disk read comparison, and `desktop-compare.cjs --final` exited 0. The Simplified Chinese report provides the full command lines.

[Simplified Chinese report and command lines](D:/CodeBuddy-v1/docs/performance-long-2026-12-01.zh-CN.md)

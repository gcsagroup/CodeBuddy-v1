# Two-round performance recheck, 2026-12-01

All eight real-model tasks passed artifact checks, but the latest prompt changes did not pass efficiency acceptance. JSON time and tokens rose in both pairs; code tokens rose in both, with one much slower run and one slightly faster run.

## Scope

D:\CodeBuddy-v1, main@77db4b63cb9bdef191d3ba9bb60142bf36373adb plus preserved dirty changes. This batch adds only isolated experiments and reports: no product edits, dependency installation, commit, push, publication or installed-app replacement. The baseline loads driver/profile/tool-discovery snapshots from before the two recent prompt batches through test-process hooks. It is not a pristine pre-optimization repository or the original 600-attempt benchmark version. See `.local/optimization-rounds-20261201/source-identity.json`.

Two tasks, two before/after pairs each, eight attempts without reruns. Order is interleaved and reversed in round two. Same ACP main agent, deepseek-v4.1-flash:1017, max effort, 32000 output limit (512 for auxiliary titles), prompts and permissions. Isolated directories inherit repository instructions. Returned model identity, HTTP 200 responses, budgets, eight authorization records and artifacts were checked.

## Per-round results

| Task / 任务 | Round / 轮次 | Time before→after (s) | Token before→after | Main requests | Tool calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| JSON aggregation | 1 | 13.21→30.36 | 27,359→60,025 | 4→8 | 3→7 |
| JSON aggregation | 2 | 16.38→26.73 | 27,639→52,706 | 4→7 | 3→6 |
| Code repair | 1 | 12.40→24.14 | 34,545→50,021 | 5→7 | 4→6 |
| Code repair | 2 | 25.53→24.83 | 45,315→51,421 | 6→7 | 6→6 |

JSON mean: 14.80→28.54 s (+92.9%), 27499→56365.5 tokens (+105.0%). Code mean: 18.96→24.49 s (+29.1%), 39930→50721 tokens (+27.0%). Tokens include provider-reported input/output and auxiliary titles; latency spans ACP prompt to returned result, excluding fixture startup. Two samples per task/variant do not establish stable long-term percentages or billing costs.

Earlier single pairs were JSON 11.08→13.69 s / 27218→28536 tokens, and code 26.37→15.64 s / 50858→43785 tokens. Their candidate was an intermediate version, so those observations remain separate. The original 600 attempts were not rerun or overwritten.

## Interpretation

Artifact correctness: 8/8 passed independent JSON exact-key/value checks and Node assertions covering empty arrays, negative numbers and ordinary inputs, plus proof content. The previously measured 445-byte reduction in system text remains, but additional model-selected steps overwhelmed it. JSON round one added directory inspection, an unrelated source read, corrections after a faulty validation expression, and final readback. Round two fragmented totals, key-set and type checks and corrected its own checking errors. Necessary recovery cannot simply be disabled. Code candidates retained directory listings, a separate proof-existence probe and readback. They did not repeat the already-passing Node behavior tests in this batch, but overall efficiency still did not improve. No host-forced extra rounds were found. Sampling, upstream latency, cache and project instructions remain variables; these samples cannot isolate one prompt sentence as the sole cause.

Existing Node 24.20.0 ran `run.cjs`; all eight child attempts exited 0. `python .local/optimization-rounds-20261201/analyze.py` exited 0. Raw requests, outputs and receipts are retained under `live/`, with `comparison.json` and `run-exits.json`. This batch made no new performance fix and does not certify the current prompt candidate for efficiency. Full installer lifecycle and multi-day stability remain unverified.

## Two real desktop rounds

After model tasks finished, `node .local/optimization-rounds-20261201/desktop-compare.cjs current` used the official launcher, existing isolated profile and 2514-message history. Exit 0; history open, refresh, reopen, scroll position and absence of page errors passed. Both owned previews/backends exited normally with code 0, launch receipts read stopped, and owned processes are gone. No model calls or replayed historical tools.

| Metric (seconds; two rounds per cell) | Earlier baseline | Previous candidate | Current recheck |
| --- | ---: | ---: | ---: |
| Development startup to usable UI | 80.70 / 35.38 | 29.36 / 30.74 | 166.64 / 30.58 |
| First long-session open | 4.74 / 3.13 | 4.01 / 3.43 | 3.99 / 4.17 |
| Refresh | 4.73 / 4.42 | 4.46 / 3.88 | 5.05 / 4.27 |
| Reopen | 1.73 / 1.95 | 1.08 / 1.00 | 1.23 / 1.14 |

Reopen improved 35.5% against the earlier mean, 1.837→1.185 s, but was 14.1% slower than the previous candidate's 1.039 s. First-open and refresh gains were not consistent. Round one took 154.27 s to expose the debugging endpoint, including approximately 130.79 s between desktop child launch and that endpoint while logs showed Forge main/preload compilation, followed by 12.37 s to usable UI. Round two took 25.29 s and 5.29 s respectively. Compilation variance cannot be attributed to prompt text from this evidence and is not installed-app cold startup.

The 166.64 s slow sample was retained without rerunning it. The baseline is historical; cache and system load were not controlled. Two rounds do not prove stable performance. See `desktop-comparison.json` and `current/desktop-final-acceptance.json`. Earlier packaged-app startup of 4.07–5.09 s predates the latest prompt edits; no new package was built here, so it is not acceptance of this source revision.

Classification: reopen remains better than the earlier baseline; first-open, refresh and startup consistency are not established improvements; task latency and tokens failed efficiency acceptance. Full installer lifecycle and multi-day stability remain unverified.

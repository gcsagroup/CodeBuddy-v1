# Startup, conversation loading, task latency and Tokens: final follow-up

2026-12-01 · D:\CodeBuddy-v1 · main@77db4b63cb9bdef191d3ba9bb60142bf36373adb + dirty

This implementation batch and its scoped acceptance are complete. Reload latency and stable Token/time reductions across all tasks are not complete. No branch creation, dependency installation, commit, push or overwrite of the installed application. Other dirty changes are preserved. The six new model tasks are separate experiments, not reruns or replacements of the historical 600 attempts.

## Changes and ownership

- Retained the official /models entry. Import-only and parallel-startup desktop controls showed no meaningful benefit; parallel startup was reverted and both datasets retained. The final existing SDK counting seam retains native serialization while loading the OpenAI HTTP client only when a real stream constructs it. Request, budget, permission and readiness contracts are unchanged.
- `tool-discovery.mjs` exposes already-allowed file tools after successful native file operations, and inspection tools after the verification skill. Existing permissions, roles, cap of 16 and turn reset remain authoritative; user prose is not parsed for authorization.
- Shortened verification skill and catalog text, retaining necessary checks and actual product acceptance while reusing valid receipts for the current artifact. Three language versions are included.
- Approved option A retains create/resume/fork handles with the original native API Session owner. Existing deletion journaling owns retries. The native subagent owner tracks preparation in its existing materializations set, protects active work, queued input and jobs, then uses native drain/dispose. No execution-loop, ACP, permission or durable-history replacement.
- `driver.mjs` releases settled configuration chains and disposed-session metering references; `server.mjs` forwards idle admission through the actual lazy proxy; `compat.mjs` reports deletion during asynchronous preparation through the session owner.
- Added `runtime/tests/native-session-release.test.mjs` and updated deletion/discovery regressions. Version hashes and removal boundaries are recorded in PROVENANCE.json and the authority map.

## Actual desktop timings

Same current build; only the model-catalog import and eager HTTP client loading in the local test artifact are temporarily restored for baseline launches, then restored and hash-verified after each run. Neither variant uses runtime hooks. Balanced B/A, A/B, B/A order, six fresh isolated profiles. OS file caches were not cleared; three samples per variant do not establish statistical significance. Startup range: before 3.77–6.32 s, after 3.84–4.03 s; median 4.95→3.97 s. Baseline varies substantially and one pair regressed. Reload mean 3.37→3.50 s has not improved. The first NODE_OPTIONS control was ignored by Electron and is retained but excluded. See desktop-comparison.json for all samples, means, medians and ranges.

| Metric | Before mean ms | After mean ms | Change |
| --- | ---: | ---: | ---: |
| Startup to history entry | 5,012.21 | 3,947.87 | -21.24% |
| First open, 2514 messages | 3,599.19 | 3,393.91 | -5.7% |
| Reopen conversation | 684.41 | 597.33 | -12.72% |
| Reload restored conversation | 3,369.71 | 3,496.09 | 3.75% |

## Original-model comparison

deepseek-v4.1-flash:1017; actual ACP, default desktop main Agent, workspace-write, max/32000. Timing covers session/prompt completion, excluding startup, session creation and independent validation. All six independently validated results passed. Auxiliary titles are included; raw provider usage is used without double-counting cached prompt input. One sample per task/variant leaves network, sampling and provider-cache variability. Code repair used 6.93% more Tokens; this is not a claim that every task is cheaper. These three pairs preceded the final lazy-client change. The additional first-task pair below is separate; different interventions are not pooled as proof of stable final-version savings.

| Task | Tokens before→after | Seconds before→after | Token change |
| --- | ---: | ---: | ---: |
| JSON aggregation | 40,668 → 27,153 | 17.38 → 10.69 | -33.23% |
| Code repair | 39,818 → 42,579 | 18.53 → 12.55 | 6.93% |
| Text receipt aggregation | 57,386 → 32,777 | 26.51 → 23.1 | -42.88% |
| Three-pair total | 137,872 → 102,509 | 62.42 → 46.35 | -25.65% |

Three-pair total: requests 21 → 17; elapsed -25.76%.

## Final client loading: additional original-model first-task pair

Both outputs passed. The after run chose two extra tool rounds: rewriting 2.0 as 2, then rereading the file. Initial main request_sent was 24→150 ms (+126 ms); client loading alone cannot explain the total increase, nor can one pair exclude other variation. This observed regression is retained, without retries to select a better score. Stable Token/latency reductions across all tasks remain unproven.

Token: 27,505 → 43,471 (58.05%); seconds: 9.1 → 16.67 (83.16%); requests: 5 → 7.

## Stability and memory

After 30 real ACP deletions, retained native Agents fell from 30 to 0; the product list and cleanup queue were empty. Across 120 large-history create/release/disk-restore/release cycles, the registry retained only one intentional live control session. GC heap at cycles 20/120 was 67,174,000/66,691,104 bytes. Separate regressions cover large native tool receipts, forks, active roots/children/jobs, child preparation, real ACP deletion admission, repeated release and history recovery.

Current packaged Electron completed 80 reopen cycles and 15 seconds idle. All ten previously leaking IPC channels had one listener at cycle 20 and in the final snapshot, with no page errors or MaxListeners warnings. GC heap grew by about 1.23 MB between cycles 20 and 80, with snapshot growth concentrated in V8 code entries; it was not flat. Bounded loops are not proof of multi-day or universal leak freedom; no additional real long model tasks were run.

GC heap (B): first 56,919,488, cycle20 58,104,028, cycle80 59,335,352, idle 59,332,548.

## Commands and acceptance

Combined backend gate: 85/85. After the lazy-proxy fix, affected suites: 25/25. After adding a large-tool-receipt case, native suite: 5/5. All exited 0. Final startup/shutdown/native-release/integration gate: 29/29; scheduling: 21/21; exit 0. Corrupt-journal startup verifies lease release and successful restart. These sets overlap and are not added together. The 21 relevant frontend source/test files match the prior verified SHA values, so valid component/type-check receipts were reused; the entire frontend suite was not rerun. Final startup/shutdown/native-release/integration: 29/29. SDK request-fit/recovery/stream gate initially 72/73: the new fixture compared omitted undefined JSON fields as a difference. Correcting it to wire JSON yielded 4/4 affected contract tests, exit 0; the other 69 receipts remain valid.

Actual Electron acceptance passed six controlled timing launches, an unhooked 80-cycle soak, missing-workspace retry, permanent deletion/reload/persistence, and workspace-file preservation. Retained fixtures preserve all 2514 messages and 3125 normalized updates exactly. The original native execution journal is unavailable, so this does not prove recovery of the old execution checkpoint. Screenshots, logs and heaps are retained; test windows closed. The runner terminates any remaining owned background processes after closing windows; this cleanup is not a graceful-exit claim, which is covered separately by regression tests. Desktop acceptance made no model requests.

Node 24.20.0; commands (exit 0 unless explicitly noted):

```text
node --test runtime/harness/test/request-fit-contract.test.mjs runtime/harness/test/request-fit-integration.test.mjs runtime/harness/test/stream-completion.test.mjs # initial 72/73; fixture-only correction below
node --test runtime/harness/test/request-fit-contract.test.mjs # 4/4, exit 0
node .local/performance-next-20261201/model-client-acp.mjs <before|after> json-summary live
node --test runtime/harness/test/native-schedule.test.mjs runtime/harness/test/native-schedule-pause.test.mjs runtime/tests/schedules.test.mjs
node --test runtime/tests/harness-server-startup.test.mjs runtime/tests/server-shutdown.test.mjs runtime/tests/native-session-release.test.mjs runtime/tests/harness-integration.test.mjs
node --test runtime/tests/native-session-release.test.mjs runtime/tests/session-deletion.test.mjs runtime/tests/native-delegation.test.mjs runtime/tests/cancelled-subagent-retest.test.mjs runtime/tests/session-lifecycle.test.mjs runtime/tests/harness-integration.test.mjs runtime/harness/test/tool-discovery.test.mjs runtime/tests/model-catalog-connections.test.mjs runtime/tests/model-thinking-preferences.test.mjs
node --test runtime/tests/native-session-release.test.mjs runtime/tests/session-deletion.test.mjs runtime/tests/harness-integration.test.mjs
node --test runtime/tests/native-session-release.test.mjs
node --expose-gc .local/performance-next-20261201/deleted-session-retention.mjs
node --expose-gc --test --test-name-pattern="native owner releases" .local/performance-next-20261201/native-history-soak.mjs
node .local/performance-next-20261201/model-acp.mjs <before|after> <json-summary|code-repair|media-receipts> live
node scripts/build-harness-windows.cjs --installer=inno
node .local/performance-next-20261201/packaged-acceptance.cjs <lazy-before-N|lazy-after-N> normal 2 1 none <before|after>
node .local/performance-next-20261201/packaged-acceptance.cjs lazy-soak normal 80 1 heap native
node .local/performance-next-20261201/packaged-acceptance.cjs lazy-missing missing 2 1 none native
node .local/performance-next-20261201/packaged-acceptance.cjs lazy-delete normal 2 1 none native delete
```

## Source and delivery

- sourceDigest: `587a8023edf6fc231d9953d433db84a34044506013ceb333d045ce301f4059dd`
- app.asar SHA256: `01c5d530278ed02b156b1c5463268329f5381925aac67b936191d1225cf77aa0`
- installer SHA256: `df4e5350f30e5eb93b98d5ff82fdbfad91007a3756d0334147b8ed23ef1b869c`
- candidate: `D:\CodeBuddy-v1\ui\desktop\out\CodeBuddy-win32-x64`
- evidence: `.local/performance-next-20261201/final-receipt.json`, `model-comparison.json`, `desktop-comparison.json`, `heap-final-receipt.json`, `native-distribution-receipt.json`
- backend logs: `final-gate-85.log`, `acp-release-final.log`, `native-release-with-tool.log`, `native-history-soak.log`, `deleted-retention-final.log`

Windows source candidate only; installation upgrades, other platforms and multi-day stress were not tested. Re-review pinned native patches on SDK upgrades. The installed application was not replaced, so an old installation does not automatically receive these changes.

Automatic approval review rejected deletion of a cancelled staging directory with blocked by policy and no more specific reason. No alternative deletion path was attempted. Intermediate stages, evidence and candidate artifacts remain local.

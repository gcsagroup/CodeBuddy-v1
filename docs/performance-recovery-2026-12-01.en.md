# Performance rollback and Windows Shell verification

This iteration rolls back two unsuccessful instruction batches, preserves installer, Tailwind scanning and conversation rendering fixes, and implements reuse of Windows Shell helper compilation. It does not establish that all performance goals are met.

The preceding eight real model tasks produced correct artifacts, but the candidate increased JSON latency by 92.9% and tokens by 105%; code-task latency increased 29.1% and tokens 27%. Smaller individual prompts did not offset extra requests, prechecks, readbacks and corrections to faulty verification expressions. Logs did not show host-forced extra steps, nor prove that any particular sentence was the sole cause.

## Changes

- Restore `runtime/harness/driver.mjs`, `profile.mjs` and `tool-discovery.mjs` to the previous experiment's three before snapshots. Identity was verified before replacement, rejected files were backed up, and earlier dirty changes were preserved. Remove the corresponding recently added wording test.
- In `windows-sandbox-native.mjs`, retain the existing C# helper's 11,776 compiled bytes within the existing provider owner. The first invocation still compiles; later invocations materialize the bytes in their own disposable control directory. Files are deleted after each call and bytes released on provider disposal. Permission scans, directory identity checks, cancellation and deadlines remain in effect. No global disk cache, daemon, permission-result cache or public protocol change. `WorkspaceLabelAccess.cs` is unchanged.
- Extend `windows-label-preparation.test.mjs` for new-file scanning, cancellation recovery, DLL cleanup and release even when a caller retains a provider reference.
- Repair two asynchronous admission assumptions in `windows-sandbox-responsiveness.test.mjs`, waiting for actual worker/queue state. Keep original failure, deadline and recovery assertions.

This uses the existing PowerShell 5.1 [Add-Type compilation/loading interface](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.utility/add-type?view=powershell-5.1). Ownership and permission algorithms remain unchanged. Development changes to the C# source require restarting the provider; no compiled assembly persists across provider processes.

## Three real local comparisons

Existing Node 24.20.0, same worktree, serial order before/after, after/before, before/after. Each process ran one first invocation and three reused invocations. A benchmark-only module hook loaded pre-change code, verified inside actual workers by witness files. After used current source. All 24 writes passed independent JSON validation. No paid model calls. Initialization is recorded separately.

Seconds; warm is the mean of the final three calls in each process.

| Pair | First before→after | Warm before→after | Warm change |
| --- | ---: | ---: | ---: |
| 1 | 3.875→3.408 | 2.894→2.236 | -22.7% |
| 2 | 3.805→3.497 | 2.625→2.681 | **+2.1%** |
| 3 | 3.823→3.747 | 2.958→2.597 | -12.2% |
| Mean | 3.834→3.551 | 2.826→2.505 | -11.4% |

All-call mean: 3.078→2.766 seconds (-10.1%). Warm label preparation: 724→408 ms (-43.6%), improving in all three pairs. A separate five-pair interleaved prototype measured 528→348 ms; these environments must not be pooled. First calls still compile, so their difference cannot be wholly attributed to reuse. Pair 2's warm regression is retained. Load, caches and process startup remain variable. These are not model-task, desktop-startup or token results.

## Validation and limits

Commands ran in `D:\CodeBuddy-v1` using existing Node 24.20.0. Full commands appear in the [Simplified Chinese report](performance-recovery-2026-12-01.zh-CN.md); evidence is in `.local/optimization-recovery-20261201/`.

- Six driver/discovery/vision/profile targets with `node --test --test-concurrency=1`: exit 0, 67 passed.
- Three label preparation/eligibility/deadline targets: final exit 0, 13 passed. Initial private-field access was incompatible with Cordis Proxy and exited 1; fixed and retested, preserving failure logs.
- Sandbox lifecycle/responsiveness/control: initial exit 1, 25/27 passed. Both failures reproduced with pre-change source. After fixing test admission timing, responsiveness passed 11/11, exit 0. The already-passing 120-second test was not repeated.
- After adding the disposal assertion, `--test-name-pattern="repeated label preparation"`: exit 0, 1/1 passed.
- `measure-label.mjs`, `shell-compare.mjs`, `summarize.mjs`: final collection and aggregation exited 0. Two earlier benchmark-scaffolding failures concerned Windows import URLs and collection from ignored worker stderr; corrected before complete comparisons. No paid model retries.
- `git diff --check`: exit 0. Combined valid results cover 107 relevant regressions.

Actual ACP recovery after a 120-second lock wait passed. During the wait, session export took 3 ms, log export 35 ms and new session creation 49 ms. Separate cancellation took 75 ms. Model endpoints were local fixtures. Process crashes, queue deadlines, cancellation, TEMP retention and shutdown release were tested; this is not proof of leak-free multi-day operation. Owned processes and temporary fixtures followed cleanup paths; evidence is retained.

Source: `main`, `77db4b63cb9bdef191d3ba9bb60142bf36373adb` plus existing dirty work; per-file SHA-256 in `summary.json`, restoration checks in `rollback.json`. No commits, pushes, dependency downloads, credential changes, reruns of the original 600 attempts or real-model quota use. No new package, installed-app replacement or current desktop product E2E.

Local Shell gains and rollback of the rejected candidate are established. Total real-model token reduction, elimination of extra readbacks, stable startup/refresh improvements and multi-day memory behavior remain unproven. Historical results remain in the [preceding report](performance-rounds-2026-12-01.en.md); old baseline figures are not new measurements of the restored version.

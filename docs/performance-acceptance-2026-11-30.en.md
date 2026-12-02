# Performance changes and acceptance

Existing main@77db4b63 plus pre-existing and current uncommitted edits. No branches, pushes, dependency installation or model reruns. This is a partial delivery, not completion of every performance objective.

## Conversation loading

compat.mjs prepares up to four historical image receipts concurrently, retaining deduplication, fresh snapshot capture and ordered replay. No additional asynchronous gap for text-only history. adapter/shared.ts reuses weak snapshot indexes while copying modified owners and isolating old snapshots. No transcript or tool-result removal. Two regression files added.

Fixed 2500-message microbenchmark median: 298.45ms → 129.60ms, for snapshot processing only. Real Electron isolated-profile tests preserve 2514 messages, 1219 tool results and identical content hashes across reopen/reconnect. First visible load: 7413 → 6052ms; refresh: 5947 → 5092ms; warm reopen: 336 → 667ms. Single-run comparisons fluctuate, and do not establish universal improvement. Missing original native execution journals were not restored; no customer model or historical tool execution.

## Startup check

Source-preview backend ready in about 2579ms, with compilation and Electron Forge startup outside that segment. Standalone language compilation took about 807ms. Installed versus source entry remains to be clarified. No installed-app speedup claim, new cache or build-environment change.

## Task time and token check

The previous missing-description fallback remains covered, avoiding that class of rejection loops. No fresh real-model comparison, so no claimed token or task-duration percentage. Skills, history, permissions and model budgets remain intact. Visual capability alignment, reference-network isolation and timeout-candidate recovery remain unaccepted.

## Validation

Existing Node 24.20.0: backend 44/44, frontend 173/173, TypeScript and real Electron 2/2 all exit 0. One baseline screenshot timed out waiting for fonts; final complete rerun passed. Opening/reopening/reconnecting, content hashes and missing-directory recovery without replaying work are covered. This is not an all-platform or repository-wide pass.

Exact commands/files are in the Simplified Chinese version. Evidence: .local/performance-20261130. Fixtures closed owned processes; evidence profiles retained and user CustomBot untouched. Local uncommitted source only; no installer or deployment.

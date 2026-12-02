# Deep performance analysis and acceptance

2026-12-01. Existing main@77db4b63 plus uncommitted changes. No new branch, installation, push or installed-directory mutation.

## Startup checks

Both D:\CodeBuddy and C:\Program Files\CodeBuddy report 1.43.21, but runtime hashes differ. Both lack the new shell-description contract and still read historical images serially. Source improvements have not reached these installations.

An isolated D-drive launch logged approximately 22.8 seconds for runtime imports and 33.7 seconds to service readiness. Electron automation timed out with exit 1: neither UI acceptance nor proof of a product crash. With one existing Node 24.20.0, backend-only runs measured source at 2014/1912ms, D-drive at 1984/1968ms, and Program Files at 24120/2021ms. All six emitted ready; complete outcomes are in backend-startup.json. The command exit code was not retained and is not reported as zero. Caches were not cleared; 33.7 seconds versus subsequent ~2 seconds must not be presented as a code speedup. These external-Node probes are not packaged-app acceptance.

## Conversation checks

Current-source real Electron CPU-profile acceptance: 2/2, covering writable-history reopen/reconnect and safe missing-directory recovery. All 2514 messages, 1219 tool results and content hashes retained. React cumulative work was approximately 2.13 seconds; SDK reception 0.71 seconds. Nested totals cannot be added, idle/program time is not automatically network time, and profiling overhead is not a new performance score.

## Task time and token checks

32 tool/skill contract regressions passed, including the existing 14000-character initial-request bound with 1000 tools. Characters are not tokens. The local headless benchmark exclusion list now includes the actual native ask_user_question identifier, preventing unavailable human-interaction exposure while retaining explicit unsupported-request errors and no invented approval. Offline regressions: 4/4. No inference or historical 600-run score modification. Background provider metadata requests occurred during startup; this was not a zero-network experiment.

## Delivery limits

Full commands and evidence are in the Simplified Chinese version and .local/performance-20261201. Test-owned processes closed, necessary evidence profiles retained. Installed UI acceptance, first-cold-start causality, real-model token/time comparisons and benchmark vision/network isolation remain incomplete. Local uncommitted delivery only; no blanket completion claim.

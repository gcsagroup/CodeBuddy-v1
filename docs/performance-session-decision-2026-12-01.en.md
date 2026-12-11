# Refresh and session-menu experiment: rejected and restored

This iteration delivers no new speed improvement. The candidate passed functional tests but failed to improve real desktop refresh and made the first menu opening slower. Both source files were restored exactly. Previous Shell compilation reuse and unrelated dirty changes remain intact.

## Investigation and comparison

Worktree: `D:\CodeBuddy-v1`, `main@77db4b63cb9bdef191d3ba9bb60142bf36373adb`, initially 197 dirty entries. Current source, official preview launcher, existing isolated profile and a 2,514-message history were used. No new model calls.

Independent baseline refreshes took 6,389 / 8,214 / 7,148 ms, with corresponding backend history loads around 298 / 389 / 571 ms. In a CPU-profiled refresh, cumulative history-store processing took 161 ms. React JSX construction, components and layout still consumed time. Session menus appeared in sampled stacks, which did not prove they dominated total latency. Forge development-build waiting is not an installed-app startup measurement.

The candidate deferred unused menu/dialog initialization in `SessionActionsHeader.tsx` until the first menu opening, preserving subsequent mounting and closing behavior. A test covered row isolation, rename cancellation and reopening. Permissions, persistence, protocols, model instructions and effort were unchanged.

One actual Electron process ran before / after / after / before / before / after. Only the candidate file was switched, guarded by hashes; warm-up preceded timing. Typechecking and build-validation tasks did not run concurrently. All six measured interactions retained bottom positioning within 4 px and completed menu/rename-cancel operations. Three samples per variant and uncontrolled external machine load do not establish statistical significance.

| Metric, ms | Before samples | Candidate samples | Median change |
| --- | --- | --- | --- |
| Refresh | 6376 / 6027 / 6670 | 6487 / 7502 / 6264 | +1.7% |
| Reopen conversation | 2919 / 2946 / 2570 | 2953 / 3071 / 2822 | +1.2% |
| First menu opening | 478 / 394 / 424 | 546 / 547 / 513 | **+28.5%** |

Post-reopen samples all had 872 DOM nodes and 735 listeners. These limited samples do not prove multi-day leak freedom or unchanged initial peak memory. The candidate was rejected.

## Validation and final state

Existing Node 24.20.0 was used. Exact commands are recorded in the [Simplified Chinese report](performance-session-decision-2026-12-01.zh-CN.md).

- Four UI targets: SessionActionsHeader, DiagnosticExportDialog, NavigationPanel and NavigationPanel.startup. Exit 0, 54/54 passed.
- `tsc --noEmit` and targeted ESLint: exit 0.
- `.local/performance-session-20261201/profile.cjs`: exit 0.
- `compare.cjs`: exit 1. All six timing rounds completed, but the final log-export check used the wrong translated button label; the actual label was “保存这份预览”. The whole script is not a product E2E PASS. The candidate was already rejected on performance, and the six rounds were not repeated.
- After restoration, `git diff --exit-code` for both files returned 0; bytes match the initial snapshots. Unrelated edits were preserved.

Restored SHA-256: component `11eb24434bef638aeba76c01754d4486153c5b5757277aba45881660f459a452`; test `de4e446f675c8f4ec406fd6bafe9e6f288f0e776dc63a7a06e3403686586241d`. Evidence and both source variants remain in `.local/performance-session-20261201/`; `decision.json` records rejected-and-restored. Both previews closed normally with desktop exit code 0.

Functional success was insufficient for performance acceptance. This iteration rejected a regression rather than delivering it as an optimization. Startup, refresh, real-model tokens and task latency remain incomplete goals. No weakened validation, effort changes, paid-model calls, original 600-attempt reruns, dependency installation, packaging, installed-app updates, commits or pushes occurred. Final additions are these three reports and uncommitted local evidence only.

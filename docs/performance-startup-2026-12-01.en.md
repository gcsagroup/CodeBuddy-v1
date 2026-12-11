# Performance and stability follow-up — 2026-12-01

Implemented and validated this iteration; the overall target remains unmet. Both single-pair model experiments produced correct artifacts, but the code task became slower and redundant checks remain. This is not a general speedup claim or a revision of the original 600 attempts.

Revision `77db4b63cb9bdef191d3ba9bb60142bf36373adb`; dirty `main`, `D:/CodeBuddy-v1`. Runtime digest `403a61e1e230a0e1028b51d12fb77cf21f052538e7642d5ec33da350d01cf571`; ASAR `329f9bcfc19c8d0882a5054e0029f89f9429bcb98dc6f27904fee8d80093d410`. [Installer](../ui/desktop/out/make/inno.windows/x64/build-S1HxQk/CodeBuddy-Setup.exe).

BaseChat now positions committed history during layout and releases its loading cover without two animation-frame waits. The earlier desktop trace had a roughly two-second gap after DOM commit. The regression keeps frames paused, waits for the actual list commit, and preserves workspace, session-isolation and scroll boundaries. This uses the existing lifecycle, consistent with [React layout-effect documentation](https://react.dev/reference/react/useLayoutEffect), without introducing an execution or authorization owner. Product recipe YAML/Nunjucks parsers load on first use; validation restrictions are retained. Five alternating full local-service startup pairs averaged 1708.84 → 1628.92 ms (-4.7%). First use, YAML round trips and unsafe-template rejection passed inside the actual staged package. Main-agent guidance discourages unnecessary preflights and repeated checks while preserving required gates and default maximum effort.

| Metric | Before (ms, all rounds) | After (ms, all rounds) | Median before → after |
|---|---|---|---|
| Startup | 3810, 2831, 3716 | 4890, 2600, 2782 | 3716 → 2782 |
| Open | 2580, 2621, 4339 | 3373, 2559, 2668 | 2621 → 2668 |
| Reopen | 669, 483, 4218 | 774, 423, 474 | 669 → 474 |
| Refresh | 2404, 2391, 2436 | 2574, 2465, 2506 | 2404 → 2506 |

Three rounds reuse one isolated profile: the first launch and subsequent launches are distinct samples, not three fresh cold starts. Every raw result is retained. DOM-commit-to-ready median: 161 → 104 ms (max 2006 → 134 ms). All applications exited normally. The baseline is this iteration's preceding complete candidate.

| Task | Time before → after (s) | Tokens before → after | Requests before → after |
|---|---|---|---|
| json-summary | 26.88 → 24.51 | 55,609 → 29,198 | 8 → 5 |
| code-repair | 18.94 → 23.37 | 56,309 → 51,691 | 8 → 8 |

Original model deepseek-v4.1-flash:1017; main max/32000, title 512; actual ACP desktop-main configuration. All four authorized attempts passed independent artifact checks; none were retried. Total tokens 111,918 → 80,889 (-27.7%), total time 45.82 → 47.88 s (+4.5%). Cached tokens fell from 83,328 to 48,256, so this does not establish lower charges. JSON tool time fell 11.09 → 5.84 s while model time rose 15.11 → 18.23 s. Code tool time rose 8.85 → 11.96 s and model time 9.27 → 10.66 s. Equivalent JSON rewriting and repeated final code verification remain; network variance does not explain everything. Model acceptance used ACP; desktop acceptance used real offline history, without extra model submissions.

Final related gates exited 0: parser/library/schedule/migration/import 76 tests; startup/import 15; startup/receipts/native release 16; native 120-history soak 5; UI 27+8, typecheck, targeted lint and official build. The first UI run was 34/35; its asynchronous error-state assertion was corrected to await settled inspection while keeping disabled/hidden assertions. The affected 27 tests then passed. A temporary duplicate declaration from an interrupted edit was also fixed and retested.

Real desktop acceptance covered three timed rounds, 80 repeated loads (60 reopen,20 refresh), missing-workspace retry, isolated deletion and persistence after restart. All 2514 messages remained intact. Tail-position assertions passed after opening, reopening, refreshing and the final soak cycle. No page errors or listener warnings occurred. The soak overlapped installer compression and is not used as a latency benchmark; timed comparison ran afterward. Heap: {"first": 57360280, "cycle20": 57015360, "cycle80": 59390448, "afterIdle": 59749676}. Identified IPC channels retained one listener each. Native registry retained only its intentional control session after120 cycles; heap was68.89 MB at20 and70.94 MB at120. After5000 template renders and500 rejected unsafe templates, heap was13.13 MB with24 cached modules. These bounded checks do not prove zero leakage over days or in untested tools.


```text
node --test runtime/tests/recipe-execution.test.mjs runtime/tests/library.test.mjs runtime/tests/library-compat-integration.test.mjs runtime/tests/schedules.test.mjs runtime/tests/legacy-migration.test.mjs runtime/tests/capability-import.test.mjs
node --test runtime/tests/harness-server-startup.test.mjs runtime/tests/capability-import.test.mjs
node --test runtime/tests/harness-server-startup.test.mjs runtime/tests/execution-receipts.test.mjs runtime/tests/native-session-release.test.mjs
node --expose-gc .local/performance-followup-20261201/native-history-soak.mjs
node ui/node_modules/vitest/vitest.mjs run --root ui/desktop --maxWorkers=1 src/components/BaseChat.readonly.test.tsx src/components/ProgressiveMessageList.files.test.tsx
# After fixing the asynchronous assertion, rerun the affected 27-test BaseChat target.
# cwd=ui/desktop:
node ../node_modules/typescript/bin/tsc --noEmit
node ../node_modules/eslint/bin/eslint.js src/components/BaseChat.tsx src/components/BaseChat.readonly.test.tsx --max-warnings 0
# cwd=repository:
node scripts/build-harness-windows.cjs --installer=inno
node .local/performance-startup-20261201/desktop.cjs quiet-after normal 0 3 none after keep
node .local/performance-startup-20261201/desktop.cjs soak normal 80 1 heap after keep refresh
node .local/performance-startup-20261201/desktop.cjs missing missing 0 1 none after keep
node .local/performance-startup-20261201/desktop.cjs delete normal 0 1 none after delete
```


Commands used existing Node24.20.0. No dependency installation, app installation, release, commit or push. The slower explicit-cache-flush experiment was reverted; normal Node exit already saves compile cache, while forced test cleanup invalidated earlier cache observations. One incomplete build was stopped to include the loading fix; it is not an acceptance artifact.

Iteration files, preserving unrelated dirty work:

- `runtime/harness/driver.mjs`
- `runtime/recipe-execution.mjs`
- `runtime/library.mjs`
- `runtime/schedules.mjs`
- `runtime/legacy-migration.mjs`
- `runtime/capability-import.mjs`
- `runtime/tests/harness-server-startup.test.mjs`
- `ui/desktop/src/components/BaseChat.tsx`
- `ui/desktop/src/components/BaseChat.readonly.test.tsx`

Remaining: limited startup gain, unstable task time, redundant model actions; the separate newly-installed-tool scanning issue remains paused. Original600 attempts were not changed. Acceptance processes/windows were closed; required evidence and deliverables retained.

[Full receipts](../.local/performance-startup-20261201/final-comparison.json) · [Source and artifact identity](../.local/performance-startup-20261201/artifact-identity.json) · [Heap checks](../.local/performance-startup-20261201/heap-final-receipt.json)

Cross-round stability: the preceding iteration used30,007 tokens for its after-JSON sample and36,059 for its after-code sample; this iteration used29,198 and51,691. Samples from different times are not a controlled causal comparison, but the within-pair reduction does not establish stable cross-round improvement. Guidance remains a tested candidate, not a proven reliable cost or step reduction.

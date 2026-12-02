# Startup, repeated reads and paired measurements

## Live model tasks

The same JSON job used the desktop main-agent ACP configuration, deepseek-v4.1-flash:1017, max effort and a 32,000-token output cap. Each run used an isolated workspace and session. Order was AB, BA, AB against the local starting sources. The combined candidate changed file discovery and action guidance. An independent parser checked exact keys and numeric values. All six artifacts passed. Tokens include main and title requests. Wall time spans session/prompt to completion.

| Pair | Main requests | Total tokens | Seconds | Main HTTP seconds |
| --- | ---: | ---: | ---: | ---: |
| 1 | 4→6 | 27,462→42,547 | 15.74→15.11 | 11.41→8.52 |
| 2 | 5→6 | 34,467→43,789 | 13.19→18.63 | 6.31→9.50 |
| 3 | 6→4 | 45,044→27,604 | 28.30→9.03 | 18.67→5.12 |

In the preceding second pair, PowerShell printed both totals after reading the saved file and exited successfully. The next read tool returned the same file. Exit status alone does not establish numeric correctness. In the new first and second candidate runs the model listed the directory and read an unrelated sum.cjs. The second issued another shell inspection. In the third control run it rewrote numerically equivalent 2.0 and 7.0 as 2 and 7, then reread and verified the output. Discovery overhead and repeated inspection are distinguishable in the trace. A causal attribution to one instruction is unconfirmed. [ACP](D:/CodeBuddy-v1/.local/readback-start-20261202/model-results.json)

The combined candidate reduced mean time from 19.07 to 14.26 seconds but increased mean tokens from 35,658 to 37,980. It was excluded. The older December 1 reference measured 13.21 seconds and 27,359 tokens, then 16.38 seconds and 27,639 tokens. Those results span a different date and source state.

## Retained file-discovery change

When the adapter has found an existing file, it reports the relative path and tool lookup procedure. It no longer issues an instruction to read files on every request. Native permissions and validation are preserved. A fixed read, write and verification sequence through ACP passed on both sides. Each of four primary tool declarations was 108 UTF-8 bytes smaller, totaling 432 bytes. The isolated change did not receive a separate live-model run. [ACP replay](D:/CodeBuddy-v1/.local/readback-start-20261202/verified.json)

## Startup and long chats

Both startup experiments below were reverted. A read preview source-fingerprint inputs concurrently. B overlapped preview notification reconciliation and window startup. B reduced the internal window-creation stage in all three pairs. Full startup and reload showed regressions. Each cell shows control→candidate seconds. Every launch exercised open, reload, reopen and first/middle/last jumps on the same 2,514 messages and checked shutdown.

| Pair | A full startup | B Electron ready to window construction | B full startup | B reload | B first-turn jump |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 63.71→81.97 | 1.60→1.46 | 25.62→27.23 | 2.99→3.27 | 0.82→0.84 |
| 2 | 26.85→29.97 | 1.60→1.53 | 26.69→26.69 | 2.96→3.33 | 0.92→1.06 |
| 3 | 25.61→25.83 | 1.62→1.50 | 25.17→26.60 | 2.74→3.07 | 0.77→0.83 |

An independent early native-module import experiment had slower samples in both empty and 32-queue service profiles. A CSP experiment passed byte-for-byte policy tests, but its callback runs on the Electron default partition while the chat uses persist:profile-local. It too was excluded. [AB/BA](D:/CodeBuddy-v1/.local/readback-start-20261202/verified.json)

The final uninstrumented Windows development preview started in 25.95 seconds. Long-chat reload took 3.38 seconds, reopening took 1.73 seconds and jumping directly to the first turn took 0.92 seconds. An earlier run exceeded 40 seconds on that jump. Installed-app cold startup was not tested. Long-chat rendering code remained identical. [Electron](D:/CodeBuddy-v1/.local/performance-balanced-20261202/desktop-e2e-readback-shipped.json)

## Source and acceptance

Working directory D:/CodeBuddy-v1, main@77db4b63cb9bdef191d3ba9bb60142bf36373adb with pre-existing changes, Node 24.20.0. Original 600 attempts preserved. Changes remain local and uncommitted.

- `node --test --test-concurrency=1 runtime/harness/test/tool-discovery.test.mjs runtime/harness/test/skill-discovery.test.mjs runtime/tests/comfyui-skill.test.mjs` — 37/37, exit 0. [Log](D:/CodeBuddy-v1/.local/readback-start-20261202/discovery-tests.log)
- `node ../node_modules/vitest/vitest.mjs run --maxWorkers=1 src/utils/previewShortcut.test.ts src/components/ProgressiveMessageList.test.tsx src/components/ConversationTimeline.test.tsx` — 77/77, exit 0. [Log](D:/CodeBuddy-v1/.local/readback-start-20261202/ui-final.log)
- `node .local/readback-start-20261202/run.cjs` — 6/6, exit 0. [ACP](D:/CodeBuddy-v1/.local/readback-start-20261202/run-exits.json)
- `node .local/readback-start-20261202/desktop.cjs`, `node .local/readback-start-20261202/notify-desktop.cjs` — 12/12. [A](D:/CodeBuddy-v1/.local/readback-start-20261202/desktop.json) · [B](D:/CodeBuddy-v1/.local/readback-start-20261202/notify-desktop.json)
- `node .local/performance-balanced-20261202/navigation-e2e-final.cjs readback-shipped` — exit 0.

SHA-256 · tool-discovery `6829d658ae0c0e4055a478e7bf2db071bb52d5c4bc0c90e510ed4628fe354e52` · ProgressiveMessageList `60bf919f5d0d1eb1f0ade687a8b64c73074a2caf8bf2a8a95caea2cc5c861c91`.

## Development preview SDK compilation

Alternating full and warm incremental builds used the same SDK sources, compiler and output directory. All 30 output files matched by hash. The initial incremental build took 4.58 seconds; a separate translation build took 0.70 seconds. These measurements cover the preparation stage. In an isolated fault check a generated file was moved aside. Incremental TypeScript returned exit 0 without regenerating it. Adoption requires reliable recovery after output loss, modification, compiler failure and interruption. [TypeScript](https://www.typescriptlang.org/tsconfig/incremental.html) · [SDK](D:/CodeBuddy-v1/.local/readback-start-20261202/sdk-times.json) · [Fixture](D:/CodeBuddy-v1/.local/readback-start-20261202/incremental-fixture/result.json)

| # | Full (s) | Incremental (s) |
| --- | ---: | ---: |
| 1 | 4.56 | 1.40 |
| 2 | 4.30 | 1.38 |
| 3 | 4.50 | 1.49 |

## Long-task regression on the retained source

`node --expose-gc .local/readback-start-20261202/native-soak.mjs after --soak` exited 0. With a local model fixture, 512 conversation turns and 480 actual file reads passed. Reopening restored all 5,129 history events. Active runs, approvals, temporary receipts and child ownership entries all returned to zero. The last callback was collected. With history retained, JS heap after forced GC increased from 47.13 MiB to 68.62 MiB and measured 68.60 MiB at idle, matching the previous run to two decimal places. Multi-day memory bounds remain unverified. [JSON](D:/CodeBuddy-v1/.local/readback-start-20261202/extended-after.json)

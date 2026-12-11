# Mac form latency acceptance — 2026-11-20

The tool-discovery race and trailing title wait were addressed, with phase-level diagnostics added. All 18 real form runs and four protection scenarios passed their correctness checks. **The overall performance objective remains incomplete:** mean latency improved, but median latency, task request count and total input tokens did not.

## Source and scope

Windows: `D:\CodeBuddy-v1`, `main@ccde4f8e512cdd4dd0bbf28c5ee07c0f0ca31ba3`, with existing dirty work preserved. No branch, commit or push. The existing Mac checkout `/Users/erjinyi/Desktop/work/CodeBuddy-v1` has HEAD `732113504de3601ab087a609ce20827b814db2c2`; 137 changed/new Windows baseline files were synchronized before testing, followed by the nine candidate files. Mac-only files and pre-sync backups were retained. Git HEAD alone does not identify the running source.

Mac runtime PID 46586 started at `2026-11-19T16:09:11.350Z`; running/current source hash is `ef555f0135a8858e86c87482bacc14681a887a8c4b998015b56ca963982e1ce0`, restartRequired=false. All nine candidate files match Windows byte hashes. Native helper SHA is `fad15ef85ce0d3eda9d55834bff34ad3cacb233ebaf8ab52ba8cd692326dda29`; no Swift/Go/native input change. This is a preview through the existing `start-preview.sh`, not a new DMG or release.

## Findings and changes

The previous slow Chinese session `820b5654-d559-4f2e-a45a-a3ed55ebb542` took 48.827 s through ACP versus 38.655 s inside Harness, including 5.718 s preparation and trailing title work. One request spent 5.465 s before send; another waited approximately 8.683 s after send. There were no retries, and responses were 200. This does not establish Chinese text or local FORMS inference as the source of those delays.

The new 72.846 s Chinese baseline included roughly 27.6 s waiting after one request was sent. Its initial observation contained only Safari chrome, so the subsequent visual observation was justified. Candidate capability-cache refresh still produced 4.315 s preparation in one run; other outside-turn waits were about 0.33–0.68 s. Capability probes, cache lifetime, model and reasoning effort were preserved.

Changed files:

| File | Change |
| --- | --- |
| `runtime/harness/tool-discovery.mjs` | Await already-scoped desktop MCP readiness in the selected computer-use skill's post-execute hook before the next prompt snapshots schemas; preserve permissions and cancellation. |
| `runtime/harness/test/computer-skill.test.mjs` | Foreground/background delayed initialization and cancellation regressions. |
| `runtime/session-titles.mjs` | Start a topic-only proposal during tool activity; publish only at settlement and respect manual titles. |
| `runtime/harness/driver.mjs` | Internal topicOnly title support with existing route/budgets and fallback compatibility. |
| `runtime/tests/session-titles.test.mjs` | Single proposal, settlement, cancellation and manual-title boundaries. |
| `runtime/tests/conversation-editing.test.mjs` | Actual auxiliary topic-only request and legacy fallback. |
| `runtime/providers.mjs` | Credential/metadata timing and cache diagnostics without credentials. |
| `runtime/harness/transport-observation.mjs` | Actual socket reuse diagnostics, associated with model requests; no transport tuning or retries. |
| `runtime/harness/test/transport-observation.test.mjs` | Real HTTP reuse and no-secret-log regression. |

Files also contain pre-existing unrelated changes; the complete Git diff is not this batch's patch. Diagnostics follow [Undici's official diagnostic channels](https://undici.nodejs.org/api/DiagnosticsChannel).

## Matched runs

Same Mac, Safari fixture, `deepseek-v4.1-flash`, high effort. Three fixed prompts—standard Chinese, English and conversational Chinese—each ran three times per version. Every page started with empty company/work email, known billing email/notes, and zero submissions. These 18 runs entered through the running CodeBuddy ACP and used real native desktop actions with RustDesk visual checks; they are not 18 chat-box-entry tests.

| Metric, nine runs per group | Baseline | Candidate |
| --- | ---: | ---: |
| Mean ACP turn | 31.030 s | 25.141 s |
| Median ACP turn | 25.398 s | 26.792 s |
| Mean outside-turn wait | 1.593 s | 0.943 s |
| Median outside-turn wait | 0.740 s | 0.444 s |
| Total input tokens, including cache reads | 872,343 | 890,459 |
| Output tokens | 13,223 | 14,954 |
| Task model requests | 63 | 63 |
| Tool calls | 59 | 61 |

Mean turn time decreased about 19%, but median increased 5.5%, input tokens 2.1%, and output tokens 13.1%. The slow baseline outlier influences the mean. Candidate title tails were zero in all nine runs; one baseline tail was 2.199 s. Auxiliary title requests/tokens are excluded from the task totals above and recorded separately per run.

All 18 runs filled both targets correctly, preserved billing and notes exactly and submitted zero times. Each used two single-field focus=true writes and had real FORMS evidence. Participation does not mean every recommendation was fill. English `Work email` sometimes required another projection to `Email`; Chinese mapping needs observed indices. These extra calls remain in the measurements.

## Protection acceptance

- Ambiguous email labels: company only; both existing emails preserved.
- Focus-triggered modal: rejected write, no field changed, read-only reobservation, no replay; manual modal cleanup after settlement.
- Native worker killed after actual company input and before receipt: DESKTOP_STOPPED, no further actions; explicit resume reobserved and wrote only the remaining email.
- Physical Esc from a visible Mac CodeBuddy chat: stopped input, then explicit resume observed, cancelled the old modal and filled only email. Company, billing, notes and reference code were preserved; submissions stayed zero.

Visible-chat session: `38c3dd94-13e0-4c77-a24a-0d9740f72b1e`. Its first resumed observation omitted window_title and was safely rejected; list_apps/reobservation recovered. This is a remaining round-trip cost. The disconnection fault covers a native-worker connection loss, not every Wi-Fi/RustDesk/sleep failure.

## Validation and evidence

Windows existing Node 24.20.0, `node --test` groups, all exit 0: session-titles + conversation-editing 18/18; computer-skill + tool-discovery + mcp-background-startup 29/29; computer-skill + transport-observation + providers 54/54; desktop-coordinator 31/31. Groups overlap.

Mac existing Node 24.21.0:

```sh
.preview-evidence/node24/node-v24.21.0-darwin-arm64/bin/node --test runtime/tests/session-titles.test.mjs runtime/tests/conversation-editing.test.mjs runtime/harness/test/computer-skill.test.mjs runtime/harness/test/transport-observation.test.mjs runtime/tests/desktop-coordinator.test.mjs
```

57/57, exit 0. `verify.py --final`, `verify-safety.py`, `package-evidence.py` and scoped `git diff --check` passed. No Rust suite, complete Preview PDF rerun or DMG packaging in this batch; historical six-item acceptance is not fresh evidence for all six here.

Evidence on both machines: `.local/mac-forms-latency3-20261119`. Windows `delivery/` contains 24 turn slices, fixture events, metrics, identity and protection assertions; archive `acceptance-evidence.tgz`. `verified.json` contains all 18 timing rows and title usage. Local evidence is retained without committing.

Remaining performance work: metadata refresh latency, extra FORMS vocabulary-projection observations, and the first resumed call's missing window declaration. Correctness/protection passed, but sustained median/request/token reduction is **not accepted as complete**.

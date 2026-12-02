# Mac form latency and stream connection follow-up — 2026-11-20

Provider metadata and stream cleanup fixes are implemented. Both mean and median full-turn latency improved, and accuracy and interruption checks passed. **Total input tokens and successful task-model requests did not decrease. This is not a claim that every performance target is solved.** This follows, without replacing, `mac-forms-latency-2026-11-20.en.md`.

## Findings and changes

- An OpenAI-compatible configuration pointing at Ollama cloud unnecessarily requested `/openapi.json` before `/api/show`. Known Ollama endpoints now use the Ollama capability source directly. Capability checks, cache expiry, and high effort remain intact. A necessary `/api/show` refresh still took about 2.4 seconds in one final round.
- The locked OpenAI SDK cancelled the response body after `[DONE]`, preventing connection reuse. Independent Windows and Mac reproductions used four connections for four SDK streams, versus one connection when responses were fully consumed. The existing compatibility loader now drains only authoritatively completed responses in the background, bounded by one second or 64 KiB. Early return, errors, and user cancellation retain cancellation behavior. No dependency version or node_modules file was changed. [openai-node issue 3050](https://github.com/openai/openai-node/issues/3050) informed the comparison; local reproductions and tests establish this implementation's behavior, not an assumed upstream fix.
- SDK-only changes still yielded zero reused connections across 16 real requests. The Harness adapter independently aborted its consumer in finally, including successful normal exhaustion. That redundant abort is now omitted only for successfully exhausted `openai-completions` streams; other paths retain it.
- Diagnostics now distinguish the completion sentinel, last content, finish, consumer backpressure, and body completion. A historical Chinese request lasted 28.272 seconds, including 26.338 seconds between its final tool arguments and block completion. Historical evidence cannot distinguish a late server sentinel from client cleanup. It does not establish that FORMS caused that delay. In the latest six rounds, maximum last-content-to-finish was 130 ms and maximum accumulated consumer wait was 40 ms.
- Tool descriptions explain that FORMS is built in and that the first observation after resume requires `window_title`. Skill guidance requests field and entity projections together after observing unsupported labels, and shorter final receipts. One final round still omitted entity projections and needed another observation. No guessed field bindings or automatic semantic decisions were added.

Actual local scoring is short: the two target controls in `cn-lean-1` took 3.83 and 2.27 ms. The significant overhead of adding FORMS is main-model mapping decisions, additional observations, and repeated context, rather than those milliseconds. Real recommendation values, control bindings, and native readbacks remain in the evidence.

## Matched comparison

Same Mac, Safari, fixture, Ollama `deepseek-v4.1-flash`, and `high` effort. Standard Chinese, English, and conversational Chinese prompts each ran twice per group. Every round began with empty target fields and identical existing billing email and notes. Ordinary rounds entered the running CodeBuddy through ACP and performed real native desktop actions, visually checked through RustDesk. The physical Esc and resume flows started from the visible Mac CodeBuddy chat.

| Metric, six rounds per group | Baseline base | Final lean |
| --- | ---: | ---: |
| Mean full ACP turn | 41.180 s | 17.000 s |
| Median full ACP turn | 40.181 s | 17.021 s |
| Standard Chinese mean | 39.581 s | 17.021 s |
| English mean | 40.181 s | 16.796 s |
| Conversational Chinese mean | 43.779 s | 17.183 s |
| Outside-turn wait mean / median | 2.117 / 0.652 s | 0.907 / 0.519 s |
| Input tokens, including cache reads | 578,195 | 585,580 |
| Uncached input tokens | 117,855 | 95,212 |
| Output tokens | 8,436 | 7,960 |
| Task request attempts / successful requests | 44 / 42 | 42 / 42 |
| Tool calls | 39 | 37 |
| Reused / sent connections, including titles | 2 / 48 | 36 / 48 |

Total input increased 1.3%, uncached input decreased 19.2%, and output decreased 5.6%. Cache proportions cannot be attributed solely to code, and no billing savings are inferred. Title requests are separately recorded in `verified.json`, outside the task token totals. All six final title tails were zero. Outside-turn wait is ACP elapsed time minus Harness turn/start-to-turn/end, including preparation and settlement; it excludes operator fixture setup and typing.

The baseline retains two approximately ten-second connection timeouts followed by successful retries, plus an approximately 32.5-second response-header wait. The full 58.7% mean reduction cannot be attributed to the fix. Intermediate fast/final/lean means were 18.575/20.055/17.000 seconds, showing model and network variability. More direct evidence: request setup totaled 19.496 seconds in the timeout-free fast group and 6.047 seconds in lean, alongside actual connection reuse.

All 26 normal rounds passed: base 6, fast 6, SDK-only 2, final 6, lean 6. Each correctly filled both targets, preserved billing and notes exactly, and submitted zero times. The final six achieved 12/12 target values. Two unequal setup runs with an unintended second Safari tab are retained separately and excluded from matched metrics. Real network stalls were not excluded.

## Protection and product checks

- Ambiguous identical email labels: only company changed; both existing emails remained; the reply identified the ambiguity.
- A modal appearing on focus: native writing was rejected; neither form nor modal text changed; only observation followed. Manual cleanup occurred after the turn ended.
- Native worker terminated after real company input but before its receipt: `DESKTOP_STOPPED`; no further desktop action that turn. Explicit same-session resume reobserved and wrote only the remaining email, without replaying company.
- Physical Esc, visible chat `b675dcf7-ecd6-485e-98db-1cbe7ac53b78`: stopped active control before writing; no input until a new explicit resume turn. Resume reobserved with `window_title`, wrote each target once, preserved the reference code, and cancelled the transient modal without typing into it. The earlier missing-window-title rejection did not recur.
- Extra visible-chat popup round `5c6ee73d-a109-473c-9ff4-0d26825adab9` completed correctly. Its Esc arrived after the final write, so it is not counted as takeover coverage.

Windows physical-key timestamps and Mac native timestamps differed by about a second. The verifier used three measured SSH clock bounds instead of assuming synchronized clocks. Disconnect coverage is native executor receipt loss, not all Wi-Fi, RustDesk, or sleep failures. This batch did not rerun the complete Preview PDF or CUA vision API performance matrix.

## Source identity and validation

Windows: `D:\CodeBuddy-v1`, `main@ccde4f8e512cdd4dd0bbf28c5ee07c0f0ca31ba3`. Mac: `/Users/erjinyi/Desktop/work/CodeBuddy-v1`, Git HEAD `732113504de3601ab087a609ce20827b814db2c2`, with synchronized dirty sources. Existing unrelated changes were preserved; no branch, commit, or push was made. Unrelated paths in the prior 2,477-file Windows inventory showed no drift. All 12 current files match byte-for-byte across machines; Mac HEAD alone does not identify the running source.

Files touched in this batch:

```text
runtime/providers.mjs
runtime/tests/providers.test.mjs
runtime/harness/computer-skill.mjs
runtime/harness/tool-discovery.mjs
runtime/harness/transport-observation.mjs
runtime/harness/test/transport-observation.test.mjs
runtime/harness/sdk-budget-contract.mjs
runtime/harness/sdk-budget/stream-completion-patch.mjs
runtime/harness/sdk-budget/adapter-patch.mjs
runtime/harness/test/stream-completion.test.mjs
runtime/harness/test/request-fit-integration.test.mjs
runtime/harness/skills/computer-use/SKILL.md
```

Several files contain earlier work; their entire Git diffs are not attributed to this batch. The existing `start-preview.sh` entry launched Mac runtime PID 56596 at `2026-11-20T01:37:50.483Z`. Source/current hash: `dac91d8d0dd737069adfb6543ba94dd1b42e5e5dc38d3542d67cbcb8377b661c`, restart not required. Separate skill hash: `18027a72927ef1e92de22db8f327e47f280cea02f72050e47bfff964095f0491`. Unchanged native helper hash: `fad15ef85ce0d3eda9d55834bff34ad3cacb233ebaf8ab52ba8cd692326dda29`. This is a development preview, not a new installer.

Executed `node --test` groups, all exit 0; existing Node 24.20.0 on Windows and 24.21.0 on Mac. Groups overlap and must not be added as unique cases:

```text
Windows: runtime/tests/providers.test.mjs runtime/harness/test/computer-skill.test.mjs runtime/harness/test/tool-discovery.test.mjs — 68/68
Windows: runtime/harness/test/request-fit-adapter.test.mjs runtime/harness/test/request-fit-llm.test.mjs runtime/harness/test/request-fit-integration.test.mjs runtime/harness/test/stream-completion.test.mjs runtime/harness/test/transport-observation.test.mjs — 128/128
Mac: runtime/harness/test/request-fit-adapter.test.mjs runtime/harness/test/request-fit-llm.test.mjs runtime/harness/test/request-fit-contract.test.mjs runtime/harness/test/request-fit-integration.test.mjs runtime/harness/test/model-response-validation.test.mjs runtime/harness/test/stream-completion.test.mjs runtime/tests/desktop-coordinator.test.mjs — 180/180
Windows and Mac: runtime/harness/test/computer-skill.test.mjs — 5/5 each after the final skill edit
```

The Mac provider/discovery/timing group additionally passed 71 and skipped one platform credential test. New regressions cover connection reuse, drain time/byte limits, early return, cancellation before/after completion, error streams, and four full Harness requests sharing a connection. `verify.py --final` checked 26 rounds; `verify-safety.py` checked four protection groups and the extra popup run. Source parity and scoped `git diff --check` passed. No Rust changes or new DMG were required.

Evidence on both machines: `.local/mac-forms-latency4-20261120`, including `verified.json`, `detail-summary.json`, `transport-summary.json`, `safety-verified.json`, `delivery-parity.json`, `final-identity.json`, `sessions/`, and test logs. The fixture window is closed and server PID 54456 is stopped. The candidate preview and local evidence remain. Remaining opportunities are occasional omitted entity projections, verbose final replies, and capability-refresh waits. No safety check, observation binding, or correctness requirement was weakened for speed.

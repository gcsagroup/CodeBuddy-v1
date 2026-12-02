# Startup, installer and execution efficiency improvements, 2026-12-01

Source: `D:\CodeBuddy-v1`, `main`, revision `77db4b63cb9bdef191d3ba9bb60142bf36373adb`, with existing dirty changes preserved. No worktree switch, commit, push or publication.

## Changes and evidence

- `scripts/installer/scope-page.iss` restores the outer wizard after the interactive child returns, allowing normal Inno navigation and exit. Before the fix, a successful child exited but its hidden parent remained on wpReady until the 10-second regression deadline. [Inno source](https://github.com/jrsoftware/issrc/blob/main/Projects/Src/Setup.WizardForm.pas) keeps that page for hidden windows before checking DisableReadyPage, matching the native 6.7.3 reproduction. Cancellation, retry, exit codes and silent paths remain intact. An intermediate hidden-button click attempt also failed and was removed.
- `ui/desktop/src/styles/main.css` uses Tailwind's [explicit source mechanism](https://tailwindcss.com/docs/detecting-classes-in-source-files#disabling-automatic-detection), `source(none)`, with HTML entry points and src files. Local transcripts, logs and fixtures no longer contribute classes. No toolchain changes or cache clearing.
- `runtime/harness/driver.mjs` shortens execution guidance and encourages combining deterministic local computation, writes and required assertions into one script. Destructive, interactive and approval-dependent steps remain separate; valid receipts are reused. No host intent gates or upstream Harness replacement.
- New `scripts/installer-exit.test.cjs` and `ui/desktop/scripts/renderer-style-sources.test.mjs` cover successful exit, failure followed by retry, executable release and stylesheet source boundaries.

After rechecking the user's original PIDs 1412/27304, their paths, start times, relationship and closed installation log, only the residual temporary installer was terminated. Its outer loader exited. Exclusive access to the Desktop executable changed from failure to success; the file remains and the installed application was not modified. This does not establish deletion of the WeChat-directory copy shown in the screenshot. See `installer-recovery.json`. Native outer-launcher tests use a harmless child, not a complete product installation or upgrade.

## Measurements

Automatic scanning processed 8609 files, including 7129 in `.local`, yielding 82223 candidates. Explicit sources processed 1169 files, zero local-evidence files, yielding 21374 candidates. Auto→explicit→explicit→auto took 9053 / 571 / 517 / 1396 ms. Disk-cache differences prevent claiming a fixed speedup factor.

Same isolated profile and official Electron development-preview entry, with no model calls:

| Seconds | Before 1 | Before 2 | After 1 | After 2 |
| --- | ---: | ---: | ---: | ---: |
| Startup to usable | 80.704 | 35.379 | 29.356 | 30.742 |
| First long-history open | 4.743 | 3.134 | 4.010 | 3.433 |
| Refresh | 4.731 | 4.419 | 4.465 | 3.879 |
| Reopen | 1.728 | 1.946 | 1.082 | 0.995 |

First-open latency did not improve in every round. Each variant has only two observations; the first baseline is an outlier, and unrelated work was not forcibly stopped. The entire difference cannot be attributed to code. Development startup and installed-app startup are separate metrics.

## Validation status

Evidence is under `.local/optimization-20261201/`; exact commands appear in the [Simplified Chinese report](optimization-2026-12-01.zh-CN.md). Installer/style checks passed 11 tests, exit 0; the added retry scenario subsequently passed its focused rerun, exit 0. Harness driver, native session release and deletion passed 32 tests, exit 0. Both ACP dry runs exited 0 against a local fake model; they do not measure real token savings.

Two desktop rounds per variant exited 0. A separate real Electron interaction reached 100 unique tool records, opened a receipt and collapsed/reopened the group, with no page errors; the preview exited normally with code 0. Scoped diff checks passed. The earlier 60-cycle test showed no continued listener growth; this batch does not change that listener implementation and reuses its valid evidence. Multi-day leak freedom remains unproven.

## Real-model comparison: all four tasks completed

After finalizing the guidance text, `node --test runtime/harness/test/driver.test.mjs` was rerun: 19 passed, exit 0; see `driver-final.log/.exit`.

The actual ACP/main-agent configuration used `deepseek-v4.1-flash:1017`, max effort and a 32000 output limit. Only this batch's guidance changed between variants, from 489 to 439 bytes; the baseline is not an entire historical revision. All four output checks passed, exit 0, without retries. The authorized allowance is exhausted. None of the original 600 benchmark attempts was rerun. Evidence: `comparison.json`, `model-run-exits.json`, and isolated receipts under `live/`.

| Task | Before→after time (s) | Before→after total tokens | Main requests | Tool calls |
| --- | ---: | ---: | ---: | ---: |
| JSON aggregation | 11.076→13.691 | 27218→28536 | 4→4 | 3→3 |
| Code repair | 26.365→15.642 | 50858→43785 | 7→6 | 6→5 |

Total tokens include input and output from the auxiliary title request; main-request counts exclude it. Combined tokens fell 7.4% and elapsed time fell 21.7%, but JSON regressed: time rose 23.6% and tokens rose 4.8%. One pair per task, differing cache hits, service latency and model sampling do not establish stable gains.

The JSON candidate generated a longer computation/write script and still verified separately. Code repair removed an unnecessary directory query but its final readback still repeated Node checks. Redundant verification has not been eliminated. These examples do not justify task-specific string exceptions or forcing model termination from successful receipts. Both fixtures inherit repository rules from their `.local` location; results do not generalize to all user workspaces.

## Local build and packaged-application acceptance

`node scripts/build-harness-windows.cjs --installer=inno` exited 0 using existing Node 24.20.0, Inno and the verified Electron cache. No dependencies were installed or downloaded. The build includes the existing dirty workspace, not only this batch's five files.

- Installer: `ui/desktop/out/make/inno.windows/x64/build-2UuI4N/CodeBuddy-Setup.exe`, 305340477 bytes, still version 1.43.21; identify this build by its hash.
- Installer SHA256: `2e14853bc47d6458b2f7e87f6e9c522b686df0346bd8411d746f8b29a0e880f2`.
- app.asar SHA256: `2f587089d051469909914d0dacf34ea88e177aad04716dd90a8cb5ae0fbf4358`.
- Source digest: `5d2f01e64b81399916d0346aebed97b88580c0ffb0eb06c68b40cd839f61e63a`; selected runtime files were individually hash-checked against current source.

The actual packaged CodeBuddy.exe ran against an isolated profile with 2514 historical messages, without model calls:

| Metric (seconds) | Round 1 | Round 2 |
| --- | ---: | ---: |
| Startup to visible History entry | 5.086 | 4.070 |
| First long-session open | 3.763 | 3.239 |
| Reopen | 0.539 | 0.413 |
| Refresh restoration | 3.904 | 3.419 |

There is no matching old-installer baseline, so these figures cannot establish a packaged-app speedup or be divided by development startup times. Each round included 12 additional reopens with no page errors or listener warnings. Post-GC heap after first open and at the end was 55344664→56566136 and 55348308→56492804 bytes. This short observation with a small increase cannot prove multi-day leak freedom. Evidence: `packaged/packaged-acceptance.json`, screenshots and logs; script exit 0.

The two scripts' `window.close()` calls triggered expected tray retention, hence `gracefulExit:false`; cleanup terminated only their own PID trees. Those fields are not normal-exit passes. A separate actual native File→Quit interaction closed the window and exited 0, with no remaining packaged-app processes from this test; see `quit-result.json`. Close-to-tray behavior was not changed.

No real installation directory was overwritten and no full installation, upgrade or uninstall was executed. Source fixes, relevant regressions, the build and isolated packaged-app acceptance are complete. JSON efficiency, reliable elimination of redundant checks, full installer lifecycle acceptance and multi-day memory stability remain incomplete. Nothing was committed, pushed or published. Test applications are closed; evidence is retained for review.

## Same-day follow-up: second source batch, not packaged

The installer above predates these changes. The same main/revision and existing dirty worktree are retained. Evidence: `.local/optimization-followup-20261201/`, with hashes in `source-identity.json`.

The JSON task's second script was necessary validation: the first script contained no assertions. Removing it would sacrifice coverage. Excess complexity came from manual StringBuilder serialization and unrequested key ordering. Replaying that original script with category names containing quotes, backslashes, Chinese text and newlines produced invalid JSON despite a successful process exit. A diagnostic using the existing ConvertTo-Json serializer and round-trip assertions passed. This is an offline edge-case reproduction, not a new model success. Code repair did repeat Node checks of unchanged code after adding only proof.txt; checking that new file is not necessarily redundant. No forced host validation loop was found; existing regressions confirm no secondary reviewer or review-driven retries.

Changed `runtime/harness/profile.mjs`, `driver.mjs`, `tool-discovery.mjs`, and `test/tool-discovery.test.mjs`. Browser workflow instructions now accompany the visible browser_control schema; auxiliary-vision guidance joins the existing desktop-receipt section. General consent/refusal rules and the unavailable-tool question path remain. Guidance favors direct tools, short commands and existing serializers; a report file does not invalidate tests of unchanged code. Filename candidates no longer instruct a mandatory preliminary read. Permission ownership, wire contracts, the native execution loop and completion controls are unchanged.

`node --test runtime/harness/test/tool-discovery.test.mjs runtime/harness/test/driver.test.mjs runtime/tests/agent-profile-harness.test.mjs`: 42 passed, exit 0. `node --test runtime/harness/test/mcp-vision.test.mjs`: 9 passed, exit 0. Before/after ACP/main-agent runs with a local scripted model executed read→write→pwsh, passed output checks and exited 0, with four main requests each. System text fell by 445 UTF-8 bytes per request (4130→3685 initially, 4406→3961 later); complete requests fell 435–437 bytes, including slight path-length differences. These are not measured token or task-latency savings and do not demonstrate fewer model-selected steps. Edge-case reproduction and scoped diff checks passed; previous evidence was not overwritten.

Second-batch implementation and automated checks are complete. Real-model effectiveness, product model E2E and a new installer remain unverified. Earlier model allowance is exhausted; authorization for one JSON pair, two calls to the original model, has been requested separately and will not be inferred from elapsed time. Full installation/upgrade and multi-day stability also remain unverified.

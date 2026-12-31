# Agency Agents integration in CodeBuddy: implementation and acceptance plan

[简体中文](./agency-agents-integration-plan.zh-CN.md) · [繁體中文](./agency-agents-integration-plan.zh-TW.md)

Reference baseline: `D:\CodeBuddy-v1`, `codex/integrate-agent-library-20261204`, `ef7ffb13a`. This document defines the proposed work and acceptance criteria. All stages are pending. Capture the actual source and environment when implementation starts.

The pilot improves independent QA in CodeBuddy. It distinguishes evidence for appearance, behavior, and persistence, catches tests that pass despite broken behavior, and reduces redundant verification of the same revision. Additional roles and team templates come later. The pilot uses CodeBuddy's existing profiles, team positions, models, permissions, and native verification records.

| Stage | Deliverable | Criteria for proceeding |
| --- | --- | --- |
| 0. Freeze the baseline | Comparison contract, environment manifest, independent verifier, passing and failing fixtures | Conditions are repeatable and the verifier distinguishes correct and broken artifacts |
| 1. Adapt the QA method | Short instructions, optional guide, and source record | Instructions distinguish evidence types and work across project layouts |
| 2. Integrate and test | Selectable QA candidate and regression results | Correct role adoption, permissions, revision binding, and verification records |
| 3. Run the real comparison | Desktop evidence, paired raw data, and a comparison report | Independent quality, time, token, and duplicate verification criteria met |
| 4. Expand roles (optional) | Verified specialist roles or team templates | Each added role has distinct value and passes its own checks |
| 5. Deliver and verify rollback | Candidate identity, three-language records, and rollback notes | Evidence can be reviewed and rollback reproduced, with delivery within authorization |

## Stage 0: Freeze the baseline and independent acceptance contract

**Work.** Choose a new, small but complete project, such as an equipment loan log with create, check out, return, reject out-of-stock loans, and retrieve records after restart. Fix the same Chinese task, empty starting directories, role assignments, model IDs and providers, permissions, reasoning and output budgets, CodeBuddy build, run order, and cutoff. A uses existing QA and B changes only the QA method. Write the common verifier and browser steps in advance. Record the run order, measurement rules, and hashes. Confirm preview, model, and test resource availability.

**Pass when.** Known-good fixtures pass and faults fail the intended checks. Cover data loss after restart, loans accepted with insufficient stock, and a test treating its actual response as the expected value. Use an actual product mutation and execute the test suite to check the last case. Verify both the visible browser interaction and its saved outcome. Freeze one verifier for both variants. Material verifier changes require an explicit contract revision and rerunning affected checks on both variants.

**If it fails.** Repair the verifier or fixture and rerun all controls. If the designated model or supported launcher is unavailable, record the blocker and continue independent offline work using the original model choice.

## Stage 1: Adapt the QA method

**Work.** Adapt Evidence Collector's rule of matching evidence to claims. Retain independent assertions, real user flows, failure reproduction, cleanup, and retesting. Put essential rules in the short standing instructions and examples in an optional guide. Screenshots show visible state. Assertions, API results, or a post-restart query establish behavior. Independent reviewers confirm requirements, artifact revision, and the checks run before recording their verdict. Reuse current evidence that already covers the affected scope.

**Pass when.** The same instructions give checkable conclusions and missing checks for each case: a screenshot without submission, passing tests that miss a negative control, a new artifact invalidating an old record, and an unavailable tool. The instructions work without a fixed framework, port, command, browser, or connection. Record both prompt lengths. The candidate's standing instructions must be no longer than the existing QA instructions. Record the fixed upstream commit, files, adaptations, MIT license, and copyright notice.

**If it fails.** Remove irrelevant mandatory steps, then rerun the failed and adjacent cases. Report unavailable capabilities. The host governs permissions and acceptance.

## Stage 2: Integrate through existing team positions and run regressions

**Work.** Build the candidate through existing custom profiles and teams. If it ships after stage 3, use the existing preset and provenance layout. Verify that the actual QA member receives the candidate instructions. If the member scope cannot load the optional guide as a Skill, use concise instructions that already reach the member for this pilot.

**Pass when.** The candidate QA position receives the intended instructions. Switching back affects new conversations while old conversations retain their adopted revision on cold recovery. An independent member runs the checks and records `team_task_verify` on the exact revision before the lead uses `team_task_accept`. Reject self-review, missing records, wrong tasks, stale revisions, and process-only records. An artifact change invalidates previous evidence and requires a fresh review after retesting. Team collaboration follows the user's selection and retains the configured models and tool permissions. Verify owned test resource cleanup after success, failure, and timeout. Run applicable backend targets. If the UI changes, run component tests and then exercise the corresponding browser interaction. Record commands, exit codes, and raw output.

**If it fails.** Trace the failed assertion to configuration adoption, permissions, or evidence revision. Verify the minimal reproduction first, then affected regressions and negative controls. Propose core ownership or permission protocol changes separately.

## Stage 3: Real desktop acceptance and paired comparison

**Work.** Start the candidate through `start-preview.ps1` and confirm the build source and test data directory. Run A and B through real product conversations with the same independent verifier and browser steps. Pre-register at least three pairs for the pilot in `A→B / B→A / A→B` order, using fresh directories. Retain all requests, retries, failures, and interventions. The operator must not repair either generated deliverable. If an external fault invalidates a pair, preserve the original and rerun both sides.

| Metric | Pass condition |
| --- | --- |
| Common independent acceptance | Every valid B run reaches native completion and passes every common check. Exercise create, check out and return, invalid operations, and retrieval after restart in a real browser. No human artifact fixes or automatic model substitution. |
| Review and negative controls | B detects injected defects and rejects stale or mismatched evidence. After repair, a non-author verifies the exact task and revision. |
| Measurable improvement | B finds at least one additional reproducible omission or eliminates at least one logged full rerun that added no coverage in the registered cases. Report both measures separately. False positives and missed checks must not increase. |
| Time and tokens | Both medians of complete pair B/A ratios must be at most `1.05`: total tokens and elapsed time from first actual model request to native completion. Publish each raw value, cached and uncached input, output, requests, and retries. Incomplete coverage leaves the comparison pending. |
| Cleanup and recovery | Record release of owned resources after success, failure, and timeout. Keep raw tool errors and their recovery status. An unrecovered blocking error fails the run. |

Confirm thresholds before the runs begin. Timing and token comparisons require both sides to reach native completion with full measurements. Show every run. A pair can be invalidated only by a verified external fault unrelated to both variants. Model delivery failures, timeouts, product defects, and missing measurements caused by the candidate count as failures. Leave the performance decision pending with fewer than three complete pairs and still report any quality failures. Report costs separately when pricing or actual billing can be verified. Treat the pilot as an initial decision sample.

**If it fails.** Preserve the failing path and evidence for quality issues. For cost regressions, locate additional requests, standing instructions, waiting context, or repeated reviews. Fix the cause, rerun the failed path and relevant regressions, then repeat the final pairs once the candidate is stable.

## Stage 4: Expand roles when justified

**Work.** After the pilot passes, select either API contract testing or performance benchmarking based on user demand. Use the existing role library and team editor, with short summaries, source attribution, editable copies, and members who join as needed.

**Pass when.** Each added role provides a distinct verifiable output, such as a reproducible performance baseline or an API compatibility report. It can be found, selected, and dropped in the existing role library. Existing conversations retain their original configuration and unrelated tasks incur no extra delegation. Repeat the applicable stage 2 and 3 checks for each role.

**If it fails.** Narrow responsibilities or consolidate with an existing role before retesting. If an extra role brings no distinct value, end the expansion and deliver the QA pilot on its own.

## Stage 5: Package evidence, deliver, and verify rollback

**Work.** Record source revision, working tree status, build provenance, changes, actual commands and exit codes, measurements, interventions, unverified areas, and release status in three languages. Keep raw artifacts in an isolated folder without credentials. Rehearse returning to baseline QA in an isolated profile. Follow the repository authorization rules for merges, pushes, installers, and releases.

**Pass when.** The records identify one candidate revision and allow another person to replay common acceptance and locate the failure, repair, and retest evidence. After rollback, new conversations adopt baseline QA and historical verification records retain their original meaning. Record pass, pending, or blocked for every item.

## Repair and retest loop for every stage

1. Reproduce the failure and record the smallest input, version, actual result, failed assertion, and defect ID.
2. Fix the responsible component while preserving the acceptance contract. The author self-tests, then a non-author reviews the evidence.
3. Rerun the failed case and matching negative control first, then the affected regressions. A repeated failure calls for a new diagnosis supported by evidence.
4. Accept a stage only when every required criterion has current evidence. Reopen the relevant earlier stage if later findings invalidate it.
5. Record unavailable models, authorization, or external dependencies as blockers. Continue independent work and resume from the failed item when the blocker clears.

Each acceptance record includes its stage, case ID, A/B label, source or artifact revision, expectation, outcome, command or action, exit code, evidence location, defect ID, retest outcome, independent reviewer, and verdict.

References: [Agency Agents](https://github.com/msitarzewski/agency-agents), [pinned Evidence Collector](https://github.com/msitarzewski/agency-agents/blob/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1/testing/testing-evidence-collector.md), [MIT license](https://github.com/msitarzewski/agency-agents/blob/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1/LICENSE), [CodeBuddy role library](./unified-agent-library.zh-CN.md), and [existing preset provenance](../runtime/harness/skills/agent-presets/README.md).

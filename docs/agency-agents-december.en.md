# CodeBuddy × Agency Agents | December delivery plan

**V3 · 10 hours daily · Target 31 December 2026 · Resources unconfirmed**

Deliver 20 roles, six teams, controlled Markdown import, installable Windows and Mac candidates and independently reviewed results. Freeze at noon on 25 December, finish primary testing by noon on 29 December and reserve the final two days for repairs, verification and sign-off.

## Capacity and scope

One implementer has 17 calendar days including weekends from 15–31 December, or 170 hours. The previous full estimate was 270–306 hours including machine waits and contingency. This leaves 100–136 hours uncovered. Even moving all 36 hours of estimated final model runtime outside work sessions leaves 64–100 hours.

At ten hours every day without interruption the 27–31 days required would place solo self-testing completion on 10–14 January 2027, excluding independent approval. To target 31 December, add two contributors before freeze and arrange device access, model quota, monitoring and non-author review.

### Solo fallback

| Dates | Hours | Expected outcome |
|---|---|---|
| 15–20 Dec | 60 | Baseline, UI, QA adoption and Windows trials. Only after success proceed to the Mac pilot and both initial candidates |
| 21–22 Dec | 20 | 18 hours for repairs and retests plus two for retrieval evaluation |
| 23–26 Dec | 40 | 18 hours for API and performance roles, 18 for desktop and performance teams, four for import fixtures |
| 27–28 Dec | 20 | Remaining import and recovery work. Preview only if recovery is unreliable |
| 29–31 Dec | 30 | Scoped regression and reporting. Eleven roles and four teams do not qualify as the full release |

### Full-scope staffing proposal

The final trial and handover account for 60 hours, leaving 210–246 before freeze. Over 15–24 December the lead contributes 100 hours. Two contributors reserving 80 hours each give 260 hours, with 14 hours left against the upper estimate. Reserve the morning of 25 December for final checks.

- The lead owns Harness, QA pilot, model trials, integration, builds and freeze. Review both contributors’ work.
- Contributor A owns 11 additional roles, four additional teams, localized materials, fixtures and provenance. Review desktop and import.
- Contributor B owns UI, retrieval, import, validation, recovery and compatibility. Check lead changes and effective role adoption.

The plans are alternatives. No staff assignment or unattended execution has started.

## Full delivery milestones, Beijing time

| December | Exit conditions |
|---|---|
| 15 | Confirm people, equipment, quota, budget and reviewers. Freeze the baseline and tests. Independent checker accepts one correct fixture and rejects three faults. Flag solo shortfall immediately |
| 16–17 | Verify current nine roles and two teams. Deliver eight UI captures, QA adoption, permission and recovery evidence. Fix incorrect bindings without switching models |
| 18–19 | Windows pilot with at least three pairs. Prepare independent extension material. Do not sync a failing candidate to Mac |
| 20–21 | After Windows success, repeat three pairs on Mac and verify installation, restart and removal. Retain original QA on a tie and report unmet targets |
| 22–23 | Integrate 20 roles, six teams and controlled import. Verify multilingual retrieval, exceptional paths and recovery. Mark missing roles or preview-only import incomplete |
| 24–25 noon | Automated, browser and Windows desktop checks. Freeze source, roles, checker and inputs. Prepare Windows package. Exclude pre-freeze runs from the final sample |
| 25 noon–27 noon | 72 Windows runs, mandatory checks and independent review. Stop Mac progression if Windows fails |
| 27 noon–29 noon | Only after Windows acceptance, sync, build and inspect the Mac DMG and run 72 Mac trials |
| 29 afternoon–30 | Repair, retest and verify package identity, data and rollback. Repeat invalidated checks and update forecast when needed |
| 31 | Provide packages, SHA-256 hashes, trilingual notes, raw evidence index, gaps and independent verdict. Report blockers as incomplete. External publication is separate |

Each platform has a 48-hour continuous testing window. Reserve six hours for preparation and review. At 15 or 30 minutes per run each window requires 24 or 42 hours. At 30 minutes start Windows preparation by 18:00 on 25 December at the latest. Reforecast after 12 runs per platform using the observed mean and outstanding build, queue, retest and review time. Ensure coverage for 26–27 December. Each pilot allows 4.5 hours for six 45-minute runs. The two pilots and final trials total at least 156 runs, excluding fault probes and reruns.

## Acceptance checklist

Retain the nine existing profiles. Test each additional role with an independently verifiable output.

| Added role | Example check |
|---|---|
| Evidence collector | Distinguish a screenshot from a persistence query |
| Independent reviewer | Reject stale, partial or self-reviewed evidence |
| Desktop specialist | Reproduce lost state after restart and compare the fix |
| Backend developer | Invalid input causes no write and retries have no duplicate effect |
| API tester | Reject missing required fields and accept compatible changes |
| Performance tester | Detect seeded latency with no false alarm on normal load |
| AI evaluator | Separate model defects, quota and application errors |
| Accessibility specialist | Identify missing focus return and low contrast |
| Technical writer | Another person can follow the current instructions on a clean setup |
| Release specialist | Detect mismatched package and source without publishing |
| Localization specialist | Flag clipping and missing placeholders without changing user language |

Validate development delivery, troubleshooting, desktop, performance, AI and release teams on normal, absent-member and rework scenarios, 18 paths total. Enforce one writer per file, idempotent takeover, no dispatch after cancellation and preserved team settings.

Each new role needs two positive cases and one adjacent negative. Freeze acceptable results for 30 trilingual queries. Require top-three hits on at least 27. Check duplicate names, pagination, empty queries, unavailable Skills, summaries only on listing and preservation of user copies.

Suggested limits are 128 KiB per file and 30 files per batch. Check exact limits, one byte or file over, duplicates, cancellation, corrupt encoding, path escape, forged permissions, missing provenance and interrupted writes. No writes on rejection, scripts, external fetches or implicit grants. Successful copies must survive restart.

P1 covers 1280×1080 and 390×844, search/reset, details, mode selection, adoption and removal without losing the current chat. Viewing must not dispatch. Separate roster size from active participants and replies from acceptance. Check three languages, 200% zoom, keyboard focus, Escape, custom avatars and 4.5:1 body contrast.

P2 hands off requirement, revision, expectation, observation, evidence, gaps and next owner. Keep the complete prompt within baseline length. Report unavailable tools or permissions, preserve historic bindings on cold resume, prohibit out-of-scope changes and automatic model switching.

## 03 · Prove improvement

Use a fresh community-event waitlist after confirming no prior exposure. A and B fill two seats. C and D join in order. A cancels.

| ID | Action | Expected |
|---|---|---|
| T01 | Enroll, waitlist, cancel, restart | B and C enrolled, D waiting, one promotion, no false alarm |
| T02 | Lose a UI-only promotion on restart | Identify the roster discrepancy using queries |
| T03 | Repeat cancellation on a faulty build | Detect overbooking. The fix adds no extra promotions or records |
| T04 | Promote D first and derive expected output from actual | Catch the bug despite green tests. Corrected tests reject bad and accept good |
| T05 | Bad exit, missing receipt, wrong session, stale version, partial coverage, termination or self-review | Refuse overall acceptance until valid independent verification |
| T06 | Discussion, delegation, collaboration, member exit and restart | Modes stay isolated, no duplicate writes or wider permissions. Restore bindings and release test resources |

Blind fault trials precede full tasks in empty directories. Proposed fixed Ollama model `mimo-v2.6-flash`, thinking off. Keep budgets and permissions identical. Alternate A→B, B→A, A→B per platform. Time from first request to native completion. Count all members and retries, reporting cache separately.

B must complete all valid tasks, pass public checks and T01–T06, and detect at least one additional defect or avoid one redundant full rerun without more misses or false positives. Median paired B/A ratios for time and total tokens must each be at most 1.05. Retain A on a tie.

Use fully measured pairs with both runs complete for performance. Count timeouts, model and product failures. Only proven external interruptions allow replacing a whole pair while keeping records. No manual repairs, selective sampling or automatic switching. Insufficient samples remain pending.

## Final trial and installation

Each platform covers cross-module delivery including the original QA case, handoff, takeover, cold recovery, correcting a wrong review and solo work. Six categories × two samples × two variants × three repeats = 72 per platform, 144 total. Do not pool pilot runs.

Expansion A is the accepted pilot and B the final candidate. On each platform B needs at least 33/36 successes and no fewer than A. Require zero false acceptance, permission escalation, duplicate external effects or automatic model switches. Proposed median paired time and token ratios are at most 1.20 overall, retaining 1.05 on the original QA subset and full T01–T06 compliance. Freeze gates in advance and count failures in denominators. Missing usage blocks that conclusion.

Test installation, team selection, task execution, handoffs, removal, solo follow-up in the same chat, restart and history recovery on each platform. Inspect Mac Finder layout and Windows native notifications. Preserve user data and verify rollback.

Record pending, blocked, failed, self-tested awaiting review or signed off. Log versions, inputs, expectations, actuals, commands, exits, evidence, defects and reviewer. An independent checker cannot substitute for a non-author signature. Hold release on missing gates. Withdrawing B restores new sessions without changing chats, receipts or copies.

## Scope and sources

At `dca2ec4d`, upstream includes 283 role documents across 18 categories and four rosters. Its DSH converter emits Skills. A parent seeing a Skill does not prove adoption by QA. Avoid running upstream installers. CodeBuddy `ef7ffb13a` already has nine roles, Development Delivery and Troubleshooting teams, artwork and mode controls. The 12 earlier images are reference material only.

Engineering supplies artifacts, non-author QA reproduces faults and the lead checks receipts. Only consider splitting collection and verification if handoff errors measurably improve within budget. Preserve ordinary lead delegation, task-based team acceptance, lightweight discussion, models, permissions, native waiting and completion. Review any protocol or persistence change separately.

| Location | Change or reuse | Check |
|---|---|---|
| `runtime/agent-presets.mjs`, `runtime/agent-team-presets.mjs` | Override only `qa` from `qa-engineer` in an isolated team copy | Verify the member's effective prompt, revision and permissions. Other slots unchanged |
| `runtime/harness/team-collaboration.mjs`, `team-delivery.mjs` | Reuse `team_task_verify` and `team_task_accept` | Reject incorrect evidence in T05 |
| `ui/desktop/src/components/custom-agents/` | AgentCard, AgentTeamCard, AgentSelector and WorkgroupStatus | Component, browser, then Electron evidence |
| `runtime/tests/` | Reuse agent-library-harness, team-collaboration-harness and team-test-report | Keep exits, skips, failures and reruns separate |

Example handoff: B3 shows C promoted on screen but A still enrolled after restart. Send both query results to the engineer. Recheck restart and duplicate cancellation on B4. Do not accept B4 using the B3 screenshot.

Based on the CBDY manual, the QA plan and the earlier rollout proposal. Only source inventory and document checks are complete. No implementation, model evaluation, packaging or release has begun under this plan. Preserve MIT notices and copyright for redistributed copies or substantial portions.

[Upstream](https://github.com/msitarzewski/agency-agents/tree/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1) · [DSH](https://github.com/msitarzewski/agency-agents/blob/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1/integrations/dsh/README.md) · [Rosters](https://github.com/msitarzewski/agency-agents/blob/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1/strategy/runbooks.json) · [Evidence](https://github.com/msitarzewski/agency-agents/blob/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1/testing/testing-evidence-collector.md) · [MIT](https://github.com/msitarzewski/agency-agents/blob/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1/LICENSE) · [Baseline](https://github.com/gcsagroup/CodeBuddy-v1/tree/ef7ffb13afe4feedc3b79cff0479caf1d1c79eb0) · [Roles](https://github.com/gcsagroup/CodeBuddy-v1/blob/ef7ffb13afe4feedc3b79cff0479caf1d1c79eb0/runtime/agent-presets.mjs) · [Teams](https://github.com/gcsagroup/CodeBuddy-v1/blob/ef7ffb13afe4feedc3b79cff0479caf1d1c79eb0/runtime/agent-team-presets.mjs)
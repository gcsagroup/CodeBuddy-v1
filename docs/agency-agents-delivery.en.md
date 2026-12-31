# CodeBuddy × Agency Agents delivery plan

**Single implementer · Review draft V2 · 14 December 2026**

Assuming a 15 December start, the first demonstration is due on 18 December, Windows findings on 23 December and the first two-platform candidate on 28 December. Reserve through 31 December for rework. If the pilot passes, the expanded candidate is forecast for 29 January 2027.

| Date and project day | Deliverable | Decision |
|---|---|---|
| 18 Dec · D4 | Trial QA configuration, UI review and member adoption evidence | Demonstrate one fault, without drawing a general conclusion |
| 23 Dec · D7 | Three or more Windows pairs, failures, time and tokens | Proceed to Mac only after a measurable benefit within budget |
| 28 Dec · D10 | Same-source Windows and Mac packages, checks and rollback records | Deliver only after separate platform passes. Otherwise provide the defect list |
| 31 Dec · D13 | Three days reserved for repair, retesting and review delays | Re-estimate if substantial defects remain |
| 29 Jan · D33 | Target 11 roles, 4 teams, local import and two-platform evaluation | With three more contingency days, target 3 February |

Plan six hours per weekday from 15 December 2026, excluding 1 January 2027. Company holiday adjustments are excluded. Allow 60 hours for the pilot, 18 for contingency and 120 more for expansion, totaling 198 hours. One implementer handles design, development, testing, records and repair sequentially. Scheduling assumes continued work sessions, model quota and access to both machines. No background implementation has started. Until a non-author reviews the evidence, the most advanced status is “self-tested, awaiting independent sign-off.”

## 01 · Scope

Require QA to distinguish appearance, actual behavior and persistence. Reuse still-valid evidence and identify missing coverage.

| Input | Keep | Adjustment |
|---|---|---|
| CBDY development and acceptance manual | UI, handoffs, retrieval, import, recovery and wider comparisons | Verify work already present. Treat 20 roles and 6 teams as a conditional ceiling |
| QA implementation plan | Independent checker, seeded faults, matched trials and stale evidence | Change a single QA slot. Avoid the previously tested equipment lending domain |
| Previous rollout plan | Harness, curated role methods, provenance and rollback | Single-person calendar with separate waiting, repair and review allowances |

At `dca2ec4d`, upstream includes 283 role documents across 18 categories and four rosters. Its DSH converter emits Skills. A parent seeing a Skill does not prove adoption by QA. Avoid running upstream installers. CodeBuddy `ef7ffb13a` already has nine roles, Development Delivery and Troubleshooting teams, artwork and mode controls. The 12 earlier images are reference material only.

Engineering supplies artifacts, non-author QA reproduces faults and the lead checks receipts. Only consider splitting collection and verification if handoff errors measurably improve within budget. Preserve ordinary lead delegation, task-based team acceptance, lightweight discussion, models, permissions, native waiting and completion. Review any protocol or persistence change separately.

| Location | Change or reuse | Check |
|---|---|---|
| `runtime/agent-presets.mjs`, `runtime/agent-team-presets.mjs` | Override only `qa` from `qa-engineer` in an isolated team copy | Verify the member's effective prompt, revision and permissions. Other slots unchanged |
| `runtime/harness/team-collaboration.mjs`, `team-delivery.mjs` | Reuse `team_task_verify` and `team_task_accept` | Reject incorrect evidence in T05 |
| `ui/desktop/src/components/custom-agents/` | AgentCard, AgentTeamCard, AgentSelector and WorkgroupStatus | Component, browser, then Electron evidence |
| `runtime/tests/` | Reuse agent-library-harness, team-collaboration-harness and team-test-report | Keep exits, skips, failures and reruns separate |

Example handoff: B3 shows C promoted on screen but A still enrolled after restart. Send both query results to the engineer. Recheck restart and duplicate cancellation on B4. Do not accept B4 using the B3 screenshot.

## 02 · Pilot

Batch related changes before testing. Preserve failures and rerun affected checks when evidence expires.

| Stage | Hours | Deliverable and gate |
|---|---|---|
| P0 · 15 Dec | 6 | Freeze environment, version, model and task. Accept the correct fixture and reject three faulty ones at their intended assertions |
| P1 · 16 Dec | 6 | Eight current captures and action records for two pages, two sizes and both themes. Repair adoption blockers |
| P2 · 17–18 Dec | 12 | A retains QA, B changes only its prompt. Supply the diff, member evidence, handoff and permission tests. Removing B restores A for new sessions |
| P3 · 21–23 Dec | 18 | Regression checks, blinded faults and six or more Windows runs, including failure records and native receipts |
| P4 · 24–28 Dec | 18 | After Windows passes, sync Mac. Install both, select, execute, verify, restart and revert. Run three separate Mac pairs |
| Reserve · 29–31 Dec | 18 | Outside the 60 base hours. Repair, retest and await review. Update the forecast if blocked |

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

## 04 · Expansion

Conditional on the pilot. Start 4 January 2027 and shift dates for pilot delays beyond contingency.

| Stage | Hours | Deliverable and gate |
|---|---|---|
| E1 · 4–6 Jan | 18 | API and performance testing roles with localized metadata, boundaries and provenance. Detect missing required fields and seeded latency while passing compatible and normal controls |
| E2 · 7–11 Jan | 18 | Desktop and performance teams deliver restart evidence and comparable measurements. All four teams handle normal, absent-member and rework cases, one writer per file, no duplicate effects or post-cancel dispatch |
| E3 · 12–15 Jan | 24 | Preview user-selected local Markdown differences and save validated copies. Ship preview only if recovery cannot be guaranteed and mark import incomplete |
| E4 · 18–27 Jan | 48 | Final candidate, Windows then Mac, 144 planned trials. Reopen the affected stage on failure |
| E5 · 28–29 Jan | 12 | Verify package identity, installation, rollback and evidence. Rebuild and retest changed inputs |

Each new role needs two positive cases and one adjacent negative. Freeze acceptable results for 30 trilingual queries. Require top-three hits on at least 27. Check duplicate names, pagination, empty queries, unavailable Skills, summaries only on listing and preservation of user copies.

Suggested limits are 128 KiB per file and 30 files per batch. Check exact limits, one byte or file over, duplicates, cancellation, corrupt encoding, path escape, forged permissions, missing provenance and interrupted writes. No writes on rejection, scripts, external fetches or implicit grants. Successful copies must survive restart.

For the 20-role, six-team ceiling, add 12–18 workdays before E4 for up to nine further roles covering evidence, independent review, desktop, backend, AI evaluation, accessibility, documentation, releases and localization, plus AI application and release teams. Total 45–51 project days, roughly mid to late February 2027 before holidays and review delays. Keep only demonstrated additions.

## 05 · Trial budget and release

Each platform covers cross-module delivery including the original QA case, handoff, takeover, cold recovery, correcting a wrong review and solo work. Six categories × two samples × two variants × three repeats = 72 per platform, 144 total. Do not pool pilot runs.

| Mean run | Runtime | With 12 hours of setup and review |
|---|---|---|
| 10 min | 24 h | 36 h, 12 h spare |
| 15 min | 36 h | 48 h, eight workdays |
| 30 min | 72 h | 84 h, six additional days, shifting 29 January to 8 February before company holiday adjustments |

These are scenarios. Allow 4.5 hours for six 45-minute pilot tasks per platform. Expansion mixes bounded and integrated tasks. Reforecast after 12 runs using the observed mean, adding quota delays and retests separately. Keep sample sizes intact.

Expansion A is the accepted pilot and B the final candidate. On each platform B needs at least 33/36 successes and no fewer than A. Require zero false acceptance, permission escalation, duplicate external effects or automatic model switches. Proposed median paired time and token ratios are at most 1.20 overall, retaining 1.05 on the original QA subset and full T01–T06 compliance. Freeze gates in advance and count failures in denominators. Missing usage blocks that conclusion.

Record pending, blocked, failed, self-tested awaiting review or signed off. Log versions, inputs, expectations, actuals, commands, exits, evidence, defects and reviewer. An independent checker cannot substitute for a non-author signature. Hold release on missing gates. Withdrawing B restores new sessions without changing chats, receipts or copies.

Based on the CBDY manual, the QA plan and the earlier rollout proposal. Only source inventory and document checks are complete. No implementation, model evaluation, packaging or release has begun under this plan. Preserve MIT notices and copyright for redistributed copies or substantial portions.

[Upstream](https://github.com/msitarzewski/agency-agents/tree/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1) · [DSH](https://github.com/msitarzewski/agency-agents/blob/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1/integrations/dsh/README.md) · [Rosters](https://github.com/msitarzewski/agency-agents/blob/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1/strategy/runbooks.json) · [Evidence](https://github.com/msitarzewski/agency-agents/blob/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1/testing/testing-evidence-collector.md) · [MIT](https://github.com/msitarzewski/agency-agents/blob/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1/LICENSE) · [Baseline](https://github.com/gcsagroup/CodeBuddy-v1/tree/ef7ffb13afe4feedc3b79cff0479caf1d1c79eb0) · [Roles](https://github.com/gcsagroup/CodeBuddy-v1/blob/ef7ffb13afe4feedc3b79cff0479caf1d1c79eb0/runtime/agent-presets.mjs) · [Teams](https://github.com/gcsagroup/CodeBuddy-v1/blob/ef7ffb13afe4feedc3b79cff0479caf1d1c79eb0/runtime/agent-team-presets.mjs)

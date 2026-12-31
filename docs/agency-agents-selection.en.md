# CodeBuddy | First Agency Agents roles and acceptance plan

**14 December 2026 · Review draft V4 · Target 31 December**

## Executive summary

Select four [Agency Agents](https://github.com/msitarzewski/agency-agents/tree/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1) roles for the current library. Users can select them individually or assign them to a custom team. For one change they should explain where it could fail, whether clients remain compatible, how much performance changed and how to use the result.

The request was to bring over some roles. This shortlist is a recommendation. Check upstream filenames with colleagues before starting to avoid duplicate work. With one implementer working ten hours a day including weekends, target a demo on 19 December, Windows acceptance by 24 December and Mac acceptance by 27 December. Reserve four days for repairs and handover.

The four additions must be discoverable, selectable, copyable, removable and effective on real tasks. Keep all nine existing presets and two built-in teams intact. If accepted, this yields 13 roles and two built-in teams. Deliver Windows and Mac candidates, trilingual instructions and evidence. Publication is separate. The earlier V3 proposal for 20 roles, six teams, a bulk importer and 144 trials remains a larger option with its original capacity gap.

## 1. Selection

| Priority and definition | Value | Method | Deliverable |
|---|---|---|---|
| P0 · [Code Reviewer](https://github.com/msitarzewski/agency-agents/blob/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1/engineering/engineering-code-reviewer.md) | Dedicated review separate from general development | Separate blockers, suggestions and minor preferences | Ranked findings with location, impact, trigger and verification. Preserve files on review-only tasks |
| P0 · [API Tester](https://github.com/msitarzewski/agency-agents/blob/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1/testing/testing-api-tester.md) | Focused client compatibility beyond general QA | Derive independent checks from contracts, boundaries, errors and retries | Executable contract checks, compatibility differences and outcomes |
| P1 · [Performance Benchmarker](https://github.com/msitarzewski/agency-agents/blob/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1/testing/testing-performance-benchmarker.md) | Reproducible comparisons | Fix environment and load, separate warm-up and keep raw data | Baseline, candidate, median and high percentile, differences and reproduction steps |
| P1 · [Technical Writer](https://github.com/msitarzewski/agency-agents/blob/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1/engineering/engineering-technical-writer.md) | Developer instructions verified against actual project entry points | Check prerequisites, steps, expected outcomes and common failures | Reproducible quick start with applicable version and untested steps |

Defer overlapping frontend, product and design roles. Use evidence categories as an evaluation aid without adding a mandatory reviewer or changing Harness scheduling.

## 2. User and engineering flow

Reuse current cards, details, search and selection. Show localized names, tags, boundaries and one example per role. Viewing must not create a chat or trigger a model call. For example, ask the API tester whether an order endpoint change affects older clients. Require a statement when execution was unavailable.

Exercise both delegation and collaboration with existing and added roles. Keep discussion lightweight and distinguish replies from acceptance. Remove a role after the task while retaining the conversation, model, saved copies and recovery of earlier bindings.

| Location | Work | Constraint |
|---|---|---|
| [Presets](https://github.com/gcsagroup/CodeBuddy-v1/blob/ef7ffb13afe4feedc3b79cff0479caf1d1c79eb0/runtime/agent-presets.mjs) | Stable identities, initial revisions, concise prompts and on-demand examples | Avoid global prompt expansion and overwriting custom copies |
| [Presentation](https://github.com/gcsagroup/CodeBuddy-v1/blob/ef7ffb13afe4feedc3b79cff0479caf1d1c79eb0/ui/desktop/src/components/custom-agents/agentPresetPresentation.ts) | Examples, localized search, artwork and current theme | Preserve custom avatars and library entry points |
| [Teams](https://github.com/gcsagroup/CodeBuddy-v1/blob/ef7ffb13afe4feedc3b79cff0479caf1d1c79eb0/runtime/agent-team-presets.mjs) | Check effective member prompts, models and permissions in an isolated custom team | Preserve built-in teams and approvals |
| [Skills and provenance](https://github.com/gcsagroup/CodeBuddy-v1/blob/ef7ffb13afe4feedc3b79cff0479caf1d1c79eb0/runtime/harness/skills/agent-presets/README.md) | Pin sources, hashes and adaptation scope. Verify actual Skill availability | No installer execution, implicit MCP enablement or presumed child access |

Recheck upstream `dca2ec4d` and local `ef7ffb13a` before work. Use role definitions and methods first. Review [DSH integration](https://github.com/msitarzewski/agency-agents/blob/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1/integrations/dsh/README.md) separately. Preserve full [MIT terms and copyright](https://github.com/msitarzewski/agency-agents/blob/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1/LICENSE) when redistributing copies or substantial portions.

## 3. Single-implementer schedule

17 days from 15–31 December including weekends at 10 hours daily give 170 hours. Budget 130 hours for initial delivery, 30 for repairs and 10 for handover. These estimates have not been measured.

| December | Hours | Work | Exit condition |
|---|---:|---|---|
| 15–16 | 20 | Coordinate selection, freeze sources and fixtures | Four traceable, distinct definitions with example tasks and independent expectations |
| 17–19 | 30 | Implement presets, search and translations | Distinguish 13 presets, view, select and copy additions. Show review and API results |
| 20–21 | 20 | Test adoption, revisions, permissions, components and browser | All four work in teams with the correct revision and preserved history |
| 22–24 | 30 | Freeze candidate and test Windows installation | Pass 12 role cases plus two team flows and recovery checks |
| 25–27 | 30 | Only after Windows passes, sync Mac, build and inspect DMG, install and repeat | Same-source Mac installation passes independently |
| 28–30 | 30 | Resolve failures, retest affected cases, verify packages | Record before and after. Revalidate shared changes on Windows first, then sync Mac |
| 31 | 10 | Verify hashes, instructions, gaps and review | Sign off each item. Missing roles or platforms remain incomplete |

## 4. Acceptance

Use isolated fixtures and predeclared expectations. Each role has two positive cases and a neighboring negative case per platform.

| Role | Case one | Case two | Negative control |
|---|---|---|---|
| Reviewer | Locate a skipped final pagination item | Explain how duplicate creation occurs | No blocker for formatting-only changes and no writes |
| API | Reject a missing mandatory field with an independent assertion | Detect a duplicate result after retry | Accept a new compatible optional field |
| Performance | Correctly calculate median and P95 using a frozen convention | Detect inserted latency with raw observations | No definitive speedup claim with incomparable or insufficient samples |
| Writer | Reproduce documented steps in a clean fixture | Find an obsolete argument and verify an alternative | Report a missing prerequisite without fabricating execution |

- Fix Ollama `mimo-v2.6-flash` with thinking off. No GLM or automatic switching. Run 12 role and two team cases on each platform, plus four matched baseline runs on Windows. At least 32 runs, estimated at 8–16 hours for 15–30 minutes each, included in platform budgets. Capture time, requests, tokens, errors and intervention. Do not infer general speed gains.
- Compare respectively against the senior engineer, QA engineer, data analyst and content creator. Require an additional verifiable output or one fewer user clarification for an equivalent result. Reconsider ties.
- Use reviewer and writer in lead delegation, API and performance in collaboration. Check actual inputs, tool outcomes and independent receipts. Cover 1280 and 390 pixel widths, light and dark, three languages, keyboard, search, copies, removal and recovery.
- Install both, launch, run, deselect and restart. Verify Mac Finder placement and Windows system notifications. Keep revision, package digests, logs, screenshots, gaps and rollback notes.

## 5. Status

Selection and planning only. No implementation or acceptance has begun. Dates depend on devices, quota, dependencies and review availability. Check demo progress on 19 December, Mac readiness on 24 December and defect estimates on 27 December. One implementer can run checks. Non-author review must be recorded separately or remain pending.

Record platform, role, test, revisions, expectations, results, receipts, time, usage, defects, retests, reviewer and verdict. Keep failures. Stop delivery for unauthorized actions, false acceptance, damaged configurations or model switching.
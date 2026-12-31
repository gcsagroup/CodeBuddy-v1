# CodeBuddy | Everyday roles and teams

**V6 · 14 December 2026 · One implementer, 10 hours per day · Proposed**

> **Estimated delivery in one week, 15–21 December, including the weekend.** Plan an interactive demo on 17 December, Windows acceptance on 18 December, Mac acceptance on 19 December, fixes and retesting on 20 December, and delivery of both candidate installers and results on 21 December.

Add four [Agency Agents](https://github.com/msitarzewski/agency-agents/tree/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1) roles, improve three existing profiles and add two ready-to-select teams while refining both current teams. The proposed library will contain **13 roles and four teams**. Reuse existing cards, team editor, composer, progress panel and Harness. No bulk importer, new scheduler, extra composer mode switch, automatic model changes or broader permissions.

## 1. Role selection

| Role | Change | Request and acceptance |
|---|---|---|
| [Code Reviewer](https://github.com/msitarzewski/agency-agents/blob/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1/engineering/engineering-code-reviewer.md) | Add | Find a missed pagination boundary and explain its impact. Leave files untouched on review-only tasks |
| [API Tester](https://github.com/msitarzewski/agency-agents/blob/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1/testing/testing-api-tester.md) | Add | Detect a missing required field, accept compatible additions and provide runnable tests |
| [Performance Benchmarker](https://github.com/msitarzewski/agency-agents/blob/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1/testing/testing-performance-benchmarker.md) | Add | Detect seeded latency under matched conditions. Retain data and flag incomparable environments |
| [Technical Writer](https://github.com/msitarzewski/agency-agents/blob/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1/engineering/engineering-technical-writer.md) | Add | Verify onboarding instructions against real entry points. Mark missing prerequisites |
| UI designer | Update | Identify specific usability obstacles and propose changes consistent with the product |
| Frontend engineer | Update | Fix blocked controls and cover narrow layouts, long labels, focus, loading and recovery |
| QA engineer | Update | Verify appearance, behavior and persistence separately. Reject stale evidence |

Keep the other six presets. Localize names, summaries and starter prompts in three languages. Give additions distinct artwork and preserve user customizations, models, avatars and history.

## 2. Ready-to-select teams

| Team | Lead and optional roles | Task and evidence |
|---|---|---|
| UI Improvement · new | UI designer, frontend and QA | Improve settings without covering controls. Compare before and after. Check narrow and keyboard use. Review-only requests leave code unchanged |
| Release Readiness · new | Delivery lead, reviewer, API tester, benchmarker, writer and QA | Identify blockers, executed checks, gaps and release notes. Flag a known fault. Do not publish automatically |
| Development Delivery · updated | Delivery lead, engineering and independent QA, product and architect if needed | Implement search and pagination. Recover from empty results and preserve the last item |
| Troubleshooting · updated | Senior engineer, investigation, challenge and retest slots, performance support as needed | Reproduce a save failure or slowdown, show causal evidence and compare before and after. Explain missing evidence without repeated confirmation |

Use roles only as needed. Distinguish configured and active participants. Explain lead delegation, collaboration and usage in team details. Do not prompt again in the composer.

## 3. Interaction acceptance

Draft a message, inspect the UI team, return with the draft intact, select the team, send once, inspect progress, remove the team after completion, continue solo in the same chat and check history after restart.

| Check | Pass condition |
|---|---|
| Discovery | Search and reset work. Viewing is distinct from adoption and causes no dispatch or inference |
| Adoption | Visible identity and actual role and mode match. Deselecting preserves drafts and other conversations |
| Send | Rapid duplicate clicks create one task. Failure remains visible and recoverable |
| Progress | Lead summarizes delegation. Collaboration shows handoffs and independent verification. Separate replies, failure and acceptance |
| Stop and remove | Stop active work without new dispatch. After completion × clears the team without opening a new chat |
| Layout | Check 1280 and 390 pixel widths, both themes, three languages, 200% zoom, Escape, focus and unobstructed notifications |
| Recovery | Preserve history, saved settings and copies. Reflect denials, unavailable tools and interrupted members accurately |

On each OS run representative tasks for all four new roles and four teams, verifying the three revised roles within the teams. Cover both modes, switching, failures and history. Use automated boundary and fault controls. Fix low-cost Ollama `mimo-v2.6-flash` with thinking off, no GLM or automatic switching. At least eight representative tasks per platform and 16 overall. Log follow-ups and reruns separately. This sample cannot establish general performance gains.

## 4. Single-implementer forecast

| December | Hours | Deliverable |
|---|---:|---|
| 15 | 10 | Check upstream sources and current responsibilities. Define scenarios and acceptance examples for four new roles, three updated roles and four teams |
| 16 | 10 | Configure roles and teams, complete localized text, artwork and examples, and verify existing user settings remain intact |
| 17 | 10 | Run component and browser checks. Demonstrate team selection, sending a task, tracking progress, removing the team and continuing in the same chat |
| 18 | 10 | Build and install the Windows candidate. Run at least eight representative tasks, checking recovery and history. Pass required checks before syncing Mac |
| 19 | 10 | Sync the same revision, build and install the Mac candidate, inspect the DMG layout and independently run at least eight representative tasks |
| 20 | 10 | Fix defects and rerun affected interactions and failure paths. Recheck shared changes on Windows before syncing and retesting on Mac |
| 21 | 10 | Complete independent review, verify installer versions and hashes, and deliver both candidates, trilingual notes and acceptance evidence with open issues |

Reuse [presets](https://github.com/gcsagroup/CodeBuddy-v1/blob/ef7ffb13afe4feedc3b79cff0479caf1d1c79eb0/runtime/agent-presets.mjs), [teams](https://github.com/gcsagroup/CodeBuddy-v1/blob/ef7ffb13afe4feedc3b79cff0479caf1d1c79eb0/runtime/agent-team-presets.mjs) and the existing desktop. At 15–25 minutes per task, eight runs take 2 hours to 3 hours 20 minutes per platform. Reserve remaining time for interaction, failure recovery and records. Batch related checks.

Reserve 70 hours over seven days at 10 hours per day for one implementer, including development, both platform checks, rework and handover. Timely quota, device access, dependencies and system approvals are assumed. Re-estimate if runtime defects, duplicate dispatch, data loss or build failures emerge. Do not skip checks. Mark sign-off pending without non-author review.

Deliver candidate installers, versions, hashes, three-language notes and interaction results including gaps. Record upstream revision, paths and adaptations. Preserve [MIT terms and copyright](https://github.com/msitarzewski/agency-agents/blob/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1/LICENSE) for copies or substantial portions. Planning only. No product changes, tests or publication.

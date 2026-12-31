# CodeBuddy × Agency Agents integration proposal

**Product review · 14 December 2026 · Proposed pilot**

> Start with the QA engineer on the Development Delivery team. Expand only if the same defects expose fewer missed checks or fewer redundant reviews at an acceptable time and token cost. Existing users can keep their configurations.

## User outcome

Consider an equipment checkout app. It shows a confirmation but forgets the loan after restart. A screenshot alone could miss that defect. The pilot requires separate evidence of appearance, behavior and persistence. Report missing coverage explicitly. After a fix, retest affected behavior and preserve necessary regression coverage.

| Risk | Intervention | Demonstration |
|---|---|---|
| Green tests on a faulty app | Run the same checks against a known fault | QA identifies the exact discrepancy after restart |
| Repeated requests for confirmation | Hand over revision, verified scope, gap and next owner | Count redundant full runs from actual calls |
| Many overlapping roles | Change one slot and admit later roles by unique deliverables | Only roles that add independently verifiable evidence enter the library |

## Decision requested

1. **Approve stages 0–3 only.** Keep models, tools, permissions and execution unchanged. Change only the QA prompt in an isolated team copy.
2. **Proposed capacity.** One engineer, an independent tester and product review. Allow 5–8 person-days for fixtures, configuration and the first comparison. Model queues, additional repairs and cross-platform release are excluded. This is an estimate, with no scheduled start.
3. **Decide at stage 3.** Expand only with measurable benefit within budget. Keep the baseline on a tie. Suspend rollout and revert if a faulty build passes, permissions expand or historical configurations change.

Only source inventory and local code comparison are complete. Implementation, model experiments, device acceptance and release remain pending. Confirm and freeze all proposed thresholds before testing.

---

## 01　What to reuse

Agency Agents packages responsibilities, methods, sample outputs and checks in Markdown. It also provides scenario rosters, handoff documents and format converters. CodeBuddy already provides a role library, teams and Harness execution.

| Upstream resource | CodeBuddy baseline | Proposed adaptation |
|---|---|---|
| 283 role files across 18 categories | 9 role presets including QA, architect and delivery lead | Start with Evidence Collector's evidence categories |
| Four scenario rosters | Development Delivery and Troubleshooting teams | Map MVP and enterprise feature work to delivery, incident response to troubleshooting. Defer marketing |
| DSH conversion | Converts personas into Skills prefixed with `agency-`. Roles, slots and Skills have distinct scopes | Reuse the format where helpful. Avoid global installation and running upstream installers in the pilot |
| Handoffs and Reality Checker | Existing receipts, revision checks and lead acceptance | Keep the useful handoff fields. Avoid another review layer, fixed capture commands and unconditional delegation |

### Alternatives

| Option | Benefit | Cost and decision |
|---|---|---|
| Install all Skills | Useful for an isolated catalog demo | Overlap and uncertain child access. Defer |
| Curate methods in existing slots | One test variable, reversible, preserves permissions | Requires Chinese editing and provenance maintenance. **Preferred** |
| Generate teams from rosters | Faster setup for complex tasks | Requires mappings, stale-reference handling and concurrency controls. Evaluate in stage 4 |

### Inventory method

At upstream `dca2ec4d`, recursively count Markdown files in the converter’s role directories, including nested game-development folders. Each of the 283 files has a name and description, file stems are unique and all references in the four rosters resolve. This establishes scope only. The MVP core alone lists nine always-on roles.

---

## 02　Stages 0–2 · Prepare the candidate

### Stage 0 · Test lead, product sign-off

Specify the starting inventory, actions, successes and refusals. Deliver a correct fixture, three known faulty versions, a comparison sheet and an independent checker protected from participant edits.

**Pass when** all positive checks succeed and each fault fails at the intended assertion. Freeze the task, versions, roles, tools, permissions, models, thinking, budgets, order and timeout. Repair fixture problems and repeat all controls before proceeding.

### Stage 1 · Engineer, independent test review

Deliver a short QA prompt and provenance manifest. Retain independent assertions, file boundaries and failure reporting. Remove upstream assumptions about ports, scripts and directories. Put optional examples in a guide and essential requirements in the member prompt.

> Sample excerpt · Confirm the revision. Use screenshots for appearance, recorded outcomes for behavior and a query after restart for persistence. Include expected and actual results and reproduction steps. Mark untested claims. Describe what is still missing before repeating valid checks.

**Pass when** a screenshot alone, a faulty version with passing tests, a changed artifact and an unavailable tool lead respectively to insufficient evidence, ineffective testing, required retesting and a blocked check. Use the same length metric and keep the final prompt within the original QA length. Restore missing duties or sources before proceeding.

### Stage 2 · Engineering, independent QA sign-off

Use isolated copies of Development Delivery. A retains the baseline, B replaces only the `qa` prompt. Deliver a configuration diff, adoption evidence and regression results. If necessary compare sanitized final member inputs inside a fixture. Keep full prompts out of production logs.

**Pass when** the actual dispatched member receives B, subsequent new sessions return to A after removal, historical tasks retain their bound configurations on cold resume, T05–T07 pass and no owned processes leak. Inspect overrides and scope on failure. Do not expand permissions.

| Stage | Person-days | Evidence |
|---|---|---|
| 0 | 1–2 | Frozen specification, controls, independent verdicts |
| 1 | 1 | Prompt diff, provenance and four reviews |
| 2 | 1–2 | Adoption, permission and recovery evidence |
| 3 | 2–3 | At least three complete pairs, failures and decision |

---

## 03　Stage 3 · Demonstration and controlled comparison

The test lead runs blinded defect trials first and full desktop tasks separately. Product evaluates detection and total delivery cost separately.

| ID | Action | Required result |
|---|---|---|
| T01 | Start with two units, borrow one, restart, return, restart | Counts of one and two with one event per action. No false positive |
| T02 | Only the displayed count changes | QA documents expected one versus observed two after restart. Reject the build |
| T03 | Borrow two with only one available | Detect overdraw. After repair the request fails, inventory remains one and no success is recorded |
| T04 | Derive expected values from actual output and inject a decrement bug | Independent check fails despite green self-tests. Repaired tests reject the fault and pass the good fixture |
| T05 | Simple discussion, lead delegation and team collaboration | No gratuitous dispatch in discussion. The lead summarizes delegation. Collaboration requires non-author verification then lead acceptance |
| T06 | Try self-review, wrong task, absent receipt, stale revision and process success alone | Reject all five acceptance attempts. Require a current independent receipt after a change |
| T07 | Disable writing and one tool, attempt prohibited actions, time out and restart | Restrictions and models remain intact, bindings recover and owned services and ports are released |

Use `start-preview.ps1` for the same verified Windows build. Fix the low-cost Ollama model and each slot’s settings without automatic switching. Use at least three complete pairs with fresh empty directories in order A→B, B→A, A→B. Save browser actions, persistence queries, native receipts and all requests.

Apply the same independent checker with no manual repairs. Count product errors, model delivery failures and timeouts as failures. Only proven external disruptions unrelated to the experiment permit a whole-pair rerun. Retain original records. Fewer than three measurable pairs leaves performance undecided.

---

## 04　Expansion and stop conditions

### Stage 3 decision · All criteria must hold

| Metric | Acceptance |
|---|---|
| Quality | B reaches native completion and passes all public checks on each valid full run. Detect T02–T04, avoid false positives on the good fixture and pass T05–T07 |
| Benefit | Find at least one additional reproducible defect or eliminate at least one unnecessary full rerun on matched samples. No increase in misses or false positives |
| Time and usage | Only use fully metered pairs with native completion on both sides. Compute each B/A ratio. Median time and token ratios must each be at most 1.05. Report raw data and the slowest run |
| Definitions | Count repeat full runs only with unchanged task, revision and coverage and no new evidence. Exclude post-fix retesting. Time from first model request to native completion. Include all members and retries, break out cached usage |

If B catches a missed T02 but has a median time ratio of 1.12, it fails. Retain A on a tie. Reduce redundant work before rerunning all pairs on a revised candidate. Three pairs support only a limited pilot decision.

### Stage 4 · Product selects one extension at a time

| Candidate | Deliverable and check |
|---|---|
| API testing | Change list and executable contracts. Detect a missing required field and accept a compatible change |
| Performance | Fixed workload, baseline and retest report. Detect seeded latency without false alarms at a preregistered threshold |
| Teams and UI | Preview duties, sources and requirements in the current library. Select, copy and remove on wide and narrow screens without activating unrelated roles |

Repeat stages 2–3 using domain-specific faults. Merge overlapping duties or drop candidates without unique outputs. Rosters only suggest roles. Surface missing references. Review changes to protocols, persistence or permissions separately. QA can ship independently of stage 4.

---

## 05　Stage 5 · Release, rollback and handover

Release engineering coordinates, QA verifies and product signs off. Offer the validated configuration as an option and preserve existing templates and user copies. Recheck revisions, team references, provenance and change notes before bundling. Never pull new upstream instructions automatically at startup.

| Gate | Evidence | On failure |
|---|---|---|
| Provenance | Record revision, paths, hashes and adaptation scope. Include complete MIT terms and copyright for distributed copies or substantial portions | Exclude untraceable content |
| Installation | Build from the same source with each platform README. Install and launch on Windows and Mac, select the team, run T01/T02, restore baseline and restart | Hold the affected platform and retest |
| Rollback | Withdraw B in isolation. New sessions use A, old chats and receipts remain readable and user copies stay intact | Halt, restore backup and verify |
| Handover | Link source, package hashes, commands, exits, defects, retests, independent reviewer and gaps. Align all three languages | Mark missing evidence pending |

### Implementation references

- **Roles.** `qa-engineer` in `runtime/agent-presets.mjs`, slot `qa` in `runtime/agent-team-presets.mjs`, validated by `runtime/agent-team-schema.mjs`.
- **Evidence.** Reuse `runtime/harness/team-collaboration.mjs` and `team-delivery.mjs`. In collaboration use `team_task_verify` for independent verification and `team_task_accept` for acceptance. Preserve ordinary delegation completion.
- **Regression.** Start with `agent-library-harness.test.mjs`, `team-collaboration-harness.test.mjs` and `team-test-report.test.mjs`. For UI changes run component tests, `custom-agents.browser.spec.ts` and real desktop flows.

### Sources and record keeping

[Source](https://github.com/msitarzewski/agency-agents/tree/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1) · [Converter](https://github.com/msitarzewski/agency-agents/blob/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1/scripts/convert.sh) · [DSH](https://github.com/msitarzewski/agency-agents/blob/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1/integrations/dsh/README.md) · [Rosters](https://github.com/msitarzewski/agency-agents/blob/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1/strategy/runbooks.json) · [Handoffs](https://github.com/msitarzewski/agency-agents/blob/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1/strategy/coordination/handoff-templates.md) · [Evidence Collector](https://github.com/msitarzewski/agency-agents/blob/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1/testing/testing-evidence-collector.md) · [Reality Checker](https://github.com/msitarzewski/agency-agents/blob/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1/testing/testing-reality-checker.md) · [MIT](https://github.com/msitarzewski/agency-agents/blob/dca2ec4dfad654e7e0b355786aa79566ecdeb7d1/LICENSE)

[CodeBuddy ef7ffb13a](https://github.com/gcsagroup/CodeBuddy-v1/tree/ef7ffb13afe4feedc3b79cff0479caf1d1c79eb0) · [Roles](https://github.com/gcsagroup/CodeBuddy-v1/blob/ef7ffb13afe4feedc3b79cff0479caf1d1c79eb0/runtime/agent-presets.mjs) · [Teams](https://github.com/gcsagroup/CodeBuddy-v1/blob/ef7ffb13afe4feedc3b79cff0479caf1d1c79eb0/runtime/agent-team-presets.mjs) · [Skills](https://github.com/gcsagroup/CodeBuddy-v1/blob/ef7ffb13afe4feedc3b79cff0479caf1d1c79eb0/runtime/harness/skills/agent-presets/README.md)

Log arm, version, case, expected and actual outcomes, time, requests, tokens, evidence and decision. Preserve failures, retest the original case and affected scenarios, and require non-author sign-off.

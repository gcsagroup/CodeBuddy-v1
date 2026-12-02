---
name: verification-before-completion
description: Verify changes with relevant checks and inspect their actual results before claiming completion. Reuse valid evidence for the current artifact.
---

# Verification Before Completion

Match every completion claim to observed evidence for the current artifact.

1. Identify the checks that demonstrate the requested behavior and affected boundaries. Use the project's documented commands and required gates.
2. Run the smallest complete set of relevant checks. Inspect exit codes, failures and actual outputs; a command starting is not a pass.
3. Fix failures caused by the change, then rerun affected checks. Broaden validation only for changed shared behavior, new evidence or project requirements.
4. Report what changed, what passed, and any unverified behavior or blocker. Passing tests do not prove requirements they do not cover.

Evidence remains usable while the tested source, artifact, configuration and relevant environment are unchanged. Reuse those receipts within the task; do not rerun a successful check solely to repeat a status or final answer. Changes after a check invalidate the affected evidence. Old results for another revision and an Agent's self-report are not verification.

- Bug fixes: reproduce the reported symptom and check the corrected behavior and relevant edge cases. Add regression coverage for real defects and important contracts.
- Tests, lint and builds prove different properties. Run each required gate; do not substitute one for another.
- User-visible behavior: perform the required real product interaction. Compilation or component tests alone cannot establish product acceptance.
- Delegated work: inspect the changes and verify relevant results before incorporating them.
- External or environmental failures: report their actual scope; do not silently skip them or relabel them as product failures.

Do not claim completion based on confidence, expected output, a previous artifact, or a partial check. Do not repeat full suites, rebuild unchanged artifacts, or revert working changes merely to manufacture more evidence. Follow explicit project requirements when they demand additional verification.

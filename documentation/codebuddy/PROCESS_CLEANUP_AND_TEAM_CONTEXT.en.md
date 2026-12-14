# Process cleanup protection and team context costs

Scope authorized on 2026-12-08: accidental process termination, repeated context and review costs. No automatic model switching.

Low integrity does not prevent terminating another process owned by the same logon user. The isolated reproduction agrees with [Microsoft's explanation](https://devblogs.microsoft.com/oldnewthing/20120924-00/?p=6523). [Job Objects](https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects) remain lifecycle owners, not a different-user security boundary. AppContainer or separate-user isolation would change desktop compatibility and permissions; neither is introduced. No external implementation or dependency was adopted.

Common Stop-Process, kill/spps and taskkill/taskkill.exe entry points preflight the entire batch using parentage, creation times and retained process handles. External processes, ancestors and the current shell are rejected; children created by this shell remain stoppable. WhatIf has no termination effect. taskkill supports /PID, /IM and /F; other options reject with guidance to use native job_kill for owned background trees. Cross-shell ownership must not be inferred from a guessed PID.

This prevents accidental cleanup through those entry points. Module-qualified cmdlets, absolute native executable paths and direct process APIs are outside coverage. It is not an adversarial native-code security boundary. The helper loads only on cleanup; tokens, ACLs, presets, Unicode and persisted state remain unchanged.

Dynamic team context omits the observation-only observedAt timestamp, preventing a new snapshot solely due to elapsed time. Explicit board/API observations retain it. team_task_get defaults to compact evidence: requirements, references, exit facts, verdicts, coverage and findings remain; duplicated commands and identical file proofs are omitted. detail=full and inspect_agent_delivery expose original evidence. Native records and independent acceptance/invalidation rules are unchanged. Character savings are not measured token or billing savings.

Regression coverage includes external and mixed batches, pipeline input, aliases, self, owned children, WhatIf, stable contexts, changed requirements and retained review findings. Real multi-agent delivery and build results belong in the actual acceptance record; source fixes alone do not establish product acceptance.

Members previously rebuilt the current-turn receipt index inside the system prompt after every tool return. All roles now reuse the existing turn-boundary projection: current receipts remain in native tool messages, prior-turn provenance survives the next turn and cold restoration. Actual tool catalog or role configuration changes may still refresh the prefix.

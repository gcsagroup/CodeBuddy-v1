# Deleted-session native Agent reclamation proposal

2026-12-01; D:\CodeBuddy-v1, main@77db4b63cb9bdef191d3ba9bb60142bf36373adb plus dirty changes. The user approved option A. Implementation and acceptance evidence are recorded in the same-day performance-next report.

## Reproduced facts

An isolated real ACP test performed 30 session/new → session/delete cycles, awaiting the durable cleanup queue after each deletion. Product state.json ended with no sessions, yet the native registry retained all 30 Agents. After forced GC, heapUsed grew from 64,114,072 to 67,632,960 bytes. Closing the Host cleared the registry and returned heapUsed to 64,632,448. No model was called. Empty-session measurements do not quantify large-history growth or multi-day stability.

Evidence: .local/performance-next-20261201/deleted-retention-1796100237756/result.json. Reproduce with node --expose-gc .local/performance-next-20261201/deleted-session-retention.mjs. Test instrumentation only observes the registry.

## Cause and ownership

Compat persists deletion tombstones; SessionDeletionCleanup releases capabilities and schedules. releaseNativeSessionCapabilities in runtime/harness/driver.mjs releases local tool scopes only. The official dsh-api-session-controller obtains native AgentHandles when creating/resuming Agents, but returns only their agent and exposes no per-session reclamation entry. AgentRegistry requires the holder of handle.dispose() to own teardown. Downstream registry deletion or bare Agent-context teardown would violate this contract.

## Recommended option A

Use the existing hash-pinned upstream compatibility mechanism to add handle management and an internal release entry to the original API Session owner. Retain the official Agent loop and ACP wire.

1. The original creation/resume owner retains returned AgentHandles. Never resume a deleted session merely to acquire a handle.
2. After accepted deletion, existing cleanup releases capabilities and schedules, then asks that owner to dispose the deleted session's handle. Preserve existing tombstones, visible deletion and durable transcript retention.
3. Do not terminate active turns, background jobs or running child Agents. Reuse cleanup-journal retries and shutdown joining. Verify native teardown ordering against the pinned SDK before implementation.
4. Limit this change to deleted sessions; no idle-session LRU, persistence rewrite or parallel lifecycle state machine.
5. Update the authority map, source hashes and three-language records; re-review the contract on upstream upgrades.

Acceptance: actual ACP deletion leaves no native Agent; reclaim sessions containing large tool results after GC; preserve active sessions/children/jobs; test repeated deletion, cleanup failure/retry, restart recovery, Host close and native session restoration. Use offline fixtures without additional model quota.

## Alternatives and risks

B: retain current behavior and document reclamation on application exit. No implementation cost, but retention during long-running use remains unresolved.

Reject periodic Host restarts, direct registry deletion and cross-owner scope teardown: these can disrupt other sessions or native lifecycle guarantees.

A adds a native internal lifecycle contract and carries upstream-version coupling. Repository AGENTS.md requires the proposal and migration boundary before adding core abstractions. The user explicitly approved A; implementation proceeds without repeated approval. Final evidence is recorded in the same-day performance-next report.

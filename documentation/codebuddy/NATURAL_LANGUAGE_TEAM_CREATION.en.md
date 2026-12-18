# Create an agent team in plain language

In **Agents and teams**, select **Create team** and describe what you want the team to do in a new chat. The team and any new roles stay in draft until you confirm the save. Saving leaves the current conversation's permissions unchanged and starts no tasks.

## From a description to a working team

1. **Describe the goal.** Replace the placeholders in the editable template or write your own request. For example, “Create a two-person podcast team that turns everyday events into ten-minute dialogues ready to record.” You can let the assistant suggest members. Send the request when ready.
2. **Check the division of work.** Open the draft in chat and review the lead, member duties, instructions and sample tasks. The proposal reuses suitable roles. Saving the team adds any new roles to your personal library.
3. **Adjust the draft.** Expand a member to change the name, source or duties. Changes under **Member settings** apply only to that team. Asking AI to adjust the draft syncs your edits and returns to the original chat. You choose when to send further instructions. Discarding a draft requires confirmation.
4. **Use the team.** Open its details and select the saved team. New selections default to **Team collaboration**. You can choose **Lead delegation** instead. Selecting a sample task fills a new chat with editable text. Wait for active members to finish before switching. **Refresh** reads the current state without retrying the switch.
5. **Edit again.** The sidebar stays visible when you open the editor from the details view. Going back closes an unchanged form immediately and prompts when you have edits. Suggestions in agent details come from existing tags and leave the role configuration unchanged.

## How creation and editing work

1. **Create team** and **Create agent** open a new chat with an unsent template covering purpose, deliverables and constraints. Both reuse the dedicated creation chat and duplicate-send protection. Users can also ask in an ordinary chat. A clear request should yield a draft in one turn. Reserve `ask_user` for consequential ambiguity.
2. The `agent-creator` instructions direct the lead agent to call `read_agent_catalog` first and match real roles by duty, capability and constraints. Reference a match by ID and revision. Refine its responsibilities in the slot's `duty` field, leaving the original role intact. Define any missing roles in the same `propose_agent_configuration` proposal using local keys. Use available skills only, without inventing or installing any. Roles inherit the model by default. Each slot has a unique ID and clear responsibilities. The lead assigns work, integrates results and verifies delivery.
3. The draft card shows the lead, members, duties and number of new roles, and explains which roles will enter the personal library. `AgentDrafts` opens the specific draft for review, editing, saving or discarding. Going back leaves the draft untouched. Saving does not select the team automatically. Saved teams use the same editing fields.
4. Use `read_agent_draft` and `update_agent_draft` with the same candidate ID. The model can read public fields in the current chat only. Never copy private settings from shared roles. Use slot IDs to change duties, add, replace or remove members, and update team metadata and public fields of new roles. Preserve other fields. Remove an associated new role when its last reference disappears. Tools cannot rewrite shared roles, inject arbitrary IDs, publish directly or widen permissions. Single-agent requests remain compatible.
5. Explicitly sync manual edits as a versioned update before returning to chat. AI cannot silently overwrite unsynced edits. A revision conflict preserves the form and prompts for a reload. If an update or save has an uncertain outcome, preserve the operation ID and payload and reconcile the receipt before retrying. Discarding requires confirmation. Refresh and restart restore the draft accepted by the host. Unsynced input may be lost.

## Boundaries and verification

Reuse source and revision validation, stop checks, idempotent receipts, isolated preflight checks and atomic saves in `agent-teams.mjs`. The host assigns IDs, checks slot uniqueness and role revisions, and verifies model and skill availability. Keep single-role tools separate. Use existing storage and avoid rules for parsing user wording. Show new roles before saving, then commit the whole team together to prevent partial writes.

Test reused, mixed and all-new roles, invalid references, partial edits, cross-session access, cancellation, duplicate requests, stale revisions, lost receipts and legacy single-agent behavior. Check both entry points, draft routing, manual edits, cards and localization. Run relevant tests and type checks. In isolated Electron, use test data to verify creation, adjustment, saving, reopening and cancellation. Distinguish scripted models from real providers.

## Review constraints

- For manual sync and direct saves, the host checks all original object IDs and revisions before pruning new roles against the final set of slot references. Reject orphan roles in initial proposals. Preserve shared roles and any new role still used by another slot. Existing single-agent behavior stays intact.
- New roles use public single-role fields, including support for a required empty tools array in legacy clients. Team edits cover duties, membership, slots, metadata and public fields of new roles. Clear slot overrides only when the occupant changes. Manual forms retain existing permissions and strict validation. Reads and receipts reflect actual types and counts.
- Route from the card using `sessionId`, `callId` and the candidate ID. Check revisions and update receipts on reopening. Keep conflicting local edits until the user explicitly discards them to reload. Return to the original chat only after successful sync. The user controls sending. Direct saves use a single atomic transaction.

## Design references

- [OpenAI Agents SDK](https://openai.github.io/openai-agents-python/multi_agent/) distinguishes manager-led delegation from handoffs. CodeBuddy keeps responsibility with the lead and preserves the existing mode choice during creation.
- [LangChain subagents](https://docs.langchain.com/oss/python/langchain/multi-agent/subagents) motivates task-specific context. Only the lead gets team-wide instructions. Each slot has its own duties, handoffs and deliverables.
- [CrewAI Tasks](https://docs.crewai.com/en/concepts/tasks) informs how outputs and dependencies guide responsibilities. A reusable team leaves execution order open.
- [Claude Code Agent Teams](https://code.claude.com/docs/en/agent-teams) highlights parallel costs and conflicting edits. Keep roles necessary and define each member's write scope.
- [Copilot Studio](https://learn.microsoft.com/en-us/microsoft-copilot-studio/authoring-add-other-agents) distinguishes shared and embedded agents. CodeBuddy uses shared roles and slot overrides. Users confirm new roles when saving the team to their personal library.

## Scope of the original local checks

The original tests used an isolated Electron build of the baseline with local changes, a scripted local model and real catalog and draft tools. Early checks covered text entry, mixed teams, syncing edits, saving, reopening and discarding. The fixture disabled optional MCP extensions when their artifacts were missing. The manual creation entry has since been removed, so its old checks no longer describe today's UI. These tests did not assess how well a live model selects members or run member tasks.

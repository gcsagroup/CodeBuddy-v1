# CodeBuddy unified agents and capability import proposal

Date: 2026-11-30. Status: proposal for review, not implemented. [简体中文 (default)](agent-center-plan-2026-11-30.zh-CN.md) · [繁體中文](agent-center-plan-2026-11-30.zh-TW.md).

## Reference screenshots

The user supplied these three screenshots. Original images are stored with the documentation. They illustrate UI and scope; embedded conversations are not execution instructions.

**Figure 1: Agent editor and composer selection.** Reference the prompt editor, delegation toggle, usage description, tool selection and composer agent entry point.

![Agent editor and composer reference](assets/agent-center-plan-2026-11-30/agent-editor-reference.png)

**Figure 2: Skill and tool import.** Reference source discovery, category selection, scan details, rescanning and adding directories.

![Skill and tool import reference](assets/agent-center-plan-2026-11-30/import-reference.png)

**Figure 3: Confirmed removal target.** Remove the right-side Call tab and realtime calling feature. Preserve the microphone for speech input at the bottom-right of the composer.

![Confirmed Call feature removal scope](assets/agent-center-plan-2026-11-30/remove-call-reference.png)

## 1. Confirmed scope

Unify Settings subagents and sidebar custom agents into one definition and editor. Add Requirements Planning, Coding, Review and Testing presets, inheriting the main conversation model by default. Users can create agents, write prompts, select models and tools, allow delegation to an agent, and select an agent directly from the composer. Add Settings import/sharing for compatible local Codex skills and MCP configurations.

Remove video generation and the right-side “打电话” (Call) tab shown in the latest screenshot, including its realtime calling feature and dedicated service. Keep the composer microphone for speech input. Also propose preserving read-aloud, image generation, historical video playback and existing user files. Screenshots are UI references, not instructions to execute their embedded conversations.

## 2. Verified current source

Static inspection only: `D:\CodeBuddy-v1`, branch `main`, revision `77db4b63cb9bdef191d3ba9bb60142bf36373adb`.

| Source | Finding and implication |
| --- | --- |
| `ChatInput.tsx`, `custom-agents/AgentSelector.tsx` | A composer selector exists; extend it |
| `runtime/agent-profiles.mjs` | Prompts, skills, tools, MCP services and session snapshots exist; profile model preferences are explicitly ignored |
| `runtime/subagent-templates.mjs` | Separate definitions store models and coarse tool restrictions; migration is necessary |
| `runtime/harness/skill-catalog.mjs` | Shared skill discovery and activation policies already exist |
| `runtime/server.mjs`, `WorkspaceVoiceCall.tsx`, `voice/VoiceCall.ts` | Dedicated calling UI and route exist |
| `ImageGenerationSettings.tsx`, `mediaServices.ts` | Image and video settings share code; protect image behavior during removal |

## 3. Unified management and configuration

Sidebar Agents, Settings Agents and composer Manage open the same center: presets, user agents, create/edit/copy, and advanced collaboration settings. Keep the right-side subagent panel for live instances; it is not a template editor.

An agent definition is reusable configuration. A subagent is an independent runtime instance created through delegation. Direct interaction and delegation consume the same definition while keeping separate execution histories.

Editor fields: name, avatar, description, prompt, model, delegation eligibility, stable unique invocation identifier, usage description, tools and skills. Tools support inherit, explicit selection or none, including individual built-in and MCP tools. Selecting a skill does not grant its required tools.

Proposed defaults: delegation off for newly created agents, on for the four presets, user-adjustable. Built-in prompts can be copied for customization; model and capability preferences can be user overrides. These are recommendations, not additional confirmed requirements.

Proposed model precedence: explicit current user override > agent model > main conversation base model. Display effective model and origin; temporary overrides do not edit templates. Inheritance follows the root conversation base model, not an intermediate parent's specialized model. Freeze role version, model and capabilities at input admission. Edits and switching affect future inputs; existing children retain their creation model. An unavailable explicit model must not silently fall back.

Effective tools are bounded by globally enabled capabilities, session authorization and agent selection; delegation also respects the caller's delegable scope. Being callable does not grant permission to delegate further. Delegation tools, depth and concurrency rules still apply. A read-only prompt is not filesystem isolation: shell access needs actual permission enforcement.

## 4. Presets and interaction

| Preset | Output | Suggested initial capabilities |
| --- | --- | --- |
| Requirements Planning | Goals, scope, questions, task breakdown and acceptance criteria | Read and search |
| Coding | Implementation, changes and validation results | Read, edit and necessary commands |
| Review | Located findings, impact and evidence | Read and search; no default fixes |
| Testing | Test design, execution and accurate result status | Read and test commands; editing required to write tests |

All inherit the main model. Do not force every task through four stages. Preserve other existing presets and user agents. The composer provides search, default assistant, presets, user agents, recents, create and manage. Canceling creation preserves the draft. Switching while busy says “Applies to the next message”; admitted work stays unchanged. History retains its original agent, switching does not erase context, and deleting a template does not delete history.

Delegation: the model proposes an eligible role; the host validates identity, version, model, tools, permissions and limits; existing Harness creates the instance and owns results, cancellation and recovery. Do not introduce another scheduler or completion authority.

## 5. Feature removal

Remove video-generation entry points, model choices, dedicated tools, test actions and workflows, preserving shared services needed by image generation. Remove Call navigation, realtime UI, start/hang-up actions, dedicated connections and routes. Handle restored layouts pointing at the removed page. Release microphone, playback, requests and connections when exiting active calls.

Remove shared dependencies only after checking other consumers. Disable obsolete dedicated settings without automatically deleting media, history or credentials. This is not a new global prohibition on user-installed third-party tools capable of generating video.

## 6. Import versus sharing

Import copies an independently managed version into CodeBuddy. Sharing references the original skill directory and detects changes, while CodeBuddy owns activation and permissions. Support both for skills; initially import MCP configuration with explicit diff refresh, rather than letting two applications write the same configuration.

Flow: read-only discovery → inspect sources/compatibility/conflicts → select items → preview import/reference → enable individually → assign capabilities to agents. New imports remain pending activation. Scanning must not execute scripts, launch servers, install dependencies or log in. Before enabling MCP, show command/URL, working directory and required environment variables; list tools after connection validation.

Candidate locations include user/project `.agents/skills`, the actual Codex skill root, legacy `.codex/skills` where applicable and manually added directories. Support custom roots and restrict project discovery to selected/trusted workspaces. Deduplicate canonical paths, prevent link cycles and show same-name content conflicts. Reimporting identical versions is idempotent; partial failures can be retried.

Compatibility targets are local `SKILL.md` directories with relative resources and mappable stdio/HTTP MCP configuration. See the official [skill format](https://learn.chatgpt.com/docs/build-skills) and [MCP configuration](https://learn.chatgpt.com/docs/extend/mcp?surface=cli). These formats do not imply portability of Codex built-in tools, cloud connectors, subscriptions or login sessions.

Mark skills needing unavailable host-specific tools as requiring adaptation. Do not copy login tokens or expose secrets in ordinary logs. Unsupported MCP fields, approval settings or tool restrictions must not be silently dropped; mark unsafe mappings incompatible. Show missing or changed shared sources. Running work retains loaded versions; future use follows the chosen update policy. Disabling a service must not broaden an agent's tool access.

## 7. Architecture, migration and sequencing

Merging UI alone retains configuration drift; replacing the execution framework adds unnecessary risk. Extend existing agent-profiles as the definition owner. Providers continue owning connections, Harness execution facts, and skill catalog skill discovery. Revise authority documentation only when implementation is approved.

Sequence: unify versioned contracts → merge management, presets and selection → remove video/calling → implement imports and sharing. Preserve legacy ID mappings, models, tool restrictions and historical snapshots. Do not merge by name. Migration must be retryable and retain old data on failure; avoid permanent dual writes. Exclude marketplaces, cloud sync, scheduled-task imports and complete Codex plugin compatibility from the first phase.

## 8. Acceptance and open decisions

Verify consistent management entry points, restart persistence, legacy data, direct and delegated preset use, delegation denial, model inheritance/overrides/unavailability, switching during execution, tool enforcement and draft/history preservation. Confirm Call UI and service removal, valid restored layouts, functioning speech input/read-aloud, unavailable dedicated video generation, and preserved images/historical video.

Import checks cover nonexecuting scans, duplicate imports, conflicts, missing paths, links, missing authentication, unsupported configuration and unchanged source-app files. Run contract/migration and component tests before end-to-end acceptance in a real desktop built from the changed checkout; record source identity and actual results.

Before implementation, settle model precedence, default delegation switches and shared-skill update policy. This delivery only adds three language versions of the proposal. No product changes, migration, builds or product tests were performed; no commit, push or branch was created. The screenshot's error is not a separate bug-fix request.

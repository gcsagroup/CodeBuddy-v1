# Agents and teams

[简体中文](agents-and-teams.zh-CN.md) · [繁體中文](agents-and-teams.zh-TW.md) · English

Open **Agents and teams** in the sidebar. You can write a draft before browsing. Search by name, purpose or tag. Open a card for details and examples, then press Esc to return. Browsing does not dispatch work. Select a role or team, check the identity and mode in the composer, and send when ready. Choosing an example adds it to your draft.

## 35 built-in roles

Categories filter built-in templates only. Your saved agents remain in their own section. Search covers both sections. Choose **All** to search across categories.

|Category|Built-in roles|
|---|---|
|Development (8)|Senior Developer, Frontend Developer, Software Architect, Desktop App Engineer, Mobile App Developer, Database Optimizer, Git Workflow Specialist, Codebase Guide|
|Testing & review (5)|QA Engineer, Code Reviewer, API Test Engineer, Performance Engineer, Test Automation Engineer|
|AI engineering (4)|Prompt Engineer, MCP Developer, RAG Engineer, Multi-Agent Architect|
|Office & data (7)|Data Analyst, Technical Writer, Office Document Specialist, Meeting Notes Assistant, Executive Summary Writer, Research Synthesist, Data Visualization Specialist|
|Design & media (5)|UI Designer, Content Creator, AI Image Prompt Designer, Short Video Editor, UX Researcher|
|Product & marketing (6)|Product Manager, Delivery Lead, Xiaohongshu Strategist, WeChat Official Account Editor, Douyin Strategist, User Feedback Analyst|

The first page of candidates for new tasks gives priority to up to seven personal agents. More roles are available through search and pagination. Templates use the current model, tools and permissions. Existing conversations and saved copies keep their original definitions.

|Goal|Role|Example request|
|---|---|---|
|Prepare a meeting brief|Meeting Notes Assistant and Office Document Specialist|Extract decisions and open questions, then use the confirmed material to make a five-slide presentation.|
|Check edge cases|Code Reviewer|Review only. When could pagination skip an item?|
|Check compatibility|API Test Engineer|Test the changed response against an older client with valid and invalid samples.|
|Measure latency|Performance Engineer|Compare search under matching conditions and show the raw timings.|
|Write runnable documentation|Technical Writer|Check the actual entry point and flag any unverified steps in the setup guide.|

The UI Designer identifies usability issues. The Frontend Developer addresses obscured controls, focus and error recovery. The QA Engineer checks the interface, actual results and data after a restart separately. Senior Developer, Product Manager, Data Analyst, Content Creator, Delivery Lead and Software Architect remain available.

## 4 built-in teams

- **UI Improvement Team**. The UI Designer leads frontend development and QA. Ask for a review without edits or a before-and-after comparison.
- **Release Readiness Team**. The Delivery Lead requests code, API, performance, documentation and QA checks based on risk. Expect blockers, untested areas and release notes. Publishing is never automatic.
- **Development Team**. The Delivery Lead coordinates implementation and independent QA. Product and architecture specialists join as needed.
- **Troubleshooting Team**. The Senior Developer coordinates reproduction, counterexamples and retesting. A performance specialist can help investigate delays.

With **Lead delegation**, the lead assigns work as needed and summarizes results. **Team collaboration** also shows handoffs, member messages and acceptance under **Progress**. Both modes can use extra tokens. The configured count includes the lead. Actual participation depends on the task. A reply or an ended turn alone does not establish acceptance.

When a task changes hands, expand **Handoff** to see who transferred it, who took over, why, and the task revision at the time. The latest handoff remains visible after submission and acceptance. Acceptance applies to the current delivery.

Use Stop during execution. Once the team has settled and required checks pass, hover or focus the selection with Tab and choose × to continue solo in the same conversation. Resolve pending tasks or invalidated evidence first.

Reworked files need fresh acceptance. Earlier reviews retain the version they checked; acceptance of newer files does not turn an old review into current evidence. Accepted tasks with an outdated final review still show **Verification needed**. Editing a completed goal or continuing the chat does not restart it. A new delivery uses a new goal while preserving the earlier history. Leaving the team to chat solo does not certify final acceptance.

When switching roles or teams, you may see **Start a new task with this selection**. Check the name, then click or press Enter to confirm. A selected example fills the new draft for you to edit and send. The original conversation keeps its draft, members, messages and review records. Press Esc in the details dialog to cancel. If you change the search filters or open Customize, select the role or team again.

Built-in presets are read-only. Customize and save to create an independent copy. Existing copies, avatars, model settings and history are preserved. Presets inherit the conversation’s model and permissions. They never switch models automatically or grant additional access.

After editing a preset, return to Overview and choose an example. Select it again to clear it. A copy is created when you choose **Save and apply**. Cancelling a new task afterwards keeps the saved copy in your library.

The four new roles adapt working methods from Agency Agents. See the [source files, revision and adaptations](../runtime/harness/skills/agent-presets/agency-agents.json) and [full MIT license](../runtime/harness/skills/agent-presets/LICENSE.agency-agents.txt).

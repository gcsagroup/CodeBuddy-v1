import { AGENT_DRAFT_SCHEMA, CUSTOM_AGENT_DRAFT_SCHEMA, READ_AGENT_DRAFT_SCHEMA, UPDATE_AGENT_DRAFT_SCHEMA,
  normalizeCustomAgentProposal, publicAgentDraftProfile, assertDraftFields } from './agent-draft-schema.mjs';
import { createAgentDraft, readAgentDraft, updateAgentDraft } from './agent-teams.mjs';

export const AGENT_DRAFT_TOOL_NAMES = ['read_agent_catalog', 'propose_agent_configuration',
  'propose_custom_agent', 'read_agent_draft', 'update_agent_draft'];

function draftReceipt(draft) {
  const profile = draft.profiles[0];
  return { kind: 'agent_configuration_draft', version: 1, candidateId: draft.id, revision: draft.revision, status: draft.status,
    name: draft.teams[0]?.name ?? profile.name, newAgents: draft.profiles.length, newTeams: draft.teams.length,
    source: { sessionId: draft.sessionId, callId: draft.origin.callId },
    ...(!draft.teams.length && profile ? { preview: { avatar: profile.avatar.startsWith('data:') ? undefined : profile.avatar, prompt: profile.prompt.slice(0, 180),
      skills: profile.skills, ...(profile.inference ? { inference: profile.inference } : {}) } } : {}),
    guidance: draft.status === 'pending' ? '配置草稿已生成，可从聊天配置卡检查、调整并确认保存。尚未入库、应用或执行。'
      : draft.status === 'applied' ? '此草稿已由用户保存；不要另建副本。保存不代表选用或执行。' : '此草稿已丢弃，未重新创建。' };
}

export function agentDraftTools({ session, store, catalog }) {
  const admit = context => {
    context.signal.throwIfAborted();
    if (context.sessionId !== session.id) throw new Error('Agent candidates belong to their originating root chat');
  };
  return [{
    name: AGENT_DRAFT_TOOL_NAMES[0], rootOnly: true,
    description: 'Read existing agents, usable model/skill references and this chat\'s pending drafts. For a requested reusable custom agent, consult agent-creator when available and discover propose_custom_agent. Use read_agent_draft/update_agent_draft for an existing pending draft. Metadata grants no execution or installation permission.',
    annotations: { readOnlyHint: true, destructiveHint: false },
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    async execute(_input, context) {
      admit(context); const result = await catalog(); admit(context);
      return { agents: result.agents ?? [], skills: result.skills, models: result.models,
        drafts: (store.read(['agentConfigurationDrafts']).agentConfigurationDrafts ?? [])
          .filter(draft => draft.sessionId === session.id && draft.status === 'pending')
          .map(draft => ({ id: draft.id, revision: draft.revision, name: draft.teams[0]?.name ?? draft.profiles[0]?.name })),
      };
    },
  }, {
    name: AGENT_DRAFT_TOOL_NAMES[1], rootOnly: true, agentDraftProposal: true,
    description: 'Compatibility entry for agent/team candidates using local keys and existing id/revision references. For a new custom agent prefer propose_custom_agent. Saves a candidate only; the user reviews its chat card. Never publishes, selects, starts or installs.',
    inputSchema: AGENT_DRAFT_SCHEMA,
    async execute(input, context) {
      admit(context);
      const draft = await createAgentDraft(store, input, context, catalog);
      return draftReceipt(draft);
    },
  }, {
    name: 'propose_custom_agent', rootOnly: true, agentDraftProposal: true,
    description: 'Prepare one reusable custom agent for a user who asked to create it. Use real skill/model references from read_agent_catalog; omit optional choices to inherit defaults. Basic tools are system-managed. Clear requests can be completed in one proposal. Saves only a reviewable draft, not a public agent or selection.',
    inputSchema: CUSTOM_AGENT_DRAFT_SCHEMA,
    async execute(input, context) {
      admit(context); const { proposal, avatarOption } = normalizeCustomAgentProposal(input);
      return draftReceipt(await createAgentDraft(store, proposal, context, catalog, avatarOption));
    },
  }, {
    name: 'read_agent_draft', rootOnly: true,
    description: 'Read the latest pending configuration before adjusting the same custom-agent draft. Only drafts owned by this root chat are readable here. Read-only; no installation or publication.',
    annotations: { readOnlyHint: true, destructiveHint: false }, inputSchema: READ_AGENT_DRAFT_SCHEMA,
    async execute(input, context) {
      admit(context); assertDraftFields(input, ['id'], 'candidate read');
      const draft = readAgentDraft(store, input.id);
      if (draft.sessionId !== session.id) throw new Error('Candidate belongs to another originating chat');
      return { candidateId: draft.id, revision: draft.revision, status: draft.status,
        source: { sessionId: draft.sessionId, callId: draft.origin.callId },
        ...(draft.profiles.length === 1 && !draft.teams.length ? { profile: publicAgentDraftProfile(draft.profiles[0]) } : { singleAgent: false }) };
    },
  }, {
    name: 'update_agent_draft', rootOnly: true, agentDraftProposal: true,
    description: 'Adjust the same pending custom-agent draft when the user requests a change. Read it first, use its id and revision, and supply only changed public fields. Omitted fields are preserved; inference:null clears model preferences. Does not save a public agent or modify running roles.',
    inputSchema: UPDATE_AGENT_DRAFT_SCHEMA,
    async execute(input, context) {
      admit(context);
      const receipt = await updateAgentDraft(store, input, context, catalog);
      return { kind: 'agent_configuration_draft', version: 1, newAgents: 1, newTeams: 0, ...receipt };
    },
  }];
}

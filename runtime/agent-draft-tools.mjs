import { AGENT_DRAFT_SCHEMA, CUSTOM_AGENT_DRAFT_SCHEMA, READ_AGENT_DRAFT_SCHEMA, UPDATE_AGENT_DRAFT_SCHEMA,
  teamProposal, normalizeCustomAgentProposal, publicAgentDraftProfile, selectedServices, assertDraftFields } from './agent-draft-schema.mjs';
import { createAgentDraft, readAgentDraft, updateAgentDraft } from './agent-teams.mjs';

export const AGENT_DRAFT_TOOL_NAMES = ['read_agent_catalog', 'propose_agent_configuration',
  'propose_custom_agent', 'read_agent_draft', 'update_agent_draft'];

function publicTeam(team) {
  const position = ({ id, role, duty, overrides }) => ({ id, role, duty, ...(overrides.name !== undefined ? { name: overrides.name } : {}), ...selectedServices(overrides), ...(overrides.skills ? { skills: overrides.skills } : {}), ...(overrides.inference ? { inference: overrides.inference } : {}) });
  const { name, description, instructions, tags, examples, main, members } = team;
  return { name, description, instructions, tags, examples, main: position(main), members: members.map(position) };
}

function draftReceipt(draft) {
  const profile = draft.profiles[0];
  return { kind: 'agent_configuration_draft', version: 1, candidateId: draft.id, revision: draft.revision, status: draft.status,
    name: draft.teams[0]?.name ?? profile.name, newAgents: draft.profiles.length, newTeams: draft.teams.length,
    source: { sessionId: draft.sessionId, callId: draft.origin.callId },
    ...(!draft.teams.length && profile ? { preview: { ...(profile.avatar.startsWith('data:') ? {} : { avatar: profile.avatar }), prompt: profile.prompt.slice(0, 180),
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
    description: 'Read existing agents, usable model, skill and MCP references and this chat\'s pending drafts. Consult agent-creator. Discover propose_agent_configuration for a reusable team or propose_custom_agent for one agent. Use read_agent_draft/update_agent_draft for an existing pending draft. Metadata grants no execution or installation permission.',
    annotations: { readOnlyHint: true, destructiveHint: false },
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    async execute(_input, context) {
      admit(context); const result = await catalog(); admit(context);
      return { agents: result.agents ?? [], skills: result.skills, models: result.models,
        mcpServers: (result.mcpServers ?? []).filter(server => !server.disabled)
          .map(({ name, description }) => ({ name, description: description ?? '' })),
        drafts: (store.read(['agentConfigurationDrafts']).agentConfigurationDrafts ?? [])
          .filter(draft => draft.sessionId === session.id && draft.status === 'pending')
          .map(draft => ({ id: draft.id, revision: draft.revision, name: draft.teams[0]?.name ?? draft.profiles[0]?.name, kind: draft.teams.length ? 'team' : 'agent' })),
      };
    },
  }, {
    name: AGENT_DRAFT_TOOL_NAMES[1], rootOnly: true, agentDraftProposal: true,
    description: 'Propose one reusable team after read_agent_catalog. Reference suitable roles by {id,revision}; define missing specialists in profiles with a local key and reference them by {key}. Use profiles:[] when reusing all. Assign distinct duties. Choose relevant skills and mcpSelection per role. Use overrides for team-only choices on reused roles. For team-only model choices on reused roles set overrides.inference with the catalog model and thinkingEffort. For one agent prefer propose_custom_agent. Saves a candidate only; the user reviews its chat card. Never publishes, selects, starts or installs.',
    inputSchema: AGENT_DRAFT_SCHEMA,
    async execute(input, context) {
      admit(context);
      const draft = await createAgentDraft(store, teamProposal(input), context, catalog, undefined,
        input.team ? input.profiles.map(item => item.profile.avatar ?? 'auto:professional') : undefined);
      return draftReceipt(draft);
    },
  }, {
    name: 'propose_custom_agent', rootOnly: true, agentDraftProposal: true,
    description: 'Prepare one reusable custom agent for a user who asked to create it. Check the full workflow against read_agent_catalog. Choose complementary skills and relevant mcpSelection, using real names only. Basic tools are system-managed. Clear requests can be completed in one proposal. Saves only a reviewable draft, not a public agent or selection.',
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
        ...(draft.profiles.length === 1 && !draft.teams.length ? { profile: publicAgentDraftProfile(draft.profiles[0]) } : { singleAgent: false,
          profiles: draft.profiles.map(publicAgentDraftProfile),
          team: publicTeam(draft.teams[0]) }) };
    },
  }, {
    name: 'update_agent_draft', rootOnly: true, agentDraftProposal: true,
    description: 'For a team send only changes.team with changed metadata, positions or new profile edits. Adjust the same pending draft when the user requests a change. Read it first, use its id and revision, and supply only changed public fields. Omitted fields are preserved; inference:null clears model preferences. Does not save a public agent or modify running roles.',
    inputSchema: UPDATE_AGENT_DRAFT_SCHEMA,
    async execute(input, context) {
      admit(context);
      const receipt = await updateAgentDraft(store, input, context, catalog);
      return { kind: 'agent_configuration_draft', version: 1, newAgents: receipt.newAgents ?? 1, newTeams: receipt.newTeams ?? 0, ...receipt };
    },
  }];
}

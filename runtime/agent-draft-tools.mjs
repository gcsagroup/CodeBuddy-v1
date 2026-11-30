import { AGENT_DRAFT_SCHEMA } from './agent-draft-schema.mjs';
import { createAgentDraft } from './agent-teams.mjs';

export const AGENT_DRAFT_TOOL_NAMES = ['read_agent_catalog', 'propose_agent_configuration'];

export function agentDraftTools({ session, store, catalog }) {
  const admit = context => {
    context.signal.throwIfAborted();
    if (context.sessionId !== session.id) throw new Error('Agent candidates belong to their originating root chat');
  };
  return [{
    name: AGENT_DRAFT_TOOL_NAMES[0], rootOnly: true,
    description: 'Read saved agent references and locally configured skill/tool/model names for designing an agent or team (智能体/团队). To prepare an editable candidate, discover propose_agent_configuration by exact name. Metadata and discovery do not grant permission to use or install capabilities.',
    annotations: { readOnlyHint: true, destructiveHint: false },
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    async execute(_input, context) { admit(context); const result = await catalog(); admit(context); return result; },
  }, {
    name: AGENT_DRAFT_TOOL_NAMES[1], rootOnly: true, agentDraftProposal: true,
    description: 'Prepare one editable agent, or a team with up to eight new agents. Read read_agent_catalog first for existing references. New agents use local keys; existing agents use id/revision. Saves a candidate only. The user reviews it in 智能体与团队 → 待确认草稿 and explicitly saves it; this tool never publishes, selects, starts or installs anything.',
    inputSchema: AGENT_DRAFT_SCHEMA,
    async execute(input, context) {
      admit(context);
      const known = await catalog(); admit(context);
      const draft = await createAgentDraft(store, input, context, known);
      return { candidateId: draft.id, revision: draft.revision, status: draft.status,
        name: draft.teams[0]?.name ?? draft.profiles[0].name,
        newAgents: draft.profiles.length, newTeams: draft.teams.length,
        guidance: draft.status === 'pending' ? '候选已保存在“智能体与团队”的“待确认草稿”中。请用户检查和修改后确认保存；尚未创建公共智能体或团队，也未选用或启动。'
          : draft.status === 'applied' ? '此候选已由用户保存，不再创建副本；保存不代表已经选用或启动。' : '此候选已被丢弃，未重新创建。' };
    },
  }];
}

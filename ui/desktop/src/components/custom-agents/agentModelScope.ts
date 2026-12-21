import { agentRequest, teamRequest, type AgentCurrent, type AgentInference, type AgentProfile, type AgentPreset, type AgentTeam } from './agentApi';
import { getNextChatAgent, setNextChatAgent, type NextChatAgent } from '../../utils/nextChatAgent';

export interface AgentModelScope {
  key: string;
  draftKey?: string;
  scoped: boolean;
  inference?: AgentInference;
  current?: AgentCurrent;
  team?: AgentTeam;
  expected?: { revision: number; sourceKey: string };
  draft?: { token: NextChatAgent; choice: Exclude<NextChatAgent, string>; mainOverride?: AgentInference };
}
export async function readAgentModelScope(sessionId: string | null): Promise<AgentModelScope> {
  if (sessionId) {
    const current = await agentRequest<AgentCurrent>('current', { sessionId });
    const selected = current.selection, configuration = selected.configuration;
    const sourceKey = configuration?.sourceKey ?? (selected.profile ? `${selected.profile.id}:${selected.profile.revision}` : 'default');
    return { key: JSON.stringify([sessionId, sourceKey, selected.revision]),
      draftKey: JSON.stringify([sessionId, sourceKey]),
      scoped: !selected.legacy && (configuration?.kind === 'team' || configuration?.kind === 'team-member' || selected.profile?.inference !== undefined),
      inference: selected.profile?.inference ?? (current.thinkingEffort ? { thinkingEffort: current.thinkingEffort } : undefined), current,
      ...(configuration?.kind === 'team' ? { team: configuration.team } : {}),
      expected: { revision: selected.revision, sourceKey } };
  }
  const token = getNextChatAgent();
  if (!token) return { key: 'global', scoped: false };
  let profile: AgentProfile, choice: Exclude<NextChatAgent, string>, draftTeam: AgentTeam | undefined;
  if (typeof token === 'string' || token.kind === 'agent') {
    const list = await agentRequest<{ profiles: AgentProfile[]; presets?: AgentPreset[] }>('list');
    const role = [...list.profiles, ...(list.presets ?? []).map(preset => preset.profile)].find(role => role.id === (typeof token === 'string' ? token : token.id));
    if (!role?.id || !role.revision || typeof token === 'object' && role.revision !== token.revision) throw new Error('所选智能体已更新或删除，请重新选择。');
    profile = role; choice = { kind: 'agent', id: role.id, revision: role.revision, ...(typeof token === 'object' && token.mainOverride ? { mainOverride: token.mainOverride } : {}) };
  } else {
    const list = await teamRequest<{ teams: AgentTeam[]; presets: AgentTeam[] }>('list');
    const team = [...list.teams, ...list.presets].find(team => team.id === token.id && team.revision === token.revision);
    const position = team && (token.slotId ? [team.main, ...team.members].find(slot => slot.id === token.slotId) : team.main);
    if (!position) throw new Error('所选团队已更新或删除，请重新选择。');
    if (!token.slotId) draftTeam = team;
    profile = { ...position.profile, ...position.overrides, inference: { ...position.profile.inference, ...position.overrides.inference } }; choice = token;
  }
  const scoped = choice.kind === 'team' || profile.inference !== undefined;
  return { key: JSON.stringify(['draft', choice]), scoped,
    ...(draftTeam ? { team: draftTeam } : {}),
    inference: { ...profile.inference, ...choice.mainOverride },
    draft: { token, choice, mainOverride: choice.mainOverride } };
}

export function updateAgentModelDraft(scope: AgentModelScope, inference: AgentInference): void {
  if (!scope.scoped || !scope.draft || getNextChatAgent() !== scope.draft.token) throw new Error('智能体选择已改变，请重新打开模型菜单。');
  setNextChatAgent({ ...scope.draft.choice, mainOverride: { ...scope.draft.mainOverride, ...inference } });
}

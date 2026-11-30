import { invalid } from './providers.mjs';
import { DEFAULT_AGENT_TEAMS } from './agent-team-presets.mjs';
import { agentProfileChoiceFromState, saveAgentProfileInState, selectSessionAgentConfiguration } from './agent-profiles.mjs';
import { teamAgentConfiguration } from './agent-configurations.mjs';
import { savedAgentTeam, normalizeAgentTeamBatch, agentConfigurationDigest, effectiveTeamSlot } from './agent-team-schema.mjs';
export { savedAgentTeam, effectiveTeamSlot, validateAgentOverrides, agentConfigurationDigest } from './agent-team-schema.mjs';

export function agentTeamChoiceFromState(state, id) {
  const value = DEFAULT_AGENT_TEAMS.find(team => team.id === id) ?? state.agentTeams?.find(team => team.id === id);
  if (!value) throw invalid('Team no longer exists');
  return savedAgentTeam(value);
}
export function assertTeamSources(state, team) {
  for (const slot of [team.main, ...team.members]) agentProfileChoiceFromState(state, slot.profile.id);
}
export function agentTeamConfigurationChoice(state, input) {
  const team = agentTeamChoiceFromState(state, input.id);
  if (input.revision !== team.revision) throw invalid('Team changed; refresh before selecting');
  if (input.slotId === undefined) assertTeamSources(state, team);
  else {
    const slot = [team.main, ...team.members].find(slot => slot.id === input.slotId);
    if (!slot) throw invalid('This team position is unavailable');
    agentProfileChoiceFromState(state, slot.profile.id);
  }
  return teamAgentConfiguration(team, { slotId: input.slotId });
}
export function assertTeamConfigurationAvailable(store, configuration) {
  if (configuration.kind === 'agent') return;
  const state = store.read(['agentTeams', 'agentProfiles']);
  agentTeamChoiceFromState(state, configuration.team.id);
  const sources = configuration.kind === 'team-member' ? [configuration.slot] : [configuration.team.main, ...configuration.team.members];
  for (const slot of sources) agentProfileChoiceFromState(state, slot.profile.id);
}

function saveTeamInState(state, draft) {
  if (DEFAULT_AGENT_TEAMS.some(team => team.id === draft.id)) throw invalid('Built-in teams are read-only; save a custom copy');
  state.agentTeams ??= [];
  const index = state.agentTeams.findIndex(team => team.id === draft.id), previous = state.agentTeams[index];
  if (index < 0 && state.retiredAgentIds?.teams?.includes(draft.id)) throw invalid('This team identity was deleted; create a new team ID');
  if (draft.revision !== (previous?.revision ?? 0)) throw invalid('Team changed or was deleted; refresh before saving');
  const adopt = slot => {
    const latest = agentProfileChoiceFromState(state, slot.role.id);
    let profile;
    if (slot.copyFrom) {
      const source = agentTeamChoiceFromState(state, slot.copyFrom.teamId);
      if (source.revision !== slot.copyFrom.revision) throw invalid('The source team changed; refresh before copying');
      profile = [source.main, ...source.members].find(item => item.id === slot.copyFrom.slotId)?.profile;
    } else {
      profile = previous && [previous.main, ...previous.members].find(item => item.id === slot.id)?.profile;
      if (profile?.id !== slot.role.id || profile.revision !== slot.role.revision) profile = latest;
    }
    if (profile?.id !== slot.role.id || profile.revision !== slot.role.revision) throw invalid('The adopted role revision is unavailable; refresh or copy its saved team position');
    return { id: slot.id, profile, duty: slot.duty, overrides: slot.overrides };
  };
  const team = savedAgentTeam({ ...draft, revision: draft.revision + 1, main: adopt(draft.main), members: draft.members.map(adopt) });
  assertTeamSources(state, team);
  if (index < 0) state.agentTeams.push(team); else state.agentTeams[index] = team;
  return team;
}

export async function saveAgentTeamBatch(store, input) {
  const { profiles, teams } = normalizeAgentTeamBatch(input);
  const fingerprint = agentConfigurationDigest({ profiles, teams });
  return store.update(state => {
    state.agentConfigurationOperations ??= {};
    const prior = state.agentConfigurationOperations[input.operationId];
    if (prior) {
      if (prior.fingerprint !== fingerprint) throw invalid('This save operation already has different content');
      return structuredClone(prior.result);
    }
    const savedProfiles = profiles.map(profile => saveAgentProfileInState(state, profile, { create: true }));
    const savedTeams = teams.map(team => saveTeamInState(state, team));
    const result = { profiles: savedProfiles, teams: savedTeams };
    state.agentConfigurationOperations[input.operationId] = { fingerprint, result: structuredClone(result) };
    return structuredClone(result);
  }, ['agentProfiles', 'agentTeams', 'agentConfigurationOperations', 'retiredAgentIds']);
}

export async function agentTeamRequest(host, action, input) {
  if (action === 'list') {
    const state = host.store.read(['agentTeams', 'agentProfiles']);
    return { teams: (state.agentTeams ?? []).map(savedAgentTeam), presets: DEFAULT_AGENT_TEAMS.map(savedAgentTeam) };
  }
  if (action === 'save-batch') return saveAgentTeamBatch(host.store, input);
  if (action === 'position') {
    const configuration = agentTeamConfigurationChoice(host.store.read(['agentTeams', 'agentProfiles']), input);
    if (configuration.kind !== 'team-member') throw invalid('Choose a team position');
    return { profile: effectiveTeamSlot(configuration.slot) };
  }
  if (action === 'select') {
    const state = host.store.read(['agentTeams', 'agentProfiles']);
    return selectSessionAgentConfiguration(host, input, agentTeamConfigurationChoice(state, input));
  }
  if (action === 'delete') {
    if (DEFAULT_AGENT_TEAMS.some(team => team.id === input.id)) throw invalid('Built-in teams are read-only');
    await host.store.update(state => {
      const team = state.agentTeams?.find(team => team.id === input.id);
      if (team && input.expectedRevision !== team.revision) throw invalid('Team changed; refresh before deleting');
      if (team) {
        state.retiredAgentIds ??= {};
        state.retiredAgentIds.teams = [...new Set([...(state.retiredAgentIds.teams ?? []), team.id])];
      }
      state.agentTeams = (state.agentTeams ?? []).filter(team => team.id !== input.id);
    }, ['agentTeams', 'retiredAgentIds']);
    return {};
  }
  throw invalid('Unknown team operation');
}

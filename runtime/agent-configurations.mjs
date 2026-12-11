import { invalid } from './providers.mjs';
import { savedAgentProfile, validateAgentInference, validateAgentProfile } from './agent-profile-schema.mjs';
import { isAgentTeamId, savedAgentTeam, savedAgentTeamSlot, effectiveTeamSlot, agentConfigurationDigest } from './agent-team-schema.mjs';
import { savedAgentCatalog } from './agent-catalog.mjs';

export const agentProfileKey = profile => profile ? `${profile.id}:${profile.revision}` : 'default';
function savedMainRequest(input) {
  if (input === undefined) return undefined;
  const request = validateAgentInference(input);
  if (!request?.model || request.thinkingEffort == null) throw invalid('The adopted main model request is incomplete');
  return request;
}
export function roleAgentConfiguration(profile, { mainOverride, mainRequest, catalog } = {}) {
  const value = profile === null ? null : savedAgentProfile(profile);
  const sourceKey = agentProfileKey(value), override = validateAgentInference(mainOverride), request = savedMainRequest(mainRequest);
  const configuration = { kind: 'agent', sourceKey, profile: value,
    ...(override && Object.keys(override).length ? { mainOverride: override } : {}), ...(request ? { mainRequest: request } : {}),
    ...(catalog === undefined ? {} : { catalog: savedAgentCatalog(catalog) }) };
  if (configuration.mainOverride && !value) throw invalid('The default assistant uses the existing conversation model selection');
  if (request && !value?.inference) throw invalid('A legacy role cannot gain a new model request snapshot under its old identity');
  return { ...configuration, key: configuration.mainOverride || request || catalog !== undefined ? `agent:${sourceKey}:adopt:${agentConfigurationDigest(configuration)}` : sourceKey };
}
export function teamAgentConfiguration(team, { slotId, mainOverride, mainRequest, catalog, collaboration } = {}) {
  if (collaboration !== undefined && collaboration !== 'workgroup') throw invalid('Unknown team collaboration mode');
  if (collaboration && slotId !== undefined) throw invalid('Workgroup mode requires the whole team');
  const adopted = savedAgentTeam(team);
  if (slotId !== undefined && ![adopted.main, ...adopted.members].some(slot => slot.id === slotId))
    throw invalid('This team position is unavailable');
  if (slotId !== undefined) return teamPositionConfiguration(adopted,
    [adopted.main, ...adopted.members].find(slot => slot.id === slotId), mainOverride, mainRequest, catalog);
  const override = validateAgentInference(mainOverride);
  const sourceKey = `team:${adopted.id}:${adopted.revision}`;
  const configuration = { kind: 'team', sourceKey, team: adopted,
    ...(collaboration ? { collaboration } : {}),
    ...(override && Object.keys(override).length ? { mainOverride: override } : {}),
    ...(mainRequest === undefined ? {} : { mainRequest: savedMainRequest(mainRequest) }),
    ...(catalog === undefined ? {} : { catalog: savedAgentCatalog(catalog) }) };
  return { ...configuration, key: `${sourceKey}:adopt:${agentConfigurationDigest(configuration)}` };
}
function teamPositionConfiguration(team, position, mainOverride, mainRequest, catalog) {
  if (!isAgentTeamId(team?.id) || !Number.isSafeInteger(team.revision) || team.revision < 1) throw invalid('Invalid team position source');
  const identity = validateAgentProfile({ name: team.name, avatar: team.avatar, prompt: 'Team', skills: [], tools: [], mcpServers: [] });
  const slot = savedAgentTeamSlot(position), override = validateAgentInference(mainOverride);
  const sourceKey = `team:${team.id}:${team.revision}:slot:${slot.id}`;
  const configuration = { kind: 'team-member', sourceKey, team: { id: team.id, revision: team.revision, name: identity.name, avatar: identity.avatar }, slot,
    ...(override && Object.keys(override).length ? { mainOverride: override } : {}),
    ...(mainRequest === undefined ? {} : { mainRequest: savedMainRequest(mainRequest) }),
    ...(catalog === undefined ? {} : { catalog: savedAgentCatalog(catalog) }) };
  return { ...configuration, key: `${sourceKey}:adopt:${agentConfigurationDigest(configuration)}` };
}
export function withAgentMainRequest(configuration, mainRequest) {
  return configuration.kind === 'agent' ? roleAgentConfiguration(configuration.profile, { mainOverride: configuration.mainOverride, mainRequest, catalog: configuration.catalog })
    : configuration.kind === 'team-member' ? teamPositionConfiguration(configuration.team, configuration.slot, configuration.mainOverride, mainRequest, configuration.catalog)
    : teamAgentConfiguration(configuration.team, { mainOverride: configuration.mainOverride, mainRequest, catalog: configuration.catalog, collaboration: configuration.collaboration });
}
export function agentConfigurationPreferenceKey(configuration) {
  return configuration.mainRequest || configuration.catalog ? withAgentMainRequest(withAgentCatalog(configuration, undefined), undefined).key : configuration.key;
}
export function withAgentCatalog(configuration, catalog) {
  return configuration.kind === 'agent' ? roleAgentConfiguration(configuration.profile, { mainOverride: configuration.mainOverride, mainRequest: configuration.mainRequest, catalog })
    : configuration.kind === 'team-member' ? teamPositionConfiguration(configuration.team, configuration.slot, configuration.mainOverride, configuration.mainRequest, catalog)
    : teamAgentConfiguration(configuration.team, { mainOverride: configuration.mainOverride, mainRequest: configuration.mainRequest, catalog, collaboration: configuration.collaboration });
}
export function overrideAgentConfiguration(configuration, mainOverride) {
  if (configuration.kind === 'agent') return roleAgentConfiguration(configuration.profile, { mainOverride, catalog: configuration.catalog });
  return configuration.kind === 'team-member' ? teamPositionConfiguration(configuration.team, configuration.slot, mainOverride, undefined, configuration.catalog)
    : teamAgentConfiguration(configuration.team, { mainOverride, catalog: configuration.catalog, collaboration: configuration.collaboration });
}
export function savedAgentConfiguration(input) {
  if (input?.kind === 'agent') {
    const result = roleAgentConfiguration(input.profile, { mainOverride: input.mainOverride, mainRequest: input.mainRequest, catalog: input.catalog });
    if (input.key !== result.key || input.sourceKey !== result.sourceKey) throw invalid('Invalid saved agent configuration identity');
    return result;
  }
  if (!input || !['team', 'team-member'].includes(input.kind)) throw invalid('Unknown saved agent configuration');
  const result = input.kind === 'team-member' ? teamPositionConfiguration(input.team, input.slot, input.mainOverride, input.mainRequest, input.catalog)
    : teamAgentConfiguration(input.team, { mainOverride: input.mainOverride, mainRequest: input.mainRequest, catalog: input.catalog, collaboration: input.collaboration });
  if (result.kind !== input.kind || result.key !== input.key || result.sourceKey !== input.sourceKey)
    throw invalid('The saved team configuration does not match its immutable identity');
  return result;
}
export function agentConfigurationProfile(configuration) {
  if (configuration.kind === 'agent') return configuration.mainOverride
    ? savedAgentProfile({ ...configuration.profile, inference: { ...configuration.profile.inference, ...configuration.mainOverride } }) : configuration.profile;
  const slot = configuration.kind === 'team-member'
    ? configuration.slot
    : configuration.team.main;
  const profile = effectiveTeamSlot(slot);
  if (configuration.kind === 'team' && configuration.team.instructions)
    profile.prompt += '\n\nTeam collaboration instructions:\n' + configuration.team.instructions;
  if (configuration.mainOverride) profile.inference = { ...profile.inference, ...configuration.mainOverride };
  return savedAgentProfile(profile);
}
export function agentConfigurationMembers(configuration) {
  if (configuration.kind === 'team-member') return [];
  if (configuration.kind === 'agent') return configuration.profile
    ? [{ id: configuration.profile.id, profile: configuration.profile, sourceProfile: configuration.profile }] : [];
  return configuration.team.members.map(slot => ({ id: slot.id, duty: slot.duty, profile: effectiveTeamSlot(slot), sourceProfile: slot.profile }));
}
export function promoteAgentSelection(selection) {
  if (selection.version === 2) return selection;
  if (selection.version !== 1) throw invalid('Unsupported conversation agent selection version');
  const configurations = {};
  for (const [key, profile] of Object.entries(selection.profiles)) {
    const configuration = roleAgentConfiguration(profile);
    if (configuration.key !== key) throw invalid('The original role snapshot identity is invalid');
    configurations[key] = configuration;
  }
  return { version: 2, revision: selection.revision, selected: selection.selected, baseline: selection.baseline, configurations };
}

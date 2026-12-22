import { createHash } from 'node:crypto';
import { invalid } from './providers.mjs';
import { savedAgentProfile, validateAgentProfile, validateAgentInference } from './agent-profile-schema.mjs';

export const isAgentTeamId = value => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const fields = (value, names, label) => {
  if (!record(value) || Object.keys(value).some(key => !names.includes(key))) throw invalid(`Invalid ${label}`);
};
const text = (value, limit, label, required = false) => {
  if (typeof value !== 'string' || value.length > limit || (required && !value.trim())) throw invalid(`Invalid ${label}`);
  return value.trim();
};
const strings = (value, limit, label) => {
  if (!Array.isArray(value) || value.length > limit) throw invalid(`Invalid ${label}`);
  return [...new Set(value.map(item => text(item, 200, label, true)))];
};
const revision = value => Number.isSafeInteger(value) && value >= 1;
const canonical = value => Array.isArray(value) ? value.map(canonical) : record(value)
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
export const agentConfigurationDigest = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');

const overrideFields = ['name', 'avatar', 'prompt', 'skills', 'disabledSkills', 'tools', 'mcpServers', 'mcpTools', 'capabilities', 'capabilityModes', 'delegation', 'inference', 'tags'];
export function validateAgentOverrides(input = {}) {
  fields(input, overrideFields, 'team role overrides');
  if (Object.hasOwn(input, 'inference') && !record(input.inference)) throw invalid('Invalid team inference overrides');
  // Reuse the role owner's validation without making omitted fields overrides.
  const validated = validateAgentProfile({ name: 'Override', avatar: 'app-logo', prompt: 'Override', skills: [], tools: [], mcpServers: [], ...input });
  return Object.fromEntries(overrideFields.filter(key => Object.hasOwn(input, key)).map(key => [key,
    key === 'inference' ? validateAgentInference(input[key]) ?? {} : validated[key]]));
}
export function effectiveTeamSlot(slot) {
  const profile = savedAgentProfile(slot.profile), overrides = validateAgentOverrides(slot.overrides);
  const effective = { ...profile, ...overrides,
    ...(overrides.inference ? { inference: { ...profile.inference, ...overrides.inference } } : {}),
    ...(overrides.capabilityModes ? { capabilityModes: { ...profile.capabilityModes, ...overrides.capabilityModes } } : {}) };
  const duty = text(slot.duty, 4000, 'member responsibility');
  if (duty) effective.prompt += '\n\nTeam responsibility:\n' + duty;
  return savedAgentProfile(effective);
}
function slotIdentity(input) {
  if (typeof input !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(input)) throw invalid('Invalid team position');
  return input;
}
function metadata(input) {
  // Avatar validation is shared with the existing role form.
  const avatar = validateAgentProfile({ name: 'Team', prompt: 'Team', avatar: input.avatar, skills: [], tools: [], mcpServers: [] }).avatar;
  return { name: text(input.name, 80, 'team name', true), avatar,
    description: text(input.description ?? '', 512, 'team description'),
    instructions: text(input.instructions ?? '', 16000, 'team instructions'),
    tags: strings(input.tags ?? [], 16, 'team tags'), examples: strings(input.examples ?? [], 8, 'team examples') };
}
export function savedAgentTeamSlot(value) {
  if (!record(value)) throw invalid('Invalid saved team position');
  const result = { id: slotIdentity(value.id), profile: savedAgentProfile(value.profile), duty: text(value.duty ?? '', 4000, 'member responsibility'), overrides: validateAgentOverrides(value.overrides) };
  effectiveTeamSlot(result);
  return result;
}
export function savedAgentTeam(input) {
  if (!record(input) || !isAgentTeamId(input.id) || !revision(input.revision) || !Array.isArray(input.members) || input.members.length > 32)
    throw invalid('Invalid saved agent team');
  const seen = new Set();
  const slot = value => {
    const result = savedAgentTeamSlot(value), id = result.id;
    if (seen.has(id)) throw invalid('Duplicate team position');
    seen.add(id);
    return result;
  };
  const result = { id: input.id, revision: input.revision, ...metadata(input), main: slot(input.main), members: input.members.map(slot) };
  if (result.instructions) validateAgentProfile({ ...effectiveTeamSlot(result.main), prompt: effectiveTeamSlot(result.main).prompt + '\n\nTeam collaboration instructions:\n' + result.instructions });
  return result;
}
export function normalizeTeamDraft(input) {
  fields(input, ['id', 'revision', 'name', 'avatar', 'description', 'instructions', 'tags', 'examples', 'main', 'members'], 'team draft');
  if (!isAgentTeamId(input.id) || !Number.isSafeInteger(input.revision) || input.revision < 0 || !Array.isArray(input.members) || input.members.length > 32)
    throw invalid('Invalid team draft identity');
  const seen = new Set();
  const slot = value => {
    fields(value, ['id', 'role', 'duty', 'overrides', 'copyFrom'], 'team position');
    fields(value.role, ['id', 'revision'], 'team role reference');
    if (!isAgentTeamId(value.role.id) || !revision(value.role.revision)) throw invalid('Invalid team role reference');
    const id = slotIdentity(value.id);
    if (seen.has(id)) throw invalid('Duplicate team position');
    seen.add(id);
    let copyFrom;
    if (value.copyFrom !== undefined) {
      fields(value.copyFrom, ['teamId', 'revision', 'slotId'], 'team copy source');
      if (!isAgentTeamId(value.copyFrom.teamId) || !revision(value.copyFrom.revision)) throw invalid('Invalid team copy source');
      copyFrom = { teamId: value.copyFrom.teamId, revision: value.copyFrom.revision, slotId: slotIdentity(value.copyFrom.slotId) };
    }
    return { id, role: { id: value.role.id, revision: value.role.revision }, duty: text(value.duty ?? '', 4000, 'member responsibility'),
      overrides: validateAgentOverrides(value.overrides), ...(copyFrom ? { copyFrom } : {}) };
  };
  return { id: input.id, revision: input.revision, ...metadata(input), main: slot(input.main), members: input.members.map(slot) };
}

export function normalizeAgentTeamBatch(input) {
  fields(input, ['operationId', 'profiles', 'teams'], 'agent configuration save');
  if (!isAgentTeamId(input.operationId) || !Array.isArray(input.teams) || input.teams.length > 16 ||
      !Array.isArray(input.profiles ?? []) || (input.profiles ?? []).length > 32 || !(input.teams.length || input.profiles?.length))
    throw invalid('Invalid agent configuration save');
  const profiles = (input.profiles ?? []).map(value => {
    if (!isAgentTeamId(value?.id) || !Number.isSafeInteger(value.revision) || value.revision < 0) throw invalid('Draft agents need stable IDs and expected revisions');
    return { ...validateAgentProfile(value), id: value.id, revision: value.revision };
  });
  const teams = input.teams.map(normalizeTeamDraft);
  for (const values of [profiles, teams]) if (new Set(values.map(value => value.id)).size !== values.length) throw invalid('Duplicate save identity');
  return { operationId: input.operationId, profiles, teams };
}

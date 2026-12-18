import { invalid } from './providers.mjs';
import { validateAgentProfile, validateAgentInference } from './agent-profile-schema.mjs';
import { avatarOptions } from './agent-avatar-library.mjs';
import { AGENT_AVATARS } from './agent-presets.mjs';
import { normalizeTeamDraft, normalizeAgentTeamBatch, isAgentTeamId } from './agent-team-schema.mjs';

const profileFields = ['name', 'avatar', 'prompt', 'skills', 'tools', 'mcpServers', 'mcpTools', 'capabilities', 'capabilityModes', 'delegation', 'inference', 'tags'];
const teamFields = ['name', 'avatar', 'description', 'instructions', 'tags', 'examples', 'main', 'members'];
const object = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const list = { type: 'array', items: { type: 'string', maxLength: 200 }, maxItems: 1000 };
const reference = object({ id: { type: 'string' }, revision: { type: 'integer', minimum: 1 } }, ['id', 'revision']);
const inference = object({ model: { anyOf: [{ type: 'null' }, object({ providerId: { type: 'string' }, modelId: { type: 'string' } }, ['providerId', 'modelId'])] },
  thinkingEffort: { enum: [null, 'default', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] } });
export const PUBLIC_AGENT_DRAFT_FIELDS = ['name', 'description', 'avatar', 'prompt', 'skills', 'inference', 'tags'];
const publicProperties = {
  description: { type: 'string', maxLength: 180, description: 'One short user-facing sentence about what this agent helps with and delivers. No instructions.' },
  name: { type: 'string', minLength: 1, maxLength: 80 },
  avatar: { type: 'string', maxLength: 350000,
    description: 'Use a listed avatar or an existing uploaded PNG. Omit to preserve the current avatar.',
    anyOf: [{ enum: AGENT_AVATARS }, { pattern: '^data:image/png;base64,[A-Za-z0-9+/]+={0,2}$' }] },
  prompt: { type: 'string', minLength: 1, maxLength: 32000 }, skills: list,
  inference: { anyOf: [{ type: 'null' }, inference] },
  tags: { type: 'array', maxItems: 16, items: { type: 'string', minLength: 1, maxLength: 200 } },
};
export const CUSTOM_AGENT_DRAFT_SCHEMA = object({ profile: object({
  ...publicProperties,
  avatar: { ...publicProperties.avatar,
    description: 'Prefer the auto: family matching the role. Omit for a professional icon. Use a specific listed avatar when requested.',
    anyOf: [...publicProperties.avatar.anyOf, { enum: avatarOptions }] },
}, ['name', 'prompt']) }, ['profile']);
export const READ_AGENT_DRAFT_SCHEMA = object({ id: { type: 'string' } }, ['id']);
const teamFieldsSchema = {
  name: publicProperties.name, description: { type: 'string', maxLength: 512 },
  instructions: { type: 'string', maxLength: 16000 }, tags: list, examples: list,
};
const slotId = { type: 'string', pattern: '^[a-zA-Z0-9_-]{1,64}$' };
const duty = { type: 'string', maxLength: 4000 };
const teamChanges = object({
  ...teamFieldsSchema,
  positions: { type: 'array', maxItems: 33, description: 'Patch by slot id. For a new slot supply role or newProfile and duty. remove=true deletes a member.',
    items: object({ id: slotId, duty, role: reference, newProfile: CUSTOM_AGENT_DRAFT_SCHEMA.properties.profile,
      remove: { type: 'boolean' } }, ['id']) },
  profiles: { type: 'array', maxItems: 8, description: 'Edit only newly drafted profiles by id.',
    items: object({ id: { type: 'string' }, changes: object(publicProperties) }, ['id', 'changes']) },
});
export const UPDATE_AGENT_DRAFT_SCHEMA = object({ id: { type: 'string' },
  expectedRevision: { type: 'integer', minimum: 1 }, changes: object({ ...publicProperties, team: teamChanges }) }, ['id', 'expectedRevision', 'changes']);

export function publicAgentDraftProfile(profile) {
  return Object.fromEntries(['id', 'revision', ...PUBLIC_AGENT_DRAFT_FIELDS]
    .filter(key => Object.hasOwn(profile, key) && !(key === 'avatar' && profile.avatar.startsWith('data:'))).map(key => [key, structuredClone(profile[key])]));
}
export function normalizeCustomAgentProposal(input) {
  assertDraftFields(input, ['profile'], 'custom agent proposal');
  assertDraftFields(input.profile, PUBLIC_AGENT_DRAFT_FIELDS, 'custom agent fields');
  const { avatar, ...fields } = input.profile;
  const automatic = avatar === undefined || avatarOptions.includes(avatar);
  return { proposal: { profiles: [{ key: 'agent', profile: validateAgentProfile({
    skills: [], ...fields, avatar: automatic ? 'app-logo' : avatar, tools: [], mcpServers: [], capabilities: 'inherit',
  }) }] }, avatarOption: automatic ? avatar ?? 'auto:professional' : undefined };
}
export function applyAgentDraftChanges(profile, changes) {
  assertDraftFields(changes, PUBLIC_AGENT_DRAFT_FIELDS, 'candidate change fields');
  if (!Object.keys(changes).length) throw invalid('Candidate changes are required');
  const next = { ...profile, ...changes };
  if (Object.hasOwn(changes, 'inference')) {
    if (changes.inference === null) delete next.inference;
    else next.inference = { ...profile.inference, ...validateAgentInference(changes.inference) };
  }
  return { ...validateAgentProfile(next), id: profile.id, revision: profile.revision };
}
const position = object({ id: slotId,
  role: { anyOf: [reference, object({ key: slotId }, ['key'])] },
  duty, overrides: object({ name: publicProperties.name, tags: publicProperties.tags }) }, ['id', 'role', 'duty']);
export const AGENT_DRAFT_SCHEMA = object({
  profiles: { type: 'array', maxItems: 8, items: object({ key: slotId,
    profile: object({ ...CUSTOM_AGENT_DRAFT_SCHEMA.properties.profile.properties,
      tools: { type: 'array', maxItems: 0 }, mcpServers: { type: 'array', maxItems: 0 },
      mcpTools: { type: 'array', maxItems: 0 }, capabilities: { enum: ['inherit'] },
    }, ['name', 'prompt']) }, ['key', 'profile']) },
  team: object({ ...teamFieldsSchema, avatar: { type: 'string' },
    main: position, members: { type: 'array', minItems: 1, maxItems: 32, items: position } }, ['name', 'main', 'members']),
}, ['profiles']);

// The compatibility tool also accepts the old empty selectors. New model-generated
// teams use the same safe defaults as single-agent creation.
export function teamProposal(input) {
  if (!input?.team || !Array.isArray(input.profiles)) return input;
  if (!Array.isArray(input.team.members) || !input.team.members.length) throw invalid('A team needs at least one member');
  for (const slot of [input.team.main, ...input.team.members]) {
    if (typeof slot?.duty !== 'string' || !slot.duty.trim()) throw invalid('Each team position needs a responsibility');
    assertDraftFields(slot?.overrides ?? {}, ['name', 'tags'], 'team display overrides');
  }
  return { ...input, team: { avatar: 'app-logo', ...input.team },
    profiles: input.profiles.map(entry => {
      const profile = { ...entry?.profile };
      for (const key of ['tools', 'mcpServers', 'mcpTools'])
        if (Array.isArray(profile[key]) && !profile[key].length) delete profile[key];
      if (profile.capabilities === 'inherit') delete profile.capabilities;
      return { ...entry, profile: normalizeCustomAgentProposal({ profile }).proposal.profiles[0].profile };
    }) };
}

export function assertDraftFields(value, names, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !names.includes(key)))
    throw invalid(`Invalid ${label}`);
}
export function strictDraftProfile(value, identity = false) {
  assertDraftFields(value, [...profileFields, 'description', ...(identity ? ['id', 'revision'] : [])], 'candidate agent fields');
  return validateAgentProfile(value);
}
function strictPosition(value, local) {
  assertDraftFields(value, ['id', 'role', 'duty', 'overrides'], 'candidate team position');
  if (local && Object.hasOwn(value.role ?? {}, 'key')) {
    assertDraftFields(value.role, ['key'], 'candidate local reference');
    if (typeof value.role.key !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(value.role.key)) throw invalid('Invalid local agent key');
  } else assertDraftFields(value.role, ['id', 'revision'], 'candidate role reference');
  // Overrides use the role owner's field validators, but unknown fields must
  // be rejected before the legacy role compatibility path discards them.
  assertDraftFields(value.overrides ?? {}, profileFields, 'candidate position overrides');
}
export function normalizeAgentDraftProposal(input) {
  assertDraftFields(input, ['profiles', 'team'], 'agent candidate proposal');
  if (!Array.isArray(input.profiles) || input.profiles.length > 8 || (!input.team && input.profiles.length !== 1))
    throw invalid('Propose one agent or one team with at most eight new agents');
  const seen = new Set();
  const profiles = input.profiles.map(value => {
    assertDraftFields(value, ['key', 'profile'], 'candidate agent');
    if (typeof value.key !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(value.key) || seen.has(value.key)) throw invalid('Invalid or duplicate local agent key');
    seen.add(value.key);
    return { key: value.key, profile: strictDraftProfile(value.profile) };
  });
  let team;
  if (input.team !== undefined) {
    assertDraftFields(input.team, teamFields, 'candidate team');
    if (!Array.isArray(input.team.members)) throw invalid('Invalid candidate team members');
    const positions = [input.team.main, ...input.team.members];
    positions.forEach(value => strictPosition(value, true));
    // Validate metadata/positions using the existing team owner. Temporary
    // identities are validation-only; persisted identities are Host-assigned.
    const placeholder = '00000000-0000-0000-0000-000000000000';
    const map = value => {
      if (value.role.key !== undefined && !seen.has(value.role.key)) throw invalid('Unknown local agent key');
      return { ...value, role: value.role.key === undefined ? value.role : { id: placeholder, revision: 1 } };
    };
    const normalized = normalizeTeamDraft({ ...input.team, id: placeholder, revision: 0, main: map(input.team.main), members: input.team.members.map(map) });
    const restore = (slot, original) => ({ ...slot, role: { ...original.role } });
    const { id: _id, revision: _revision, ...metadata } = normalized;
    team = { ...metadata, main: restore(normalized.main, input.team.main), members: normalized.members.map((slot, index) => restore(slot, input.team.members[index])) };
  }
  return { profiles, ...(team ? { team } : {}) };
}

export function strictAgentDraftBatch(input) {
  assertDraftFields(input, ['operationId', 'id', 'expectedRevision', 'profiles', 'teams'], 'candidate save');
  if (!isAgentTeamId(input.id) || !Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 1 ||
      !Array.isArray(input.profiles) || input.profiles.length > 8 || !Array.isArray(input.teams) || input.teams.length > 1)
    throw invalid('Invalid candidate save');
  for (const value of input.profiles) strictDraftProfile(value, true);
  for (const value of input.teams) {
    assertDraftFields(value, [...teamFields, 'id', 'revision'], 'candidate team fields');
    if (!Array.isArray(value.members)) throw invalid('Invalid candidate members');
    [value.main, ...value.members].forEach(position => strictPosition(position, false));
  }
  return { ...normalizeAgentTeamBatch({ operationId: input.operationId, profiles: input.profiles, teams: input.teams }),
    id: input.id, expectedRevision: input.expectedRevision };
}

export function assertDraftCapabilityReferences(batch, catalog) {
  if (!catalog) return;
  const check = profile => {
    for (const key of ['skills', 'tools', 'mcpServers']) for (const name of profile[key] ?? []) {
      if (!catalog[key].some(item => item.name === name)) throw invalid(`Candidate references an unavailable ${key} entry: ${name}`);
    }
    const selected = profile.inference?.model;
    if (selected && !catalog.models.some(provider => provider.providerId === selected.providerId && provider.modelIds.includes(selected.modelId)))
      throw invalid('Candidate references an unavailable model connection or model');
    for (const name of profile.mcpTools ?? []) if (!catalog.mcpServers.some(server => name.startsWith(`mcp__${server.name}__`)))
      throw invalid(`Candidate references an unavailable MCP service for tool: ${name}`);
  };
  batch.profiles.forEach(check);
  for (const team of batch.teams) for (const slot of [team.main, ...team.members]) check(slot.overrides ?? {});
}

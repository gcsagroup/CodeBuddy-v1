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
export const UPDATE_AGENT_DRAFT_SCHEMA = object({ id: { type: 'string' },
  expectedRevision: { type: 'integer', minimum: 1 }, changes: object(publicProperties) }, ['id', 'expectedRevision', 'changes']);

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
const profileProperties = { name: { type: 'string', maxLength: 80 }, avatar: { type: 'string' }, prompt: { type: 'string', maxLength: 32000 },
  skills: list, tools: list, mcpServers: list, mcpTools: list, capabilities: { enum: ['inherit', 'selected'] },
  capabilityModes: object(Object.fromEntries(['skills', 'tools', 'mcpServers'].map(key => [key, { enum: ['inherit', 'selected'] }]))),
  delegation: { type: 'boolean' }, inference,
  tags: { type: 'array', maxItems: 16, items: { type: 'string', minLength: 1, maxLength: 200 } } };
const position = object({ id: { type: 'string', pattern: '^[a-zA-Z0-9_-]{1,64}$' },
  role: { anyOf: [reference, object({ key: { type: 'string', pattern: '^[a-zA-Z0-9_-]{1,64}$' } }, ['key'])] },
  duty: { type: 'string', maxLength: 4000 }, overrides: object(profileProperties) }, ['id', 'role']);
export const AGENT_DRAFT_SCHEMA = object({
  profiles: { type: 'array', maxItems: 8, items: object({ key: { type: 'string', pattern: '^[a-zA-Z0-9_-]{1,64}$' },
    profile: object({ ...profileProperties, description: publicProperties.description }, ['name', 'avatar', 'prompt', 'skills', 'tools', 'mcpServers']) }, ['key', 'profile']) },
  team: object({ name: { type: 'string', maxLength: 80 }, avatar: { type: 'string' }, description: { type: 'string', maxLength: 512 },
    instructions: { type: 'string', maxLength: 16000 }, tags: list, examples: list,
    main: position, members: { type: 'array', maxItems: 32, items: position } }, ['name', 'avatar', 'main', 'members']),
}, ['profiles']);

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

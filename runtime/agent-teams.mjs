import { validateAgentInference } from './agent-profile-schema.mjs';
import { invalid } from './providers.mjs';
import { randomUUID } from 'node:crypto';
import { chooseLibraryAvatar, avatarOptions } from './agent-avatar-library.mjs';
import { DEFAULT_AGENT_TEAMS } from './agent-team-presets.mjs';
import { agentProfileChoiceFromState, saveAgentProfileInState, selectSessionAgentConfiguration, sessionAgentConfiguration } from './agent-profiles.mjs';
import { teamAgentConfiguration } from './agent-configurations.mjs';
import { agentMemberBinding } from './agent-members.mjs';
import { savedAgentTeam, normalizeAgentTeamBatch, agentConfigurationDigest, effectiveTeamSlot, isAgentTeamId } from './agent-team-schema.mjs';
import { normalizeAgentDraftProposal, strictAgentDraftBatch, assertDraftFields, assertDraftCapabilityReferences, applyAgentDraftChanges, normalizeCustomAgentProposal, applyRecommendations } from './agent-draft-schema.mjs';
export { savedAgentTeam, effectiveTeamSlot, validateAgentOverrides, agentConfigurationDigest } from './agent-team-schema.mjs';

export function agentTeamChoiceFromState(state, id) {
  const value = DEFAULT_AGENT_TEAMS.find(team => team.id === id) ?? state.agentTeams?.find(team => team.id === id);
  if (!value) throw invalid('Team no longer exists', { teamId: id });
  return savedAgentTeam(value);
}
function teamProfileChoiceFromState(state, team, slot, reference = slot.profile) {
  try { return agentProfileChoiceFromState(state, reference.id); }
  catch (error) {
    if (error?.code === -32602) error.data = { ...error.data,
      teamId: team.id, teamRevision: team.revision, slotId: slot.id,
      profileId: reference.id, profileRevision: reference.revision };
    throw error;
  }
}
export function assertTeamSources(state, team) {
  for (const slot of [team.main, ...team.members]) teamProfileChoiceFromState(state, team, slot);
}
export function agentTeamConfigurationChoice(state, input) {
  const team = agentTeamChoiceFromState(state, input.id);
  if (input.revision !== team.revision) throw invalid('Team changed; refresh before selecting');
  if (input.slotId === undefined) assertTeamSources(state, team);
  else {
    const slot = [team.main, ...team.members].find(slot => slot.id === input.slotId);
    if (!slot) throw invalid('This team position is unavailable', { teamId: team.id, teamRevision: team.revision, slotId: input.slotId });
    teamProfileChoiceFromState(state, team, slot);
  }
  return teamAgentConfiguration(team, { slotId: input.slotId, collaboration: input.collaboration });
}
export function assertTeamConfigurationAvailable(store, configuration) {
  if (configuration.kind === 'agent') return;
  const state = store.read(['agentTeams', 'agentProfiles']);
  agentTeamChoiceFromState(state, configuration.team.id);
  const sources = configuration.kind === 'team-member' ? [configuration.slot] : [configuration.team.main, ...configuration.team.members];
  for (const slot of sources) teamProfileChoiceFromState(state, configuration.team, slot);
}

function saveTeamInState(state, draft) {
  if (DEFAULT_AGENT_TEAMS.some(team => team.id === draft.id)) throw invalid('Built-in teams are read-only; save a custom copy');
  state.agentTeams ??= [];
  const index = state.agentTeams.findIndex(team => team.id === draft.id), previous = state.agentTeams[index];
  if (index < 0 && state.retiredAgentIds?.teams?.includes(draft.id)) throw invalid('This team identity was deleted; create a new team ID');
  if (draft.revision !== (previous?.revision ?? 0)) throw invalid('Team changed or was deleted; refresh before saving');
  const adopt = slot => {
    const latest = teamProfileChoiceFromState(state, draft, slot, slot.role);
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

function savedOperation(state, operationId, fingerprint) {
    const prior = state.agentConfigurationOperations?.[operationId];
    if (prior) {
      if (prior.fingerprint !== fingerprint) throw invalid('This save operation already has different content');
      return structuredClone(prior.result);
    }
}
function saveBatchInState(state, batch, fingerprint, beforeSave) {
    const { operationId } = batch;
    state.agentConfigurationOperations ??= {};
    const prior = savedOperation(state, operationId, fingerprint);
    if (prior) return prior;
    beforeSave?.();
    const { profiles, teams } = batch;
    const savedProfiles = profiles.map(profile => saveAgentProfileInState(state, profile, { create: true }));
    const savedTeams = teams.map(team => saveTeamInState(state, team));
    const result = { profiles: savedProfiles, teams: savedTeams };
    state.agentConfigurationOperations[operationId] = { fingerprint, result: structuredClone(result) };
    return structuredClone(result);
}
export async function saveAgentTeamBatch(store, input) {
  const batch = normalizeAgentTeamBatch(input);
  const fingerprint = agentConfigurationDigest({ profiles: batch.profiles, teams: batch.teams });
  return store.update(state => saveBatchInState(state, batch, fingerprint),
    ['agentProfiles', 'agentTeams', 'agentConfigurationOperations', 'retiredAgentIds']);
}

function validateCandidate(state, batch, catalog) {
  assertDraftCapabilityReferences(batch, catalog);
  const check = structuredClone({ agentProfiles: state.agentProfiles, agentTeams: state.agentTeams, retiredAgentIds: state.retiredAgentIds });
  batch.profiles.forEach(profile => saveAgentProfileInState(check, profile, { create: true }));
  batch.teams.forEach(team => saveTeamInState(check, team));
}

function usedProfiles({ profiles, teams }) {
  if (!teams.length) return profiles;
  const team = teams[0];
  const references = new Set([team.main, ...team.members].map(slot => slot.role.id));
  return profiles.filter(profile => references.has(profile.id));
}

function checkCandidateIds(candidate, command) {
  for (const key of ['profiles', 'teams']) {
    const expected = candidate[key].map(value => value.id).sort(), actual = command[key].map(value => value.id).sort();
    if (JSON.stringify(expected) !== JSON.stringify(actual) || command[key].some(value => value.revision !== 0))
      throw invalid('Candidate object identities cannot be changed');
  }
}

function editTeam(candidate, input, state, native) {
  if (!native) {
    assertDraftFields(input.changes, ['profiles', 'teams'], 'team form');
    const { changes, ...identity } = input;
    const batch = strictAgentDraftBatch({ ...identity, ...changes });
    checkCandidateIds(candidate, batch);
    return batch;
  }
  assertDraftFields(input.changes, ['team'], 'team update');
  const patch = input.changes.team;
  assertDraftFields(patch, ['name', 'description', 'instructions', 'tags', 'examples', 'positions', 'profiles'], 'team changes');
  const { positions = [], profiles: edits = [], ...metadata } = patch;
  if (!Array.isArray(positions) || !Array.isArray(edits) || positions.length > 33 || edits.length > 8 ||
      (!positions.length && !edits.length && !Object.keys(metadata).length)) throw invalid('Invalid team changes');
  const team = { ...structuredClone(candidate.teams[0]), ...metadata };
  const profiles = [...candidate.profiles];
  const seen = new Set();
  for (const edit of edits) {
    assertDraftFields(edit, ['id', 'changes'], 'profile edit');
    const index = profiles.findIndex(profile => profile.id === edit.id);
    if (index < 0 || seen.has(edit.id)) throw invalid('Only a drafted role can be edited once per update');
    seen.add(edit.id);
    profiles[index] = applyAgentDraftChanges(profiles[index], edit.changes);
  }
  seen.clear();
  for (const change of positions) {
    assertDraftFields(change, ['id', 'role', 'newProfile', 'duty', 'inference', 'skills', 'mcpSelection', 'remove'], 'team position change');
    if (seen.has(change.id)) throw invalid('Duplicate position change');
    seen.add(change.id);
    let slot = [team.main, ...team.members].find(value => value.id === change.id);
    if (change.remove === true) {
      if (!slot || slot === team.main || Object.keys(change).length !== 2) throw invalid('Only an existing member can be removed');
      team.members = team.members.filter(item => item !== slot);
      continue;
    }
    if (change.remove !== undefined && change.remove !== false) throw invalid('Invalid removal');
    let role = change.role;
    if (change.newProfile !== undefined) {
      if (role !== undefined) throw invalid('Choose either a reference or a new role');
      const { proposal, avatarOption } = normalizeCustomAgentProposal({ profile: change.newProfile });
      const profile = { ...proposal.profiles[0].profile, id: randomUUID(), revision: 0 };
      if (avatarOption) profile.avatar = chooseLibraryAvatar(avatarOption, { ...state, agentProfiles: [...(state.agentProfiles ?? []), ...profiles] });
      profiles.push(profile);
      role = { id: profile.id, revision: 1 };
    }
    if (change.duty !== undefined && (typeof change.duty !== 'string' || !change.duty.trim()))
      throw invalid('Each team position needs a responsibility');
    if (role !== undefined) assertDraftFields(role, ['id', 'revision'], 'role reference');
    if (!slot) {
      if (!role || !change.duty?.trim?.()) throw invalid('New member needs a role and responsibility');
      slot = { id: change.id, duty: change.duty, role, overrides: {} };
      team.members.push(slot);
    } else {
      if (role && (role.id !== slot.role.id || role.revision !== slot.role.revision)) {
        slot.role = role;
        slot.overrides = {};
      }
      if (change.duty !== undefined) slot.duty = change.duty;
    }
    if (change.skills !== undefined) slot.overrides.skills = change.skills;
    if (change.mcpSelection !== undefined)
      Object.assign(slot.overrides, applyRecommendations({ mcpSelection: change.mcpSelection }, slot.overrides));
    if (change.inference === null) delete slot.overrides.inference;
    else if (change.inference !== undefined) {
      const patch = validateAgentInference(change.inference);
      slot.overrides.inference = { ...slot.overrides.inference, ...patch };
    }
  }
  if (!team.members.length) throw invalid('A team needs at least one member');
  return normalizeAgentTeamBatch({ operationId: randomUUID(), profiles, teams: [team] });
}

export async function createAgentDraft(store, input, context, catalog, avatarOption, teamAvatars) {
  const proposal = normalizeAgentDraftProposal(input);
  const fingerprint = agentConfigurationDigest(teamAvatars?.some(a => avatarOptions.includes(a)) ? { proposal, teamAvatars } : avatarOption && avatarOption !== 'auto:professional' ? { ...proposal, avatarOption } : proposal);
  if (typeof context.prepareAgentDraft !== 'function') throw invalid('Native candidate provenance is unavailable');
  const { origin, assertCurrent } = await context.prepareAgentDraft();
  assertCurrent();
  const sourceKey = agentConfigurationDigest(origin);
  const prior = store.read(['agentConfigurationDrafts']).agentConfigurationDrafts?.find(item => item.sourceKey === sourceKey);
  if (prior) {
    if (prior.fingerprint !== fingerprint) throw invalid('This native proposal already has different content');
    return structuredClone(prior);
  }
  const known = typeof catalog === 'function' ? await catalog() : catalog;
  return store.update(state => {
    assertCurrent();
    state.agentConfigurationDrafts ??= [];
    const sourceKey = agentConfigurationDigest(origin);
    const prior = state.agentConfigurationDrafts.find(item => item.sourceKey === sourceKey);
    if (prior) {
      if (prior.fingerprint !== fingerprint) throw invalid('This native proposal already has different content');
      return structuredClone(prior);
    }
    const identities = new Map(proposal.profiles.map(item => [item.key, randomUUID()]));
    const profiles = proposal.profiles.map(item => ({ ...item.profile, id: identities.get(item.key), revision: 0 }));
    // Resolve only once inside the draft transaction, after native replay detection.
    if (avatarOption) profiles[0].avatar = chooseLibraryAvatar(avatarOption, state);
    teamAvatars?.forEach((option, index) => {
      if (avatarOptions.includes(option)) profiles[index].avatar = chooseLibraryAvatar(option, {
        ...state, agentProfiles: [...(state.agentProfiles ?? []), ...profiles],
      });
    });
    const slot = value => ({ ...value, role: value.role.key === undefined ? value.role : { id: identities.get(value.role.key), revision: 1 } });
    const teams = proposal.team ? [{ ...proposal.team, id: randomUUID(), revision: 0,
      main: slot(proposal.team.main), members: proposal.team.members.map(slot) }] : [];
    const batch = normalizeAgentTeamBatch({ operationId: randomUUID(), profiles, teams });
    if (usedProfiles(batch).length !== profiles.length) throw invalid('Every new team role must have a position');
    validateCandidate(state, batch, known);
    const draft = { id: randomUUID(), revision: 1, status: 'pending', createdAt: new Date().toISOString(),
      sessionId: context.sessionId, origin, sourceKey, fingerprint, profiles: batch.profiles, teams: batch.teams };
    state.agentConfigurationDrafts.push(draft);
    return structuredClone(draft);
  }, ['agentConfigurationDrafts', 'agentProfiles', 'agentTeams', 'retiredAgentIds']);
}

function draftSaveCommand(input) {
  const command = strictAgentDraftBatch(input);
  const fingerprint = agentConfigurationDigest({ candidate: { id: command.id, revision: command.expectedRevision }, profiles: command.profiles, teams: command.teams });
  return { command, fingerprint };
}
export function assertAgentDraftSource(draft, source) {
  if (source === undefined) return;
  assertDraftFields(source, ['sessionId', 'callId'], 'candidate source');
  if (!draft || typeof source.sessionId !== 'string' || typeof source.callId !== 'string' ||
      draft.sessionId !== source.sessionId || draft.origin?.callId !== source.callId)
    throw invalid('Candidate source does not match the originating chat and call');
}
export function readAgentDraft(store, id, source) {
  const draft = store.read(['agentConfigurationDrafts']).agentConfigurationDrafts?.find(value => value.id === id);
  if (!draft) throw invalid('Candidate no longer exists');
  assertAgentDraftSource(draft, source);
  return structuredClone(draft);
}
function editCommand(input) {
  assertDraftFields(input, ['id', 'expectedRevision', 'changes', 'operationId'], 'candidate update');
  if (!isAgentTeamId(input.id) || !Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 1)
    throw invalid('Invalid candidate revision');
  if (input.operationId !== undefined && !isAgentTeamId(input.operationId)) throw invalid('Invalid candidate operation ID');
  return agentConfigurationDigest(input);
}
function priorDraftEdit(candidate, key, fingerprint) {
  const prior = candidate.updates?.find(value => value.key === key);
  if (!prior) return;
  if (prior.fingerprint !== fingerprint) throw invalid('This update operation already has different content');
  return structuredClone(prior.receipt);
}
// Pending edits and their receipts stay with the existing candidate owner. They
// do not publish profiles or change the original creation retry identity.
export async function updateAgentDraft(store, input, context, catalog) {
  const fingerprint = editCommand(input);
  let key, assertCurrent = () => {};
  if (context) {
    const prepared = await context.prepareAgentDraft();
    assertCurrent = prepared.assertCurrent;
    key = `native:${agentConfigurationDigest(prepared.origin)}`;
  } else {
    if (!input.operationId) throw invalid('Candidate operation ID is required');
    key = `human:${input.operationId}`;
  }
  assertCurrent();
  const observed = readAgentDraft(store, input.id);
  if (context && observed.sessionId !== context.sessionId) throw invalid('Candidate belongs to another originating chat');
  const replay = priorDraftEdit(observed, key, fingerprint);
  if (replay) return replay;
  const known = typeof catalog === 'function' ? await catalog() : catalog;
  return store.update(state => {
    assertCurrent();
    const candidate = state.agentConfigurationDrafts?.find(value => value.id === input.id);
    if (!candidate) throw invalid('Candidate no longer exists');
    if (context && candidate.sessionId !== context.sessionId) throw invalid('Candidate belongs to another originating chat');
    const prior = priorDraftEdit(candidate, key, fingerprint);
    if (prior) return prior;
    if (candidate.status !== 'pending') throw invalid('Only pending candidates can be updated');
    if (candidate.revision !== input.expectedRevision) throw invalid('Candidate changed; refresh before updating');
    if (candidate.teams.length) {
      const batch = editTeam(candidate, input, state, Boolean(context));
      batch.profiles = usedProfiles(batch);
      if (batch.profiles.length > 8) throw invalid('Too many new roles');
      validateCandidate(state, batch, known);
      candidate.profiles = batch.profiles;
      candidate.teams = batch.teams;
    } else {
      const profile = applyAgentDraftChanges(candidate.profiles[0], input.changes, !context);
      assertDraftCapabilityReferences({ profiles: [profile], teams: [] }, known);
      candidate.profiles = [profile];
    }
    candidate.revision++;
    const receipt = { candidateId: candidate.id, revision: candidate.revision, status: 'pending',
      name: candidate.teams[0]?.name ?? candidate.profiles[0].name,
      newAgents: candidate.profiles.length, newTeams: candidate.teams.length,
      changedFields: Object.keys(input.changes), source: { sessionId: candidate.sessionId, callId: candidate.origin.callId } };
    (candidate.updates ??= []).push({ key, fingerprint, receipt });
    return structuredClone(receipt);
  }, observed.teams.length ? ['agentConfigurationDrafts', 'agentProfiles', 'agentTeams', 'retiredAgentIds'] : ['agentConfigurationDrafts']);
}
export async function applyAgentDraft(store, input, catalog) {
  const { command, fingerprint } = draftSaveCommand(input);
  return store.update(state => {
    let candidate;
    return saveBatchInState(state, command, fingerprint, () => {
      candidate = state.agentConfigurationDrafts?.find(item => item.id === command.id);
      if (!candidate || candidate.status !== 'pending' || candidate.revision !== command.expectedRevision) throw invalid('Candidate changed; refresh before saving');
      checkCandidateIds(candidate, command);
      command.profiles = usedProfiles(command);
      assertDraftCapabilityReferences(command, catalog);
      for (const key of ['profiles', 'teams']) {
        const existing = key === 'profiles' ? state.agentProfiles : state.agentTeams;
        if (command[key].some(value => existing?.some(item => item.id === value.id))) throw invalid('Candidates can only create new definitions');
      }
      // Marking and definitions share one synchronous Store transaction. Stop
      // of the old model call does not revoke this later human confirmation.
      if (candidate.teams.length) {
        candidate.profiles = structuredClone(command.profiles);
        candidate.teams = structuredClone(command.teams);
      }
      candidate.status = 'applied'; candidate.revision++;
      candidate.operationId = command.operationId;
    });
  }, ['agentConfigurationDrafts', 'agentProfiles', 'agentTeams', 'agentConfigurationOperations', 'retiredAgentIds']);
}

export async function discardAgentDraft(store, input) {
  assertDraftFields(input, ['id', 'expectedRevision'], 'candidate discard');
  return store.update(state => {
    const candidate = state.agentConfigurationDrafts?.find(item => item.id === input.id);
    if (!candidate) throw invalid('Candidate no longer exists');
    if (candidate.status === 'pending') {
      if (candidate.revision !== input.expectedRevision) throw invalid('Candidate changed; refresh before discarding');
      candidate.status = 'discarded'; candidate.revision++;
    }
    return { draft: structuredClone(candidate) };
  }, ['agentConfigurationDrafts']);
}

async function agentDraftRequest(host, action, input) {
  if (action === 'drafts') return { drafts: (host.store.read(['agentConfigurationDrafts']).agentConfigurationDrafts ?? []).filter(item => item.status === 'pending') };
  if (action === 'draft') {
    const state = host.store.read(['agentConfigurationDrafts', 'agentConfigurationOperations', 'agentProfiles']);
    const draft = state.agentConfigurationDrafts?.find(item => item.id === input.id);
    if (!draft) throw invalid('Candidate no longer exists');
    assertAgentDraftSource(draft, input.source);
    const updateResult = input.operationId === undefined ? undefined : draft.updates?.find(value => value.key === `human:${input.operationId}`)?.receipt;
    const roleNames = {};
    for (const team of draft.teams) for (const slot of [team.main, ...team.members]) {
      if (draft.profiles.some(profile => profile.id === slot.role.id)) continue;
      try {
        const profile = agentProfileChoiceFromState(state, slot.role.id);
        if (profile.revision === slot.role.revision) roleNames[slot.role.id] = profile.name;
      } catch (error) {
        if (error?.code !== -32602) throw error; // Missing roles can be replaced during review.
      }
    }
    return { draft, ...(draft.teams.length && { roleNames }), ...(updateResult ? { updateResult: structuredClone(updateResult) } : {}),
      ...(draft.status === 'applied' && (input.operationId === undefined || input.operationId === draft.operationId)
        ? { result: state.agentConfigurationOperations?.[draft.operationId]?.result } : {}) };
  }
  if (action === 'update-draft') {
    const { source, ...command } = input;
    const draft = readAgentDraft(host.store, command.id, source);
    const fingerprint = editCommand(command);
    const prior = priorDraftEdit(draft, `human:${command.operationId}`, fingerprint);
    if (prior) return prior;
    if (!host.agentDraftCatalog) throw invalid('Candidate configuration catalog is unavailable');
    const cwd = draft.sessionId ? host.store.readSession(draft.sessionId, { fields: ['cwd'] })?.cwd : undefined;
    return updateAgentDraft(host.store, command, undefined, await host.agentDraftCatalog(cwd));
  }
  if (action === 'apply-draft') {
    const { source, ...save } = input;
    if (source !== undefined) readAgentDraft(host.store, save.id, source);
    const { command, fingerprint } = draftSaveCommand(save);
    const prior = savedOperation(host.store.read(['agentConfigurationOperations']), command.operationId, fingerprint);
    if (prior) return prior;
    if (!host.agentDraftCatalog) throw invalid('Candidate configuration catalog is unavailable');
    const draft = host.store.read(['agentConfigurationDrafts']).agentConfigurationDrafts?.find(item => item.id === input.id);
    const cwd = draft?.sessionId ? host.store.readSession(draft.sessionId, { fields: ['cwd'] })?.cwd : undefined;
    return applyAgentDraft(host.store, save, await host.agentDraftCatalog(cwd));
  }
  if (action === 'discard-draft') return discardAgentDraft(host.store, input);
}
export async function agentTeamRequest(host, action, input) {
  if (['drafts', 'draft', 'update-draft', 'apply-draft', 'discard-draft'].includes(action)) return agentDraftRequest(host, action, input);
  if (action === 'list') {
    const state = host.store.read(['agentTeams', 'agentProfiles']);
    return { teams: (state.agentTeams ?? []).map(savedAgentTeam), presets: DEFAULT_AGENT_TEAMS.map(savedAgentTeam) };
  }
  if (action === 'save-batch') return saveAgentTeamBatch(host.store, input);
  if (action === 'status') {
    const session = host.session(input.sessionId);
    if (session.readonlyHistory) return { state: null };
    if (sessionAgentConfiguration(session).collaboration !== 'workgroup') return { state: null };
    const state = await host.driver.teamState(session.id) ?? null;
    if (state) state.members = state.members.map(member => {
      const binding = agentMemberBinding(host.store, member.id);
      return binding?.memberRequest ? { ...member, slotId: binding.slotId, displayName: binding.profile.name, model: binding.memberRequest.model } : member;
    });
    if (state) {
      // Cold status reads do not prepare model/runtime settings. Resolve only
      // presentation fields from the same saved binding used by live members.
      const identity = value => {
        const binding = agentMemberBinding(host.store, value.sessionId);
        return binding ? { ...value, slotId: binding.slotId, displayName: binding.profile.name } : value;
      };
      state.tasks = state.tasks.map(task => ({ ...task,
        ...(task.owner ? { owner: identity(task.owner) } : {}),
        ...(task.independentReviewers ? { independentReviewers: task.independentReviewers.map(identity) } : {}),
      }));
    }
    return { state };
  }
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

import { invalid } from './providers.mjs';
import { randomUUID } from 'node:crypto';
import { DEFAULT_AGENT_TEAMS } from './agent-team-presets.mjs';
import { agentProfileChoiceFromState, saveAgentProfileInState, selectSessionAgentConfiguration, sessionAgentConfiguration } from './agent-profiles.mjs';
import { teamAgentConfiguration } from './agent-configurations.mjs';
import { agentMemberBinding } from './agent-members.mjs';
import { savedAgentTeam, normalizeAgentTeamBatch, agentConfigurationDigest, effectiveTeamSlot } from './agent-team-schema.mjs';
import { normalizeAgentDraftProposal, strictAgentDraftBatch, assertDraftFields, assertDraftCapabilityReferences } from './agent-draft-schema.mjs';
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
function saveBatchInState(state, { operationId, profiles, teams }, fingerprint, beforeSave) {
    state.agentConfigurationOperations ??= {};
    const prior = savedOperation(state, operationId, fingerprint);
    if (prior) return prior;
    beforeSave?.();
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

export async function createAgentDraft(store, input, context, catalog) {
  const proposal = normalizeAgentDraftProposal(input), fingerprint = agentConfigurationDigest(proposal);
  if (typeof context.prepareAgentDraft !== 'function') throw invalid('Native candidate provenance is unavailable');
  const { origin, assertCurrent } = await context.prepareAgentDraft();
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
    const slot = value => ({ ...value, role: value.role.key === undefined ? value.role : { id: identities.get(value.role.key), revision: 1 } });
    const teams = proposal.team ? [{ ...proposal.team, id: randomUUID(), revision: 0,
      main: slot(proposal.team.main), members: proposal.team.members.map(slot) }] : [];
    const batch = normalizeAgentTeamBatch({ operationId: randomUUID(), profiles, teams });
    assertDraftCapabilityReferences(batch, catalog);
    // Validate the whole prospective save against a detached configuration
    // snapshot; proposing never publishes definitions or a selection.
    const check = structuredClone({ agentProfiles: state.agentProfiles, agentTeams: state.agentTeams, retiredAgentIds: state.retiredAgentIds });
    batch.profiles.forEach(profile => saveAgentProfileInState(check, profile, { create: true }));
    batch.teams.forEach(team => saveTeamInState(check, team));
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
export async function applyAgentDraft(store, input, catalog) {
  const { command, fingerprint } = draftSaveCommand(input);
  return store.update(state => {
    let candidate;
    return saveBatchInState(state, command, fingerprint, () => {
      candidate = state.agentConfigurationDrafts?.find(item => item.id === command.id);
      if (!candidate || candidate.status !== 'pending' || candidate.revision !== command.expectedRevision) throw invalid('Candidate changed; refresh before saving');
      assertDraftCapabilityReferences(command, catalog);
      for (const key of ['profiles', 'teams']) {
        const expected = candidate[key].map(value => value.id).sort(), actual = command[key].map(value => value.id).sort();
        if (JSON.stringify(expected) !== JSON.stringify(actual) || command[key].some(value => value.revision !== 0)) throw invalid('Candidate object identities cannot be changed');
        const existing = key === 'profiles' ? state.agentProfiles : state.agentTeams;
        if (command[key].some(value => existing?.some(item => item.id === value.id))) throw invalid('Candidates can only create new definitions');
      }
      // Marking and definitions share one synchronous Store transaction. Stop
      // of the old model call does not revoke this later human confirmation.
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
    const state = host.store.read(['agentConfigurationDrafts', 'agentConfigurationOperations']);
    const draft = state.agentConfigurationDrafts?.find(item => item.id === input.id);
    if (!draft) throw invalid('Candidate no longer exists');
    return { draft, ...(draft.status === 'applied' ? { result: state.agentConfigurationOperations?.[draft.operationId]?.result } : {}) };
  }
  if (action === 'apply-draft') {
    const { command, fingerprint } = draftSaveCommand(input);
    const prior = savedOperation(host.store.read(['agentConfigurationOperations']), command.operationId, fingerprint);
    if (prior) return prior;
    if (!host.agentDraftCatalog) throw invalid('Candidate configuration catalog is unavailable');
    const draft = host.store.read(['agentConfigurationDrafts']).agentConfigurationDrafts?.find(item => item.id === input.id);
    const cwd = draft?.sessionId ? host.store.readSession(draft.sessionId, { fields: ['cwd'] })?.cwd : undefined;
    return applyAgentDraft(host.store, input, await host.agentDraftCatalog(cwd));
  }
  if (action === 'discard-draft') return discardAgentDraft(host.store, input);
}
export async function agentTeamRequest(host, action, input) {
  if (['drafts', 'draft', 'apply-draft', 'discard-draft'].includes(action)) return agentDraftRequest(host, action, input);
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
      return binding?.memberRequest ? { ...member, displayName: binding.profile.name, model: binding.memberRequest.model } : member;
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

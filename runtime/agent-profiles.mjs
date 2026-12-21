import path from 'node:path';
import { mkdir, realpath } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { invalid } from './providers.mjs';
import { workspaceIdentity } from './workspaces.mjs';
import { AGENT_AVATARS, DEFAULT_AGENT_PRESETS } from './agent-presets.mjs';
import { DEFAULT_AGENT_TEAMS } from './agent-team-presets.mjs';
import { savedAgentTeam } from './agent-team-schema.mjs';
import { savedAgentProfile, validateAgentProfile } from './agent-profile-schema.mjs';
import { agentProfileKey as profileKey, roleAgentConfiguration, savedAgentConfiguration, agentConfigurationProfile, promoteAgentSelection, overrideAgentConfiguration, agentConfigurationPreferenceKey } from './agent-configurations.mjs';
export { savedAgentProfile, validateAgentProfile, validateAgentInference, agentAllowsTool, agentCapabilityMode } from './agent-profile-schema.mjs';

export { AGENT_AVATARS };
export async function workspaceAgent(store, cwd) {
  const bindings = store.read(['agentWorkspaces']).agentWorkspaces ?? {};
  if (!Object.keys(bindings).length) return null;
  const canonical = workspaceIdentity(await realpath(cwd));
  const match = Object.entries(bindings).filter(([root]) => {
    const relative = path.relative(root, canonical);
    return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`));
  }).sort(([a], [b]) => b.length - a.length)[0];
  return match ? savedAgentProfile(match[1]) : null;
}

export function agentProfileChoice(store, id) {
  return agentProfileChoiceFromState(store.read(['agentProfiles']), id);
}
export function agentProfileChoiceFromState(state, id) {
  if (id === null) return null;
  const preset = DEFAULT_AGENT_PRESETS.find(item => item.profile.id === id);
  if (preset) return savedAgentProfile(preset.profile);
  const stored = (state.agentProfiles ?? []).find(item => item.id === id);
  if (!stored) throw invalid('Agent no longer exists');
  return savedAgentProfile(stored);
}

// Shared by the existing role form and an atomic team draft save. The same
// owner validates revisions; callers must execute inside Store.update.
export function saveAgentProfileInState(state, input, { create = false } = {}) {
  if (DEFAULT_AGENT_PRESETS.some(item => item.profile.id === input?.id)) throw invalid('Built-in agents are read-only; save a custom copy instead');
  const profile = validateAgentProfile(input);
  const id = input.id ?? randomUUID();
  if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) throw invalid('Invalid agent ID');
  state.agentProfiles ??= [];
  const index = state.agentProfiles.findIndex(p => p.id === id);
  const previous = state.agentProfiles[index];
  if (index < 0 && state.retiredAgentIds?.profiles?.includes(id)) throw invalid('This agent identity was deleted; create a new agent ID');
  if (input.id && index < 0 && (!create || input.revision !== 0)) throw invalid('Agent no longer exists');
  if (previous && input.revision !== previous.revision) throw invalid('Agent was edited elsewhere; refresh before saving');
  const saved = { ...profile, id, revision: (previous?.revision ?? 0) + 1 };
  if (index < 0) state.agentProfiles.push(saved); else state.agentProfiles[index] = saved;
  return saved;
}
export function createAgentSelection(profile, baseline = null) {
  return { version: 1, revision: 1, selected: profileKey(profile), baseline: profileKey(baseline),
    profiles: { [profileKey(baseline)]: baseline, [profileKey(profile)]: profile } };
}
export function createAgentConfigurationSelection(configuration, baseline = null) {
  const original = roleAgentConfiguration(baseline), selected = savedAgentConfiguration(configuration);
  return { version: 2, revision: 1, selected: selected.key, baseline: original.key,
    configurations: { [original.key]: original, [selected.key]: selected } };
}
export function sessionAgentSelection(session) {
  const selection = session.agentSelection;
  if (selection === undefined) return { revision: 0, profile: session.agentProfile ?? null, legacy: Boolean(session.agentProfile) };
  const entries = selection.version === 1 ? selection.profiles : selection.version === 2 ? selection.configurations : undefined;
  if (!Number.isSafeInteger(selection.revision) || selection.revision < 1 ||
      typeof selection.selected !== 'string' || !entries || Array.isArray(entries) ||
      typeof entries !== 'object' || !Object.hasOwn(entries, selection.selected))
    throw invalid('The conversation agent selection is invalid; restore its saved configuration');
  const value = entries[selection.selected];
  const configuration = selection.version === 2 ? savedAgentConfiguration(value) : roleAgentConfiguration(value);
  return { revision: selection.revision, profile: agentConfigurationProfile(configuration), legacy: false,
    ...(selection.version === 2 ? { configuration } : {}) };
}
export function sessionAgentConfiguration(session) {
  const selected = sessionAgentSelection(session);
  return selected.configuration ?? roleAgentConfiguration(selected.profile);
}
export function setSessionAgentMainOverride(session, mainOverride) {
  const selection = sessionAgentSelection(session), current = sessionAgentConfiguration(session);
  if (selection.legacy || current.kind === 'agent' && !current.profile?.inference) return false;
  const configuration = overrideAgentConfiguration(current, mainOverride);
  session.agentSelection = promoteAgentSelection(session.agentSelection);
  const prior = session.agentSelection.configurations[configuration.key];
  if (prior && !isDeepStrictEqual(savedAgentConfiguration(prior), configuration)) throw invalid('Main model override changed without a new identity');
  session.agentSelection.configurations[configuration.key] ??= structuredClone(configuration);
  if (session.agentSelection.selected !== configuration.key) {
    session.agentSelection.selected = configuration.key;
    session.agentSelection.revision++;
  }
  return true;
}

// This is input configuration, not a second execution journal. Admission and
// completion remain in the native Inbox/log; its rpcId identifies this snapshot.
export async function bindAgentInput(store, sessionId, requestId, { profile, configuration, baselineInputIds = [] } = {}) {
  if (typeof requestId !== 'string' || !requestId || requestId.length > 200) throw invalid('Invalid native input identity');
  return store.updateSession(sessionId, session => {
    session.agentInputs ??= {};
    // Record even ordinary in-flight inputs: the first role selection can
    // happen while that input is still preparing, before native Inbox sees it.
    if (!session.agentSelection && !(configuration?.catalog && !session.agentProfile)) {
      const baseline = session.agentProfile ?? null;
      session.agentInputs = { ...session.agentInputs, [requestId]: profileKey(baseline) };
      return baseline;
    }
    if (!session.agentSelection) {
      session.agentSelection = createAgentConfigurationSelection(roleAgentConfiguration(null));
      session.agentInputs = { ...Object.fromEntries(baselineInputIds.map(id => [id, 'default'])), ...session.agentInputs };
    }
    const selected = sessionAgentSelection(session);
    if (Object.hasOwn(session.agentInputs, requestId)) return agentInputProfile(session, requestId);
    if (session.agentSelection.version === 2 || configuration?.catalog || configuration?.mainRequest || configuration?.mainOverride || configuration?.kind !== undefined && configuration.kind !== 'agent') {
      session.agentSelection = promoteAgentSelection(session.agentSelection);
      const adopted = configuration !== undefined ? savedAgentConfiguration(configuration)
        : profile !== undefined ? roleAgentConfiguration(profile) : sessionAgentConfiguration(session);
      const prior = session.agentSelection.configurations[adopted.key];
      if (prior && !isDeepStrictEqual(savedAgentConfiguration(prior), adopted)) throw invalid('The input configuration changed without a new identity');
      session.agentSelection.configurations[adopted.key] ??= structuredClone(adopted);
      session.agentInputs = { ...session.agentInputs, [requestId]: adopted.key };
      return agentConfigurationProfile(adopted);
    }
    const value = configuration !== undefined ? agentConfigurationProfile(savedAgentConfiguration(configuration))
      : profile === undefined ? selected.profile : profile === null ? null : savedAgentProfile(profile);
    const key = profileKey(value);
    session.agentSelection.profiles[key] ??= value;
    session.agentInputs = { ...session.agentInputs, [requestId]: key };
    return value;
  }, { durable: true, omitUpdates: true });
}

export function agentInputProfile(session, requestId) {
  return agentConfigurationProfile(agentInputConfiguration(session, requestId));
}
export function agentInputConfiguration(session, requestId) {
  if (!session.agentSelection) return roleAgentConfiguration(session.agentProfile ?? null);
  sessionAgentSelection(session);
  const key = session.agentInputs?.[requestId];
  const entries = session.agentSelection.version === 2 ? session.agentSelection.configurations : session.agentSelection.profiles;
  if (key === undefined || !Object.hasOwn(entries, key))
    throw invalid('This native input has no saved agent configuration; its role was not guessed');
  return session.agentSelection.version === 2 ? savedAgentConfiguration(entries[key]) : roleAgentConfiguration(entries[key]);
}

export function agentBaselineProfile(session) {
  return agentConfigurationProfile(agentBaselineConfiguration(session));
}
export function agentBaselineConfiguration(session) {
  if (!session.agentSelection) return roleAgentConfiguration(session.agentProfile ?? null);
  sessionAgentSelection(session);
  const key = session.agentSelection.baseline;
  const entries = session.agentSelection.version === 2 ? session.agentSelection.configurations : session.agentSelection.profiles;
  if (!Object.hasOwn(entries, key)) throw invalid('The original conversation agent configuration is missing');
  return session.agentSelection.version === 2 ? savedAgentConfiguration(entries[key]) : roleAgentConfiguration(entries[key]);
}

export async function currentAgentSelection(host, sessionId) {
  const committedInputs = await host.driver.agentInputIds?.(sessionId, { committedOnly: true }) ?? [];
  // Read one detached configuration snapshot without cloning the transcript.
  const session = host.session(sessionId, { fields: ['agentProfile', 'agentSelection', 'agentInputs', 'thinkingEffort'] });
  const selection = sessionAgentSelection(session);
  const effectiveConfiguration = committedInputs.length ? agentInputConfiguration(session, committedInputs.at(-1)) : agentBaselineConfiguration(session);
  let unavailable = [];
  try { unavailable = await host.driver.mainAgentUnavailable?.(sessionId, selection.profile) ?? []; }
  catch { /* Availability hints cannot fail an already committed selection. */ }
  return { selection, effective: agentConfigurationProfile(effectiveConfiguration),
    ...(session.thinkingEffort ? { thinkingEffort: session.thinkingEffort } : {}),
    ...(session.agentSelection?.version === 2 ? { effectiveConfiguration } : {}),
    pending: agentConfigurationPreferenceKey(effectiveConfiguration) !== agentConfigurationPreferenceKey(sessionAgentConfiguration(session)), unavailable };
}

export async function selectSessionAgentConfiguration(host, input, configuration) {
  const session = host.session(input.sessionId);
  if (host.sessionMutations?.has(session.id)) throw invalid('Wait for the session change to finish');
  if (session.readonlyHistory) throw invalid('This imported conversation is read-only');
  const previous = sessionAgentSelection(session);
  if (previous.legacy) throw invalid('Convert this legacy workspace role before switching conversation agents; its existing capability limits will be retained');
  if (previous.revision !== input.expectedRevision) throw invalid('The conversation agent changed; refresh before selecting');
  if (input.resetMainOverride !== undefined && typeof input.resetMainOverride !== 'boolean') throw invalid('Invalid main model reset');
  const requested = savedAgentConfiguration(configuration);
  const selected = sessionAgentConfiguration(session);
  if ((selected.collaboration || requested.collaboration) &&
      (selected.collaboration !== requested.collaboration || selected.sourceKey !== requested.sourceKey) &&
      (await host.driver.agentInputIds?.(session.id) ?? []).length) {
    // A completed team may stop participating without erasing its native
    // history. Replacing its roster still requires a separate root session.
    const goal = await host.driver.getGoal?.(session.id);
    const team = selected.collaboration ? await host.driver.teamState?.(session.id) : undefined;
    const running = host.active?.has(session.id) || host.driver.isConversationBusy?.(session.id) ||
      team?.members.some(member => ['busy', 'running', 'provisioning'].includes(member.status));
    const unfinished = goal && goal.phase !== 'complete' || team?.tasks.some(task => task.status !== 'completed' ||
      (task.historical !== true && (task.reviewActivity ? task.reviewSettlementCurrent !== true : task.acceptanceCurrent !== true)));
    const canStartNewTask = !running && !unfinished && (!selected.collaboration || Boolean(team));
    const removingTeam = selected.collaboration === 'workgroup' && requested.kind === 'agent' && requested.profile === null;
    if (!(removingTeam && canStartNewTask)) throw invalid(running ? '当前团队仍在执行。请等待成员结束后再取消或更换团队。'
      : unfinished ? '当前团队还有未完成或未通过验收的任务。请先处理这些任务，再更换团队。'
      : canStartNewTask ? '所选配置将用于新任务。当前对话的成员、消息和验收记录会保留。'
      : '暂时无法确认团队状态，请刷新状态后重试。',
    { reason: 'team_task_boundary', canStartNewTask });
  }
  const nativeInputs = session.agentSelection ? [] : await host.driver.agentInputIds?.(session.id) ?? [];
  await host.store.updateSession(session.id, saved => {
    if (sessionAgentSelection(saved).revision !== input.expectedRevision) throw invalid('The conversation agent changed; refresh before selecting');
    const current = sessionAgentConfiguration(saved);
    // Reopening the same source is not a request to discard this chat's model.
    // A new source version or an explicit reset starts from its saved defaults.
    const adopted = current.sourceKey === requested.sourceKey && current.mainOverride && !input.resetMainOverride
      ? overrideAgentConfiguration(requested, current.mainOverride) : requested;
    if (!saved.agentSelection) {
      const baseline = saved.agentProfile ?? null;
      saved.agentSelection = { ...createAgentSelection(baseline), revision: 0 };
      saved.agentInputs = { ...saved.agentInputs, ...Object.fromEntries(nativeInputs.map(id => [id, profileKey(baseline)])) };
    }
    saved.agentSelection = promoteAgentSelection(saved.agentSelection);
    const prior = saved.agentSelection.configurations[adopted.key];
    if (prior && !isDeepStrictEqual(savedAgentConfiguration(prior), adopted)) throw invalid('Agent configuration changed without a new identity');
    saved.agentSelection.configurations[adopted.key] ??= structuredClone(adopted);
    saved.agentSelection.selected = adopted.key;
    saved.agentSelection.revision++;
  }, { durable: true });
  return currentAgentSelection(host, session.id);
}

export async function agentProfileRequest(host, action, input, connection) {
  const store = host.store;
  if (action === 'workspaces') return { directories: Object.keys(store.read(['agentWorkspaces']).agentWorkspaces ?? {}) };
  const current = sessionId => currentAgentSelection(host, sessionId);
  if (action === 'list') {
    const state = store.read(['agentProfiles', 'agentTeams']);
    return { profiles: (state.agentProfiles ?? []).map(savedAgentProfile), presets: DEFAULT_AGENT_PRESETS, avatars: AGENT_AVATARS,
      teams: (state.agentTeams ?? []).map(savedAgentTeam), teamPresets: DEFAULT_AGENT_TEAMS };
  }
  if (action === 'current') return current(input.sessionId);
  if (action === 'select' || action === 'convert') {
    const session = host.session(input.sessionId);
    if (host.sessionMutations?.has(session.id)) throw invalid('Wait for the session change to finish');
    if (session.readonlyHistory) throw invalid('This imported conversation is read-only');
    const previous = sessionAgentSelection(session);
    if (input.expectedRevision !== previous.revision) throw invalid('The conversation agent changed; refresh before selecting');
    if (previous.legacy && action !== 'convert') throw invalid('Convert this legacy workspace role before switching conversation agents; its existing capability limits will be retained');
    if (action === 'convert' && !previous.legacy) throw invalid('This conversation has no legacy workspace role to convert');
    const profile = action === 'convert' ? savedAgentProfile(session.agentProfile) : agentProfileChoice(store, input.id);
    if (session.agentSelection?.version === 2 && action === 'select')
      return selectSessionAgentConfiguration(host, input, roleAgentConfiguration(profile));
    // Existing requests predate this feature. Resolve their native identities
    // once so a later child report cannot accidentally adopt the latest role.
    const nativeInputs = session.agentSelection ? [] : await host.driver.agentInputIds?.(session.id) ?? [];
    await store.updateSession(session.id, saved => {
      if (sessionAgentSelection(saved).revision !== input.expectedRevision) throw invalid('The conversation agent changed; refresh before selecting');
      if (!saved.agentSelection) {
        const baseline = saved.agentProfile ?? null;
        saved.agentSelection = { version: 1, revision: 0, selected: profileKey(baseline),
          baseline: profileKey(baseline), profiles: { [profileKey(baseline)]: baseline } };
        saved.agentInputs = { ...saved.agentInputs, ...Object.fromEntries(nativeInputs.map(id => [id, profileKey(baseline)])) };
      }
      const key = profileKey(profile);
      if (Object.hasOwn(saved.agentSelection.profiles, key)) {
        const recorded = saved.agentSelection.profiles[key];
        if (!isDeepStrictEqual(recorded === null ? null : savedAgentProfile(recorded), profile))
          throw invalid('Agent configuration changed without a new revision; its saved snapshot was preserved');
      } else saved.agentSelection.profiles[key] = profile;
      saved.agentSelection.selected = key;
      saved.agentSelection.revision++;
    }, { durable: true });
    return current(session.id);
  }
  if (action === 'save') {
    let saved;
    await store.update(state => {
      saved = saveAgentProfileInState(state, input.profile);
    }, ['agentProfiles']);
    return { profile: saved };
  }
  if (action === 'delete') {
    if (DEFAULT_AGENT_PRESETS.some(item => item.profile.id === input.id)) throw invalid('Built-in agents are read-only');
    await store.update(state => {
      if ((state.agentProfiles ?? []).some(p => p.id === input.id)) {
        state.retiredAgentIds ??= {};
        state.retiredAgentIds.profiles = [...new Set([...(state.retiredAgentIds.profiles ?? []), input.id])];
      }
      state.agentProfiles = (state.agentProfiles ?? []).filter(p => p.id !== input.id);
    }, ['agentProfiles', 'retiredAgentIds']);
    return {};
  }
  if (action === 'create-workspace') {
    const stored = (store.read(['agentProfiles']).agentProfiles ?? []).find(p => p.id === input.id);
    if (!stored) throw invalid('Agent no longer exists');
    const profile = savedAgentProfile(stored);
    const root = path.resolve(process.env.CODEBUDDY_WORKSPACE_ROOT ?? path.join(store.directory, 'workspaces'));
    await mkdir(root, { recursive: true });
    const requestedPath = path.join(await realpath(root), `agent-${randomUUID()}`);
    const lease = await host.workspaces.acquire({ requestedPath, expectedState: 'missing', expectedIdentity: workspaceIdentity(requestedPath) }, connection);
    const key = workspaceIdentity(lease.workingDir);
    try {
      await store.update(state => { state.agentWorkspaces ??= {}; state.agentWorkspaces[key] = profile; }, ['agentWorkspaces']);
      const created = await host.request('session/new', { cwd: lease.workingDir, mcpServers: [], _meta: { workspaceMode: 'codepro', workspaceLeaseId: lease.leaseId } }, connection);
      return { ...created, workingDir: lease.workingDir, workspaceName: profile.name };
    } catch (error) {
      // session/new may report a permission-service failure after committing
      // the conversation. Never detach a committed workspace's role policy.
      if (store.read(['sessions'], { sessionFields: ['cwd'] }).sessions.some(s => workspaceIdentity(s.cwd) === key)) throw error;
      await store.update(state => { delete state.agentWorkspaces?.[key]; }, ['agentWorkspaces']);
      await host.workspaces.release(lease.leaseId, connection);
      throw error;
    }
  }
  throw invalid('Unknown agent operation');
}

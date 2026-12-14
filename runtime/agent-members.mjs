import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { savedAgentProfile, agentInputConfiguration } from './agent-profiles.mjs';
import { agentConfigurationMembers, savedAgentConfiguration } from './agent-configurations.mjs';
import { THINKING_EFFORTS } from './model-settings.mjs';
import { invalid } from './providers.mjs';

const prefix = 'cbd-role-v1-';
const reservedId = /^cbd-role-v1-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const address = value => typeof value === 'string' && value.length > 0 && value.length <= 256;

// Native Session IDs are opaque. This host-owned namespace requires a saved
// role binding on cold creation, while legacy children keep their old path.
export const createAgentMemberId = () => prefix + randomUUID();
export const requiresAgentMemberBinding = id => typeof id === 'string' && id.startsWith(prefix);

export function validatedMemberFiles(files) {
  if (!Array.isArray(files) || !files.length || files.length > 128) throw invalid('Invalid member file list');
  const result = files.map(file => {
    if (typeof file !== 'string' || file.length > 1024) throw invalid('Invalid member file name');
    const name = file.replaceAll('\\', '/');
    if (name.split('/').some(part => !part || part === '.' || part === '..' ||
        part.toLowerCase() === '.git' || /[:\x00-\x1f]/u.test(part)))
      throw invalid('Member files must contain workspace-relative file names without traversal');
    return name;
  }).sort();
  if (new Set(result).size !== result.length) throw invalid('Duplicate member file');
  return result;
}

function savedBinding(input) {
  if (!input || ![1, 2, 3].includes(input.version) || !reservedId.test(input.childId) ||
      !address(input.parentSessionId) || input.parentSessionId === input.childId ||
      !address(input.version === 3 ? input.rootInputId : input.inputId) || !address(input.toolCallId))
    throw invalid('Invalid agent member configuration binding');
  const result = { version: input.version, childId: input.childId, parentSessionId: input.parentSessionId,
    ...(input.version === 3 ? { rootInputId: input.rootInputId } : { inputId: input.inputId }),
    toolCallId: input.toolCallId, profile: input.version === 3 && input.profile === null ? null : savedAgentProfile(input.profile) };
  if (input.ownedFiles !== undefined) {
    if (!address(input.slotId) || input.version === 1) throw invalid('A member file scope requires a team position');
    result.ownedFiles = validatedMemberFiles(input.ownedFiles);
  }
  if (input.version === 3) {
    if (!address(input.adoptionSessionId) || !address(input.adoptionNativeSessionId) ||
        !address(input.adoptionKey) || input.adoptionNativeSessionId === input.childId)
      throw invalid('Invalid agent library adoption reference');
    Object.assign(result, { adoptionSessionId: input.adoptionSessionId,
      adoptionNativeSessionId: input.adoptionNativeSessionId, adoptionKey: input.adoptionKey });
    if (input.creationThinkingPreference !== undefined) {
      if (!THINKING_EFFORTS.includes(input.creationThinkingPreference)) throw invalid('Invalid member reasoning preference');
      result.creationThinkingPreference = input.creationThinkingPreference;
    }
    if (input.slotId !== undefined) {
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(input.slotId) || !result.profile) throw invalid('Invalid adopted team position');
      result.slotId = input.slotId;
      result.sourceProfile = savedAgentProfile(input.sourceProfile);
    }
  }
  if (input.version === 2) {
    if (typeof input.adoptionKey !== 'string' || input.adoptionKey.length > 512 || !input.adoptionKey.startsWith('team:') ||
        typeof input.sourceKey !== 'string' || !input.sourceKey.startsWith('team:') || !input.adoptionKey.startsWith(input.sourceKey + ':adopt:') ||
        typeof input.slotId !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(input.slotId)) throw invalid('Invalid team member adoption');
    const sourceProfile = savedAgentProfile(input.sourceProfile);
    if (sourceProfile.id !== result.profile.id || sourceProfile.revision !== result.profile.revision) throw invalid('Team member source does not match the effective profile');
    Object.assign(result, { adoptionKey: input.adoptionKey, sourceKey: input.sourceKey, slotId: input.slotId, sourceProfile });
  }
  if (input.version >= 2) {
    const request = input.memberRequest;
    if (!address(request?.provider) || !address(request?.model) ||
        request.reasoningEffort !== undefined && !address(request.reasoningEffort)) throw invalid('The member has no original native model request');
    result.memberRequest = { provider: request.provider, model: request.model,
      ...(request.reasoningEffort === undefined ? {} : { reasoningEffort: request.reasoningEffort }) };
  }
  return result;
}

// Point-read the original input configuration, never the current role library.
// The root reference describes configuration provenance; parentSessionId is
// separately verified against DSH's exact direct parent at execution time.
function adoptionReference(store, binding, includeDefinition) {
  if (binding.version !== 3) throw invalid('This member has no adopted library reference');
  if (typeof store.readSessionAgentInput === 'function') {
    const source = store.readSessionAgentInput(binding.adoptionSessionId, binding.rootInputId, { includeDefinition });
    if (!source) throw invalid('The member original input is unavailable');
    if ((source.nativeSessionId ?? source.id) !== binding.adoptionNativeSessionId || source.key !== binding.adoptionKey || source.version !== 2 ||
        (includeDefinition ? source.definition?.key : source.definitionKey) !== binding.adoptionKey)
      throw invalid('The member library reference no longer matches its original input');
    return includeDefinition ? savedAgentConfiguration(source.definition) : undefined;
  }
  const session = store.readSession?.(binding.adoptionSessionId);
  if (!session || (session.nativeSessionId ?? session.id) !== binding.adoptionNativeSessionId ||
      session.agentInputs?.[binding.rootInputId] !== binding.adoptionKey || session.agentSelection?.version !== 2 ||
      session.agentSelection.configurations?.[binding.adoptionKey]?.key !== binding.adoptionKey)
    throw invalid('The member original input is unavailable');
  return includeDefinition ? agentInputConfiguration(session, binding.rootInputId) : undefined;
}
export function assertAgentMemberAdoptionReference(store, binding) {
  adoptionReference(store, binding, false);
}
export function agentMemberAdoption(store, binding) {
  const configuration = adoptionReference(store, binding, true);
  if (!configuration.catalog) throw invalid('The member original input has no adopted library');
  if (binding.profile) {
    const selected = binding.slotId !== undefined
      ? configuration.kind === 'team' && agentConfigurationMembers(configuration).find(slot => slot.id === binding.slotId)
      : configuration.catalog.profiles.find(entry => entry.profile.id === binding.profile.id);
    if (!selected || !isDeepStrictEqual(selected.profile, binding.profile) ||
        binding.slotId !== undefined && !isDeepStrictEqual(selected.sourceProfile, binding.sourceProfile))
      throw invalid('The member role does not match its original adopted definition');
  }
  return configuration;
}

export function agentMemberBinding(store, childId) {
  const value = typeof store.readAgentMember === 'function' ? store.readAgentMember(childId)
    : store.read(['agentMembers']).agentMembers?.[childId];
  if (value === undefined) return undefined;
  const binding = savedBinding(value);
  if (binding.childId !== childId) throw invalid('Agent member binding has a different native identity');
  return binding;
}

// Only the host's validated role/adoption path calls this. The record describes
// configuration, not native creation, admission, completion or an approval.
export async function bindAgentMember(store, input) {
  const binding = savedBinding({ ...input, version: input.adoptionSessionId !== undefined ? 3 : input.adoptionKey === undefined ? 1 : 2 });
  return store.update(state => {
    state.agentMembers ??= {};
    const previous = state.agentMembers[binding.childId];
    if (previous !== undefined) {
      if (!isDeepStrictEqual(savedBinding(previous), binding))
        throw invalid('The native member already has a different configuration binding');
      return savedBinding(previous);
    }
    state.agentMembers[binding.childId] = structuredClone(binding);
    return binding;
  }, ['agentMembers']);
}

// A root's accepted deletion already invalidates these configuration references.
// This only reclaims Host metadata; native execution has its own lifecycle.
export async function pruneAgentMemberAdoptions(store, sessionId) {
  return store.update(state => {
    for (const [id, binding] of Object.entries(state.agentMembers ?? {}))
      if (binding?.version === 3 && binding.adoptionSessionId === sessionId) delete state.agentMembers[id];
  }, ['agentMembers']);
}

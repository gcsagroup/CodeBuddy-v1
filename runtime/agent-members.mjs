import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { savedAgentProfile } from './agent-profiles.mjs';
import { invalid } from './providers.mjs';

const prefix = 'cbd-role-v1-';
const reservedId = /^cbd-role-v1-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const address = value => typeof value === 'string' && value.length > 0 && value.length <= 256;

// Native Session IDs are opaque. This host-owned namespace requires a saved
// role binding on cold creation, while legacy children keep their old path.
export const createAgentMemberId = () => prefix + randomUUID();
export const requiresAgentMemberBinding = id => typeof id === 'string' && id.startsWith(prefix);

function savedBinding(input) {
  if (!input || ![1, 2].includes(input.version) || !reservedId.test(input.childId) ||
      !address(input.parentSessionId) || input.parentSessionId === input.childId ||
      !address(input.inputId) || !address(input.toolCallId))
    throw invalid('Invalid agent member configuration binding');
  const result = { version: input.version, childId: input.childId, parentSessionId: input.parentSessionId,
    inputId: input.inputId, toolCallId: input.toolCallId, profile: savedAgentProfile(input.profile) };
  if (input.version === 2) {
    if (typeof input.adoptionKey !== 'string' || input.adoptionKey.length > 512 || !input.adoptionKey.startsWith('team:') ||
        typeof input.sourceKey !== 'string' || !input.sourceKey.startsWith('team:') || !input.adoptionKey.startsWith(input.sourceKey + ':adopt:') ||
        typeof input.slotId !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(input.slotId)) throw invalid('Invalid team member adoption');
    const sourceProfile = savedAgentProfile(input.sourceProfile);
    if (sourceProfile.id !== result.profile.id || sourceProfile.revision !== result.profile.revision) throw invalid('Team member source does not match the effective profile');
    const request = input.memberRequest;
    if (!address(request?.provider) || !address(request?.model) ||
        request.reasoningEffort !== undefined && !address(request.reasoningEffort)) throw invalid('The member has no original native model request');
    Object.assign(result, { adoptionKey: input.adoptionKey, sourceKey: input.sourceKey, slotId: input.slotId, sourceProfile,
      memberRequest: { provider: request.provider, model: request.model, ...(request.reasoningEffort === undefined ? {} : { reasoningEffort: request.reasoningEffort }) } });
  }
  return result;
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
  const binding = savedBinding({ ...input, version: input.adoptionKey === undefined ? 1 : 2 });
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

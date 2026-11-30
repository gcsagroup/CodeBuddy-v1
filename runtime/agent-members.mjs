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
  if (!input || input.version !== 1 || !reservedId.test(input.childId) ||
      !address(input.parentSessionId) || input.parentSessionId === input.childId ||
      !address(input.inputId) || !address(input.toolCallId))
    throw invalid('Invalid agent member configuration binding');
  return { version: 1, childId: input.childId, parentSessionId: input.parentSessionId,
    inputId: input.inputId, toolCallId: input.toolCallId, profile: savedAgentProfile(input.profile) };
}

export function agentMemberBinding(store, childId) {
  const value = store.read(['agentMembers']).agentMembers?.[childId];
  if (value === undefined) return undefined;
  const binding = savedBinding(value);
  if (binding.childId !== childId) throw invalid('Agent member binding has a different native identity');
  return binding;
}

// Only the host's validated role/adoption path calls this. The record describes
// configuration, not native creation, admission, completion or an approval.
export async function bindAgentMember(store, input) {
  const binding = savedBinding({ ...input, version: 1 });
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

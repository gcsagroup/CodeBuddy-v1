import { WIDER_MODES } from '@deepseek-ai/dsh-sandbox';
import { setSandboxMode } from '@deepseek-ai/dsh-sandbox-policy';
import { setApprovalPolicy } from '@deepseek-ai/dsh-user-approval';
import { workspaceIdentity } from '../workspaces.mjs';
import { installRoleCapabilities } from './role-capabilities.mjs';
import { agentConfigurationMembers, withAgentCatalog } from '../agent-configurations.mjs';
import { isDeepStrictEqual } from 'node:util';
import { parentAgentOptionsForDelegation } from '@deepseek-ai/dsh-subagent';
import { AGENT_COLLABORATION_TOOLS } from '../agent-profile-schema.mjs';

const modes = new Set(['read-only', 'workspace-write', 'danger-full-access']);
const collaboration = new Set(AGENT_COLLABORATION_TOOLS);
export const MEMBER_DELEGATION_TOOLS = ['subagent', 'subagent_fork', 'subagent_explorer', 'subagent_browser'];
const approvalOf = (ctx, session) => ctx.approval.overrideOf(session) ?? ctx.approval.config.policy ?? 'ask';
export function nativeModelRequest(route) {
  return { provider: route.provider, model: route.model,
    ...(route.reasoningEffort === undefined ? {} : { reasoningEffort: route.reasoningEffort }) };
}
export const nativeCallerRequest = parent => nativeModelRequest(parentAgentOptionsForDelegation(parent));

// One directory decision for scoped tools, PTC and the final dispatch check.
// Native ownership and submission still run in the original tool afterwards.
export function teamDelegationReason(parent, configuration, source, name, args) {
  if (![...MEMBER_DELEGATION_TOOLS, 'send_message'].includes(name)) return;
  try {
    const binding = name === 'send_message' ? source?.read(args.agent_id) : undefined;
    if (binding && typeof binding.then === 'function') throw new Error('The member directory cannot be synchronously confirmed');
    if (binding?.version === 3) {
      if (binding.parentSessionId !== parent.id) return 'This member belongs to a different native parent';
      source.assertReference(binding);
      return;
    }
    if (configuration?.catalog && (name !== 'send_message' || binding?.version !== 2)) return;
    if (configuration?.catalog) configuration = withAgentCatalog(configuration, undefined);
    if (!configuration || configuration.kind === 'agent') return binding?.version === 2
      ? 'This child belongs to a team configuration. Select a compatible team before submitting new work.' : undefined;
    source.assertAvailable(configuration);
    const positions = agentConfigurationMembers(configuration);
    if (name !== 'send_message') {
      if (name !== 'subagent' || !positions.some(slot => slot.id === args.member) ||
          [args.profile, args.template, args.role].some(value => value !== undefined))
        return 'Use a member position from this task\'s adopted team. Other delegation templates are unavailable.';
      return;
    }
    const slot = positions.find(slot => slot.id === binding?.slotId);
    if (!binding || binding.version !== 2 || binding.parentSessionId !== parent.id || binding.sourceKey !== configuration.sourceKey ||
        !slot || !isDeepStrictEqual(binding.profile, slot.profile) || !isDeepStrictEqual(binding.sourceProfile, slot.sourceProfile))
      return 'This child is not a compatible member of the currently adopted team. Its history is preserved; use the current team position for new work.';
  } catch (error) { return error.message; }
}

function memberPolicies(ctx, agent, binding, source) {
  const parent = ctx.agents.get(binding.parentSessionId);
  if (!parent || agent.session.header.origin !== 'subagent' ||
      agent.session.header.parentSession !== parent.id || !ctx.agents.isOwnedBy(agent.id, parent))
    throw new Error('The saved member does not have its original live native parent');
  const own = ctx.sandboxPolicy.resolve({ session: agent.session });
  let inherited;
  const visited = new Set([agent.id]);
  for (let current = parent; current;) {
    if (visited.has(current.id)) throw new Error('The member native lineage contains a cycle');
    visited.add(current.id);
    const policy = ctx.sandboxPolicy.resolve({ session: current.session });
    if (!modes.has(own.mode) || !modes.has(policy.mode) || !['ask', 'never'].includes(approvalOf(ctx, current.session)))
      throw new Error('The current native permission policy is not supported for this member');
    if (workspaceIdentity(own.workspaceRoot) !== workspaceIdentity(policy.workspaceRoot))
      throw new Error('The member workspace permission root no longer matches its parent');
    if (!inherited || WIDER_MODES[policy.mode]?.includes(inherited.mode)) inherited = policy;
    if (binding.version !== 3) break;
    if (current.id === binding.adoptionNativeSessionId) {
      if (typeof source?.assertReference !== 'function') throw new Error('The member library reference cannot be verified');
      source.assertReference(binding);
      return { own, inherited };
    }
    const ancestor = ctx.agents.get(current.session.header.parentSession);
    if (!ancestor || !ctx.agents.isOwnedBy(current.id, ancestor))
      throw new Error('The member original native root is unavailable');
    current = ancestor;
  }
  if (binding.version === 3) throw new Error('The member original native root was not verified');
  return { own, inherited };
}

export function memberPermissionReason(ctx, agent, binding, source) {
  try {
    const { own, inherited } = memberPolicies(ctx, agent, binding, source);
    if (approvalOf(ctx, agent.session) !== 'never') return 'A saved member cannot request its own approval';
    if (WIDER_MODES[inherited.mode]?.includes(own.mode))
      return 'The parent permission changed. This member must settle and synchronize before continuing.';
  } catch (error) { return error.message; }
}

// Narrow native standing policy before creation or a later model step. Already
// dispatched background jobs retain their own lifecycle; this is no rollback.
export async function synchronizeMemberPermissions(ctx, agent, binding, source) {
  const { own, inherited } = memberPolicies(ctx, agent, binding, source);
  let changed = false;
  if (WIDER_MODES[inherited.mode]?.includes(own.mode)) {
    setSandboxMode(agent.session, inherited.mode);
    changed = true;
  }
  if (approvalOf(ctx, agent.session) !== 'never') {
    setApprovalPolicy(agent.session, 'never');
    changed = true;
  }
  if (changed && !await ctx.sessions.flush(agent.session))
    throw new Error('The member permission update was not durably confirmed');
  const reason = memberPermissionReason(ctx, agent, binding, source);
  if (reason) throw new Error(reason);
}

export function installMemberRole(ctx, agent, capabilities, binding, permissionContext, source) {
  const role = installRoleCapabilities(ctx, agent, capabilities, () => binding.profile, {
    enforceCalls: true, ...(binding.version === 3 ? { exemptTools: collaboration } : {}),
  });
  if (binding.version !== 3) ctx.tools.restrict({ deny: MEMBER_DELEGATION_TOOLS.filter(name => ctx.tools.get(name)) });
  ctx.on('agent/pre-step', async (input, next) => {
    if (input.agent === agent) await synchronizeMemberPermissions(permissionContext, agent, binding, source);
    return next();
  });
  ctx.tools.guard(exec => binding.version !== 3 && MEMBER_DELEGATION_TOOLS.includes(exec.name)
    ? 'Further delegation is unavailable in this member configuration'
    : memberPermissionReason(permissionContext, agent, binding, source));
  return role;
}

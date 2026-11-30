import { WIDER_MODES } from '@deepseek-ai/dsh-sandbox';
import { setSandboxMode } from '@deepseek-ai/dsh-sandbox-policy';
import { setApprovalPolicy } from '@deepseek-ai/dsh-user-approval';
import { workspaceIdentity } from '../workspaces.mjs';
import { installRoleCapabilities } from './role-capabilities.mjs';

const modes = new Set(['read-only', 'workspace-write', 'danger-full-access']);
export const MEMBER_DELEGATION_TOOLS = ['subagent', 'subagent_fork', 'subagent_explorer', 'subagent_browser'];
const approvalOf = (ctx, session) => ctx.approval.overrideOf(session) ?? ctx.approval.config.policy ?? 'ask';

function memberPolicies(ctx, agent, binding) {
  const parent = ctx.agents.get(binding.parentSessionId);
  if (!parent || agent.session.header.origin !== 'subagent' ||
      agent.session.header.parentSession !== parent.id || !ctx.agents.isOwnedBy(agent.id, parent))
    throw new Error('The saved member does not have its original live native parent');
  const own = ctx.sandboxPolicy.resolve({ session: agent.session });
  const inherited = ctx.sandboxPolicy.resolve({ session: parent.session });
  if (!modes.has(own.mode) || !modes.has(inherited.mode) || !['ask', 'never'].includes(approvalOf(ctx, parent.session)))
    throw new Error('The current native permission policy is not supported for this member');
  if (workspaceIdentity(own.workspaceRoot) !== workspaceIdentity(inherited.workspaceRoot))
    throw new Error('The member workspace permission root no longer matches its parent');
  return { own, inherited };
}

export function memberPermissionReason(ctx, agent, binding) {
  try {
    const { own, inherited } = memberPolicies(ctx, agent, binding);
    if (approvalOf(ctx, agent.session) !== 'never') return 'A saved member cannot request its own approval';
    if (WIDER_MODES[inherited.mode]?.includes(own.mode))
      return 'The parent permission changed. This member must settle and synchronize before continuing.';
  } catch (error) { return error.message; }
}

// Narrow native standing policy before creation or a later model step. Already
// dispatched background jobs retain their own lifecycle; this is no rollback.
export async function synchronizeMemberPermissions(ctx, agent, binding) {
  const { own, inherited } = memberPolicies(ctx, agent, binding);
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
  const reason = memberPermissionReason(ctx, agent, binding);
  if (reason) throw new Error(reason);
}

export function installMemberRole(ctx, agent, capabilities, binding, permissionContext) {
  const role = installRoleCapabilities(ctx, agent, capabilities, () => binding.profile, { enforceCalls: true });
  ctx.tools.restrict({ deny: MEMBER_DELEGATION_TOOLS.filter(name => ctx.tools.get(name)) });
  ctx.on('agent/pre-step', async (input, next) => {
    if (input.agent === agent) await synchronizeMemberPermissions(permissionContext, agent, binding);
    return next();
  });
  ctx.tools.guard(exec => MEMBER_DELEGATION_TOOLS.includes(exec.name)
    ? 'Further delegation is unavailable in this member configuration'
    : memberPermissionReason(permissionContext, agent, binding));
  return role;
}

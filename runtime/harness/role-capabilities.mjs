import { agentAllowsTool, agentCapabilityMode } from '../agent-profiles.mjs';
import { bindMainAgentPolicy } from './agent-policy.mjs';
import { MCP_RESOURCE_TOOL_NAMES } from '../mcp-settings.mjs';
import { installRoleSkills } from './role-skills.mjs';

// Reuse the current role's native registry, cache and scope. This contains no
// input, admission or member lifecycle; those remain with their existing owners.
export function installRoleCapabilities(ctx, agent, capabilities, current, {
  exemptTools = new Set(), valid = () => true, enforceCalls = false,
  identity = profile => profile ? `${profile.id}:${profile.revision}` : 'default',
  additionalDeny = () => [],
} = {}) {
  const roleSkills = installRoleSkills(ctx, current);
  let skillIdentity, updating = false, releaseMask, maskSignature;
  const refresh = () => {
    if (updating) return;
    updating = true;
    try {
      const profile = current();
      const nextIdentity = identity(profile);
      if (skillIdentity !== nextIdentity) {
        skillIdentity = nextIdentity;
        roleSkills.invalidate();
      }
      const extra = new Set(additionalDeny());
      const deny = [...ctx.tools.view(capabilities).visible.keys()]
        .filter(name => extra.has(name) || profile && !(exemptTools.has(name) && profile.delegation !== false) && !agentAllowsTool(profile, name)).sort();
      const signature = JSON.stringify(deny);
      if (signature === maskSignature) return;
      const next = deny.length ? ctx.tools.restrict({ deny }) : undefined;
      const previous = releaseMask;
      releaseMask = next;
      maskSignature = signature;
      previous?.();
    } finally { updating = false; }
  };
  refresh();
  ctx.effect(() => () => releaseMask?.(), 'CodeBuddy current role tool mask');
  ctx.effect(() => bindMainAgentPolicy(agent, current), 'CodeBuddy scoped role skills');
  ctx.tools.guard(exec => {
    const profile = current();
    if (!profile) return;
    if ((enforceCalls || profile.capabilityModes || profile.mcpTools !== undefined || profile.delegation === false) &&
        !(exemptTools.has(exec.name) && profile.delegation !== false) && !agentAllowsTool(profile, exec.name))
      return 'Tool is not selected for this agent';
    if (agentCapabilityMode(profile, 'mcpServers') !== 'inherit' && MCP_RESOURCE_TOOL_NAMES.includes(exec.name) && !profile.mcpServers.includes(exec.arguments?.server))
      return 'MCP service is not selected for the current agent';
  });
  ctx.on('tools/change', () => { if (valid()) refresh(); }, { global: true });
  return { refresh, skillUnavailable: roleSkills.unavailable };
}

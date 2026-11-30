import { agentAllowsTool } from '../agent-profiles.mjs';
import { bindMainAgentPolicy } from './agent-policy.mjs';
import { MCP_RESOURCE_TOOL_NAMES } from '../mcp-settings.mjs';
import { installRoleSkills } from './role-skills.mjs';

// Reuse the current role's native registry, cache and scope. This contains no
// input, admission or member lifecycle; those remain with their existing owners.
export function installRoleCapabilities(ctx, agent, capabilities, current, {
  exemptTools = new Set(), valid = () => true, enforceCalls = false,
} = {}) {
  const roleSkills = installRoleSkills(ctx, current);
  let skillIdentity, updating = false, releaseMask, maskSignature;
  const refresh = () => {
    if (updating) return;
    updating = true;
    try {
      const profile = current();
      const identity = profile ? `${profile.id}:${profile.revision}` : 'default';
      if (skillIdentity !== identity) {
        skillIdentity = identity;
        roleSkills.invalidate();
      }
      const deny = !profile || profile.capabilities === 'inherit' ? []
        : [...ctx.tools.view(capabilities).visible.keys()].filter(name => !exemptTools.has(name) && !agentAllowsTool(profile, name)).sort();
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
    if (!profile || profile.capabilities === 'inherit') return;
    if (enforceCalls && !exemptTools.has(exec.name) && !agentAllowsTool(profile, exec.name))
      return 'Tool is not selected for this agent';
    if (MCP_RESOURCE_TOOL_NAMES.includes(exec.name) && !profile.mcpServers.includes(exec.arguments?.server))
      return 'MCP service is not selected for the current agent';
  });
  ctx.on('tools/change', () => { if (valid()) refresh(); }, { global: true });
  return { refresh, skillUnavailable: roleSkills.unavailable };
}

import { PERSONA_PREFIX_SECTION } from '@deepseek-ai/dsh-system-prompt';
import { installRoleCapabilities } from './role-capabilities.mjs';
import { agentCapabilityMode } from '../agent-profiles.mjs';
import { agentProfileKey, agentConfigurationProfile } from '../agent-configurations.mjs';
import { AGENT_COLLABORATION_TOOLS } from '../agent-profile-schema.mjs';
import { presetSpecialty } from '../agent-presets.mjs';

const collaboration = new Set(AGENT_COLLABORATION_TOOLS);
const defaultPersona = 'You are CodeBuddy, an AI software engineering assistant working in the current workspace.';

/** Native input identities select configuration; the native log owns admission. */
export function installMainAgentRole(ctx, agent, capabilities, source, events = [], resourceServers = []) {
  // Existing native embedders supply trusted scoped roles, not necessarily
  // persisted library records. The Host's new configuration source validates
  // its own durable snapshots; keep the older source contract intact.
  const legacy = profile => ({ kind: 'agent', key: agentProfileKey(profile), profile });
  const baseline = () => source.baselineConfiguration?.() ?? legacy(source.baseline());
  const input = id => source.inputConfiguration?.(id) ?? legacy(source.input(id));
  let committed = baseline(), candidate, invalid, cachedConfiguration, cachedProfile;
  const offered = [];
  let hasCustomRoleHistory = Boolean(agentConfigurationProfile(committed));
  for (const event of events) {
    if (event.type !== 'user/message' || event.data.source?.kind !== 'user' || !event.data.source.rpcId) continue;
    committed = input(event.data.source.rpcId);
    hasCustomRoleHistory ||= Boolean(agentConfigurationProfile(committed));
  }
  const configuration = () => {
    if (invalid) throw invalid;
    return candidate === undefined ? committed : candidate;
  };
  const current = () => {
    const value = configuration();
    if (value !== cachedConfiguration) {
      cachedConfiguration = value;
      const profile = agentConfigurationProfile(value);
      // Only the standalone preset is a solo worker. Team slots and saved
      // personal copies retain their own delegation and capability choices.
      cachedProfile = value.kind === 'agent' && presetSpecialty(profile)
        ? { ...profile, delegation: false } : profile;
    }
    return cachedProfile;
  };
  const roleCapabilities = installRoleCapabilities(ctx, agent, capabilities, current, {
    exemptTools: collaboration, valid: () => !invalid, identity: () => configuration().key,
    additionalDeny: () => configuration().catalog || configuration().kind === 'agent' ? [] : ['subagent_explorer', 'subagent_browser', 'subagent_fork'],
  });
  const { refresh } = roleCapabilities;
  const reset = () => {
    candidate = undefined;
    invalid = undefined;
    offered.length = 0;
    refresh();
  };
  ctx.on('agent/inbox/claimed', ({ message }) => {
    if (message.source?.kind !== 'user' || !message.source.rpcId) return;
    try {
      const adopted = input(message.source.rpcId);
      // The normal queue owns one new user request; steering in that request
      // retains its configuration. Never combine unrelated role revisions.
      if (offered.some(value => value.key !== adopted.key))
        throw new Error('Inputs for different agents reached one native step; no role was guessed');
      offered.push(adopted);
      candidate = adopted;
      refresh();
    } catch (error) { invalid = error; }
  });
  ctx.systemPrompt.section({
    name: PERSONA_PREFIX_SECTION,
    order: ctx.systemPrompt.getSectionOrder('DEPLOYMENT_PERSONA_PREFIX'),
    interpolate: false,
    text: () => {
      const profile = current();
      return profile ? `You are using the custom agent ${JSON.stringify(profile.name)}.\n${profile.prompt}` : defaultPersona;
    },
  });
  ctx.systemPrompt.context({
    name: 'codebuddy:current-agent', order: 125, required: true, interpolate: false,
    text: () => {
      const profile = current();
      return profile ? `Current main agent: ${JSON.stringify(profile.name)} (${configuration().key}). Earlier roles in this conversation are historical. Subagents keep their own responsibilities.`
        : hasCustomRoleHistory ? 'Current agent: CodeBuddy (default). Earlier custom roles are historical; retain user instructions and confirmed facts.' : '';
    },
  });
  ctx.systemPrompt.section({
    name: 'mcp-resource-servers', order: ctx.systemPrompt.getSectionOrder('MCP_SERVERS'), interpolate: false,
    text: () => {
      const profile = current();
      const names = (typeof resourceServers === 'function' ? resourceServers() : resourceServers).filter(name => !profile || agentCapabilityMode(profile, 'mcpServers') === 'inherit' || profile.mcpServers.includes(name));
      return names.length ? `## MCP resource servers\nUse list_mcp_resources, list_mcp_resource_templates, or read_mcp_resource with one of these server names: ${JSON.stringify(names)}.` : '';
    },
  });
  // Emit listeners are not admission gates. The awaited waterfall performs
  // validation, and rejected/aborted candidates never become durable roles.
  ctx.on('agent/pre-step', async (_input, next) => {
    try {
      current();
      const decision = await next();
      if (decision.kind === 'reject') reset();
      return decision;
    } catch (error) { reset(); throw error; }
  }, { prepend: true });
  ctx.on('session/event', (session, event) => {
    if (session !== agent.session || event.type !== 'user/message' || event.data.source?.kind !== 'user' || !event.data.source.rpcId) return;
    committed = input(event.data.source.rpcId);
    hasCustomRoleHistory ||= Boolean(agentConfigurationProfile(committed));
    candidate = undefined;
    invalid = undefined;
    offered.length = 0;
  });
  ctx.on('agent/status', ({ status }) => { if (status === 'idle') reset(); });
  ctx.on('agent/error', reset);
  const specialty = () => configuration().kind === 'agent' ? presetSpecialty(current()) : undefined;
  return { current, configuration, specialty, skillUnavailable: roleCapabilities.skillUnavailable };
}

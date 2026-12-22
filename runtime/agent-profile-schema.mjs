import { invalid } from './providers.mjs';
import { AGENT_AVATARS } from './agent-presets.mjs';
import { THINKING_EFFORTS, validateModelChoice } from './model-settings.mjs';

const list = (value, field) => {
  if (!Array.isArray(value) || value.length > 1000 || value.some(x => typeof x !== 'string' || !x || x.length > 200)) throw invalid(`Invalid ${field}`);
  return [...new Set(value)];
};
export function validateAgentInference(input) {
  if (input == null) return undefined;
  if (typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some(key => !['model', 'thinkingEffort'].includes(key)))
    throw invalid('Invalid agent inference preferences');
  const result = {};
  if (input.model !== undefined) {
    result.model = validateModelChoice(input.model, undefined, 'agent');
  }
  if (input.thinkingEffort !== undefined) {
    if (input.thinkingEffort !== null && !THINKING_EFFORTS.includes(input.thinkingEffort))
      throw invalid('Invalid agent reasoning effort');
    result.thinkingEffort = input.thinkingEffort;
  }
  return result;
}
export function validateAgentProfile(input) {
  if (!input || typeof input !== 'object') throw invalid('Agent profile is required');
  for (const [field, limit] of [['name', 80], ['prompt', 32000]])
    if (typeof input[field] !== 'string' || !input[field].trim() || input[field].length > limit) throw invalid(`Invalid ${field}`);
  if (input.capabilities !== undefined && !['inherit', 'selected'].includes(input.capabilities)) throw invalid('Invalid agent capabilities');
  if (!AGENT_AVATARS.includes(input.avatar)) {
    const match = typeof input.avatar === 'string' && input.avatar.length <= 350000 && /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(input.avatar);
    const png = match ? Buffer.from(match[1], 'base64') : null;
    if (!png || png.length < 33 || png.length > 256 * 1024 || png.toString('base64') !== match[1] ||
        png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' || png.toString('ascii', 12, 16) !== 'IHDR' ||
        png.readUInt32BE(16) < 1 || png.readUInt32BE(16) > 256 || png.readUInt32BE(20) < 1 || png.readUInt32BE(20) > 256)
      throw invalid('Choose an available avatar or a PNG avatar up to 256 pixels and 256 KB');
  }
  // Legacy top-level model fields stay ignored. Only the explicit additive
  // inference field opts a role into the new preferences; it grants no access.
  const inference = validateAgentInference(input.inference);
  if (input.description !== undefined && (typeof input.description !== 'string' || input.description.length > 180))
    throw invalid('Invalid agent description');
  if (input.tags !== undefined && (!Array.isArray(input.tags) || input.tags.length > 16 ||
      input.tags.some(tag => typeof tag !== 'string' || tag.length > 200 || !tag.trim())))
    throw invalid('Invalid agent tags');
  let capabilityModes;
  if (input.capabilityModes !== undefined) {
    if (!input.capabilityModes || typeof input.capabilityModes !== 'object' || Array.isArray(input.capabilityModes) ||
        Object.entries(input.capabilityModes).some(([key, value]) => !['skills', 'tools', 'mcpServers'].includes(key) || !['inherit', 'selected'].includes(value)))
      throw invalid('Invalid agent capability modes');
    capabilityModes = Object.fromEntries(['skills', 'tools', 'mcpServers'].filter(key => Object.hasOwn(input.capabilityModes, key))
      .map(key => [key, input.capabilityModes[key]]));
  }
  if (input.delegation !== undefined && typeof input.delegation !== 'boolean') throw invalid('Invalid agent delegation setting');
  return { name: input.name.trim(), avatar: input.avatar,
    ...(input.description?.trim() ? { description: input.description.trim() } : {}),
    prompt: input.prompt.trim(), skills: list(input.skills, 'skills'), tools: list(input.tools, 'tools'), mcpServers: list(input.mcpServers, 'MCP services'),
    ...(inference === undefined ? {} : { inference }),
    ...(capabilityModes === undefined ? {} : { capabilityModes }),
    ...(input.disabledSkills === undefined ? {} : { disabledSkills: list(input.disabledSkills, 'disabled skills') }),
    ...(input.mcpTools === undefined ? {} : { mcpTools: list(input.mcpTools, 'MCP tools') }),
    ...(input.delegation === undefined ? {} : { delegation: input.delegation }),
    ...(input.tags === undefined ? {} : { tags: [...new Set(input.tags.map(tag => tag.trim()))] }),
    ...(input.capabilities === undefined ? {} : { capabilities: input.capabilities }) };
}
export function savedAgentProfile(input) {
  if (typeof input?.id !== 'string' || !/^[a-f0-9-]{36}$/.test(input.id) || !Number.isSafeInteger(input.revision) || input.revision < 1) throw invalid('Invalid saved agent profile');
  return { ...validateAgentProfile(input), id: input.id, revision: input.revision };
}

// This is an availability policy, not a filesystem sandbox. Native permissions
// remain an independent upper bound, including for shell and filesystem tools.
export const agentCapabilityMode = (profile, field) => profile?.capabilityModes?.[field] ?? (profile?.capabilities === 'inherit' ? 'inherit' : 'selected');
export const AGENT_COLLABORATION_TOOLS = Object.freeze(['subagent', 'subagent_fork', 'subagent_explorer', 'subagent_browser',
  'list_agent_library', 'inspect_agent_delivery', 'send_message', 'list_agents', 'interrupt_agent', 'wait_agent',
  'team_task_create', 'team_task_list', 'team_task_get', 'team_task_update', 'team_task_cancel', 'team_task_submit', 'team_task_verify', 'team_task_accept', 'team_task_reassign', 'team_task_review', 'team_goal_verify']);
export function agentAllowsTool(profile, name) {
  if (!profile) return true;
  if (profile.delegation === false && AGENT_COLLABORATION_TOOLS.includes(name)) return false;
  // Shell execution can yield a native background job. Its owner must retain
  // the corresponding read/stop controls; these do not grant process creation
  // or access to another agent's jobs (the native registry enforces ownership).
  if (['job_list', 'job_output', 'job_kill'].includes(name) &&
      agentCapabilityMode(profile, 'tools') !== 'inherit' &&
      ['pwsh', 'bash'].some(shell => profile.tools.includes(shell))) return true;
  // Discovery only reveals already admitted schemas; it is the transport for
  // deferred tools, not an additional executable capability.
  if (name === 'search_mcp_tools') return agentCapabilityMode(profile, 'tools') === 'inherit' || agentCapabilityMode(profile, 'mcpServers') === 'inherit' || profile.tools.length > 0 || profile.mcpServers.length > 0;
  if (name === 'skill') return agentCapabilityMode(profile, 'skills') === 'inherit' || profile.skills.length > 0;
  if (name.startsWith('mcp__')) return (agentCapabilityMode(profile, 'mcpServers') === 'inherit' ||
    profile.mcpServers.some(server => name.startsWith(`mcp__${server}__`))) && (profile.mcpTools === undefined || profile.mcpTools.includes(name));
  return agentCapabilityMode(profile, 'tools') === 'inherit' || profile.tools.includes(name);
}

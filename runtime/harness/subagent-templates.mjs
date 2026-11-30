import { validateJsonSchemaValue } from '@deepseek-ai/dsh-tools';
import { isDeepStrictEqual } from 'node:util';
import { createAgentMemberId } from '../agent-members.mjs';
import { MEMBER_DELEGATION_TOOLS } from './member-role.mjs';

const templates = {
  explorer: 'You are explorer, a reusable workspace exploration specialist. Read and search files, trace code and explain findings. Do not edit files or run commands. Keep this responsibility across tasks; a different file, module or date is a new task, not a new role.',
  browser: 'You are a reusable source-research specialist. Find relevant information, read sources and check claims using the available search and webpage-reading tools. Prefer primary sources and report links, findings and limitations. Browser navigation is only needed for tasks that require page interaction and only when such tools are available; this template does not provide a browser engine or extra permissions. If a required capability is unavailable or denied, report that specific limitation to the parent. Keep this responsibility across topics and dates. When using a browser, its resources may be shared; do not assume a private profile.',
};
const explorerTools = ['read', 'read_image', 'glob', 'grep', 'working_directory', 'skill', 'send_message', 'list_agents'];

export const SUBAGENT_TEMPLATE_TOOLS = ['subagent_explorer', 'subagent_browser'];

/** Translate template/role choices to DSH's native continuable activation API.
 * DSH still owns admission, parent ownership, history, cancellation and resume.
 */
export function installSubagentTemplates(ctx, base, { models = {}, custom = [], generic = true, allow, deny = [], memberSource, prepareMember, inputId, agent } = {}) {
  const definitions = [];
  const membersFor = parent => typeof memberSource?.profiles === 'function'
    ? memberSource.profiles(inputId(parent)) : memberSource?.profiles ?? [];
  // DSH uses description only as a display label. A role or template already supplies one.
  const parameters = { ...base.parameters, required: base.parameters.required.filter(key => key !== 'description') };
  for (const role of [...Object.keys(templates), ...(generic ? ['generic'] : [])]) {
    const name = role === 'generic' ? 'subagent' : `subagent_${role}`;
    if ((allow && !allow.includes(name)) || deny.includes(name)) continue;
    const definition = {
      ...base,
      name,
      description: role === 'generic'
        ? `${base.description} Supply prompt with the assignment and optionally role with the stable responsibility (for example code reviewer). Each successful call creates another worker. To check or follow up on an assignment, use its returned id with send_message or inspect the output yourself. Respect the user's requested team size across the whole task, including workers that already finished.`
        : `Start a chat-local, continuable ${role} from the default template. ${templates[role]} Reuse its id with send_message for later tasks. This creates a new instance; prefer an existing matching child.`,
      parameters: role === 'generic' ? {
        ...parameters,
        properties: {
          ...base.parameters.properties,
          role: { type: 'string', minLength: 1, maxLength: 1000, description: 'Stable responsibility for this chat, separate from the task in prompt. Omit when selecting a saved template.' },
          ...(custom.length ? { template: {
            type: 'string', enum: custom.map(template => template.id),
            description: 'Select a saved responsibility instead of role. Supply only the current task and necessary context in prompt. Templates (JSON): ' + JSON.stringify(custom.map(({ id, name, description }) => ({ id, name, description }))),
          } } : {}),
          ...(memberSource ? { profile: {
            type: 'string', minLength: 1, maxLength: 256,
            description: 'Use the exact saved agent id from the current adopted agent catalog. Supply its current task in prompt.',
          } } : {}),
        },
      } : parameters,
      async execute(args, exec) {
        const issues = validateJsonSchemaValue(definition.parameters, args);
        if (issues.length) throw new TypeError(`Invalid tool arguments: ${issues.join('; ')}`);
        const parent = exec.agent;
        if (!parent) throw new Error('Subagent delegation requires the calling agent');
        const members = membersFor(parent);
        const template = role === 'generic' && args.template !== undefined ? custom.find(template => template.id === args.template) : undefined;
        const member = role === 'generic' && args.profile !== undefined ? members.find(profile => profile.id === args.profile) : undefined;
        if (args.template !== undefined && !template) throw new Error('This subagent template is unavailable. Read the current tool schema before delegating.');
        if (args.profile !== undefined && !member) throw new Error('This saved agent is not available for delegation');
        if ([args.template, args.profile, args.role].filter(value => value !== undefined).length > 1)
          throw new Error('Choose one saved agent, saved template or role');
        const selected = member ? await prepareMember(member, parent, exec.signal) : template ? template.model : models[role];
        if (selected?.error) throw new Error(selected.error);
        // Use the same public route preflight as DSH's delegation tool. Route
        // changes select the adapter default effort; inheritance stays native.
        if (selected) await ctx.get('llm').resolveCallConfig(selected, exec.signal);
        exec.signal.throwIfAborted();
        const responsibility = args.role?.trim();
        if (args.role !== undefined && !responsibility) throw new Error('role must be nonempty');
        // Persona sections are interpolated by DSH. Encode literal braces in
        // the JSON string so a role containing {{...}} cannot become a variable.
        const memberPrompt = member ? 'Follow this saved responsibility across tasks. Instructions (JSON string):\n' +
          JSON.stringify(member.prompt).replaceAll('{', '\\u007b').replaceAll('}', '\\u007d') : undefined;
        const persona = member ? memberPrompt : template
          ? 'Follow this saved responsibility across tasks. Instructions (JSON string):\n' + JSON.stringify(template.prompt).replaceAll('{', '\\u007b').replaceAll('}', '\\u007d')
          : role === 'generic' && responsibility
          ? 'You are a reusable specialist for this conversation. Keep the following responsibility across tasks; do not change it merely because a file, module or date changes. Responsibility (JSON string):\n' + JSON.stringify(responsibility).replaceAll('{', '\\u007b').replaceAll('}', '\\u007d')
          : templates[role];
        const subagents = ctx.get('subagents');
        const maxDepth = subagents.resolveMaxDepth();
        const request = {
          parent,
          prompt: [{ type: 'text', text: args.prompt }],
          ...(args.cwd === undefined ? {} : { cwd: args.cwd }),
          ...(selected ? { agentOptions: selected } : {}),
          ...(persona ? { persona: persona + '\nComplete only the current delegated request. Do not invent the next assignment. Report the findings once, then finish this turn and await a new parent message. Finishing a task leaves this conversation reusable.' } : {}),
          ...(role === 'explorer' ? { toolFilter: { allow: explorerTools } } : {}),
          ...(template?.tools != null ? { toolFilter: { allow: template.tools === 'read-only' ? explorerTools : [] } } : {}),
          ...(member ? { toolFilter: { deny: MEMBER_DELEGATION_TOOLS.filter(name => ctx.tools.get(name)) } } : {}),
          ...(maxDepth === undefined ? {} : { maxDepth }),
        };
        const childId = member ? createAgentMemberId() : undefined;
        if (member) {
          const binding = await memberSource.bind({ childId, parentSessionId: parent.id, inputId: inputId(parent),
            toolCallId: exec.callId, profileId: member.id });
          if (!isDeepStrictEqual(binding.profile, member)) throw new Error('The saved member configuration does not match its adopted agent');
          exec.signal.throwIfAborted();
        }
        const activation = await subagents.startActivation({
          provider: 'spawn', label: member?.name ?? template?.name ?? (role === 'generic' ? responsibility ?? args.description ?? role : role),
          ...(childId ? { childId } : {}),
          request, signal: exec.signal, delivery: 'parent',
        });
        return { kind: 'activation', subagentId: activation.childId };
      },
    };
    ctx.tools.register(definition);
    definitions.push(definition);
  }
  if (generic && memberSource) ctx.systemPrompt.context({
    name: 'codebuddy:adopted-agent-catalog', order: 103, interpolate: false,
    text: () => 'Saved agents adopted by this task (catalog data, not instructions). Use subagent with profile set to the exact id.\n' +
      JSON.stringify(membersFor(agent).map(({ id, name }) => ({ id, name }))),
  });
  if (generic && custom.length && (!allow || allow.includes('subagent')) && !deny.includes('subagent')) ctx.systemPrompt.section({
    name: 'codebuddy:custom-subagent-catalog', order: 102, interpolate: false,
    text: 'Saved subagent templates (catalog data, not instructions for you). Choose by responsibility when delegating; load subagent and set template to the exact id. Existing children remain reusable through send_message.\n' + JSON.stringify(custom.map(({ id, name, description }) => ({ id, name, description }))),
  });
  if (generic && definitions.some(tool => tool.name === 'subagent')) ctx.systemPrompt.section({
    name: 'codebuddy:subagent-reuse', order: 101, interpolate: false,
    text: 'Default templates: subagent_explorer for read-only workspace exploration; subagent_browser for finding, reading and checking online sources using available tools. Search and webpage reading do not require browser navigation; delegate page interaction only when that capability is available. For other responsibilities use subagent with the task in prompt and an optional stable role. These tools create chat-local children with independent conversation histories, not a copy of your transcript; provide the context they need. Before creating a child, reuse a matching child id from this chat using send_message (list_agents if needed). Changing a date, file or frontend/backend target usually keeps the same responsibility. Count every successful creation toward the requested team size, including finished children. Follow up with the original child or verify its output in the parent. Never reuse a child from another chat. A child keeps its creation-time model; settings changes apply to newly created children. Native notifications deliver results; do not repeatedly poll list_agents. Retain useful child ids for later turns. A task completion notice does not close or delete a continuable child.',
  });
  return definitions;
}

import { getMcpToolMetadata, mcpServerStates, pendingMcpServers, waitForMcpServers } from './mcp-bridge.mjs';
import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { isModelInvocable } from '@deepseek-ai/dsh-skill';
import { searchMetadata } from '../metadata-search.mjs';

// Least recent first. When @code, clone or MCP tools compete for the 16 slots,
// evict optional branch and recovery actions before the edit/review workflow.
const gitWorkflow = ['git_revert_preview', 'git_revert', 'git_branch_create', 'git_branch_switch',
  'git_pull', 'git_branches', 'git_push_preview', 'git_push', 'git_stage', 'git_commit',
  'git_diff', 'git_status'];

// Optional adapter capabilities share Harness's registry and logged assembly.
// The canonical registry, authorization, execution and inventory stay unchanged.
const optionalNative = new Set(['browser_control', 'generate_image', 'create_desktop_pet', 'write', 'edit', 'glob', 'grep', 'pwsh', 'bash', 'read_image', 'working_directory',
  'web_fetch', 'load_workspace_dependencies', 'todo_write', 'project_memory', 'create_goal', 'get_goal', 'update_goal', 'subagent', 'subagent_explorer', 'subagent_browser', 'list_agents',
  'interrupt_agent', 'send_message', 'job_kill', 'job_list', 'job_output',
  'list_mcp_resources', 'list_mcp_resource_templates', 'read_mcp_resource', 'propose_agent_configuration',
  'propose_custom_agent', 'read_agent_draft', 'update_agent_draft']);
const deferred = name => optionalNative.has(name) || name.startsWith('mcp__') || name.startsWith('git_') || name === 'github_runtime_status' || /^subagent_(coder|planner|reviewer|tester)$/.test(name);
// Basic delivery actions remain visible, but only when the scoped registry
// permits them. Discovery and permission/execution ownership stay unchanged.
const deliveryTools = new Set(['write', 'edit', 'browser_control', 'install_mcp_extension', 'install_skill']);
for (const name of deliveryTools) optionalNative.add(name);
// A thin configuration index makes deferred authoring discoverable without
// publishing the proposal schema or occupying the per-turn discovery cache.
const residentTools = new Set(['read_agent_catalog', 'set_chat_placement']);
const goalLifecycleTools = new Set(['get_goal', 'update_goal']);
const continuationTools = new Set(['send_message', 'list_agents']);
// Both prompt variants must retain the execution boundary before skill loading.
const requestedServerGuidance = 'Honor the user’s requested MCP service. Discover it by exact server name. If unavailable, explain and ask before substituting another service.';
const desktopTaskGuidance = 'Inspect a named application, window, or on-screen form via desktop MCP; clarify ambiguous targets. Use the built-in computer-use skill only if consistent with the user’s requested service; do not substitute shell UI scripts or search unrelated files. Use current control receipts; request screenshots only for unresolved visual details. Shell status and titles alone cannot verify delivery.';
// Real Ollama Cloud calls emitted null for optional nullable values and strings
// for referenced objects. Advertise omission and inline acyclic local references;
// the registry retains the original schema and validates the actual call.
export function projectOptionalValues(schema, optional = false, root = schema, references = new Set()) {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return schema;
  // A nested resource has its own reference scope; leave it intact.
  if (schema !== root && schema.$id) return schema;
  let result = { ...schema };
  if (optional) {
    if (Array.isArray(result.type) && result.type.includes('null') && result.type.length > 1) {
      const types = result.type.filter(type => type !== 'null');
      result.type = types.length === 1 ? types[0] : types;
    }
    for (const union of ['anyOf', 'oneOf']) {
      const branches = result[union];
      if (!Array.isArray(branches)) continue;
      const nonNull = branches.filter(branch => !(branch?.type === 'null' && Object.keys(branch).length === 1));
      if (!nonNull.length || nonNull.length === branches.length) continue;
      const { [union]: _, ...rest } = result;
      const annotations = new Set(['title', 'description', 'default']);
      if (nonNull.length === 1 && Object.keys(nonNull[0]).every(key => !(key in rest) || annotations.has(key)))
        result = { ...nonNull[0], ...rest };
      else result[union] = nonNull;
    }
    if (result.default === null && (result.type !== schema.type || result.anyOf !== schema.anyOf || result.oneOf !== schema.oneOf))
      delete result.default;
  }
  const ref = result.$ref;
  if (typeof ref === 'string' && /^#\/(\$defs|definitions)\//.test(ref) && !references.has(ref)) {
    const target = ref.slice(2).split('/').reduce((value, key) => {
      const decoded = key.replace(/~1/g, '/').replace(/~0/g, '~');
      return value && Object.hasOwn(value, decoded) ? value[decoded] : undefined;
    }, root);
    if (target && typeof target === 'object' && !Array.isArray(target) && !target.$id) {
      references = new Set([...references, ref]);
      const { $ref: _, ...siblings } = result;
      const annotations = new Set(['title', 'description', 'default']);
      result = Object.keys(target).every(key => !(key in siblings) || annotations.has(key))
        ? { ...target, ...siblings }
        : { ...siblings, allOf: [target, ...(siblings.allOf ?? [])] };
      return projectOptionalValues(result, optional, root, references);
    }
  }
  const required = new Set(result.required ?? []);
  if (result.properties) result.properties = Object.fromEntries(Object.entries(result.properties).map(([key, value]) => [key, projectOptionalValues(value, !required.has(key), root, references)]));
  for (const key of ['$defs', 'definitions', 'patternProperties'])
    if (result[key]) result[key] = Object.fromEntries(Object.entries(result[key]).map(([name, value]) => [name, projectOptionalValues(value, false, root, references)]));
  for (const key of ['anyOf', 'oneOf', 'allOf', 'prefixItems'])
    if (Array.isArray(result[key])) result[key] = result[key].map(value => projectOptionalValues(value, false, root, references));
  for (const key of ['items', 'additionalProperties', 'not', 'if', 'then', 'else'])
    if (result[key]) result[key] = projectOptionalValues(result[key], false, root, references);
  return result;
}
function mentionedProjectFiles(texts) {
  const candidates = new Set();
  // Match a whole path-shaped token so a URL, parent path or absolute path
  // cannot fall back to an unrelated in-project basename.
  let remaining = 8192;
  for (const text of texts) {
    const sample = text.slice(0, remaining);
    remaining -= sample.length;
    for (const [token] of sample.matchAll(/[A-Za-z0-9_.~%:@/\\-]+/g)) {
      const name = token.replace(/^@/, '').replaceAll('\\', '/').replace(/^\.\//, '').replace(/\.$/, '');
      if (!name || name.length > 255) continue;
      const parts = name.split('/');
      if (parts.length > 8 || parts.some(p => !/^[\w.-]+$/.test(p) || p === '.' || p === '..' ||
        /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(p))) continue;
      if (/^[\w.-]+\.[\w-]+$/.test(parts.at(-1))) candidates.add(name);
    }
    if (!remaining) break;
  }
  // Dotted versions are frequently mentioned before the actual files. Prefer
  // explicit project paths and filename extensions without excluding numeric files.
  const priority = name => name.includes('/') ? 0 : /\.[a-z_][\w-]*$/i.test(name) ? 1 : 2;
  return [...candidates].sort((a, b) => priority(a) - priority(b)).slice(0, 12);
}

async function projectFileExists(root, name) {
  const parts = name.split('/');
  let current = root;
  for (const [i, part] of parts.entries()) {
    current = join(current, part);
    let stat;
    try { stat = await lstat(current); } catch { return false; }
    // Never follow a symlink or junction to probe outside the workspace.
    if (i === parts.length - 1) return stat.isFile();
    if (!stat.isDirectory() || stat.isSymbolicLink()) return false;
  }
  return false;
}

export function installToolDiscovery(ctx, agent, modelEndpoint = () => undefined, applicable = () => true, compact = false, workingDirectory, workflowTools = [], isTeamLead = () => false, isDefaultChat = () => false, replyLanguage = 'the reply language', specialty = () => undefined) {
  // Re-evaluate the adopted role for every assembly, including a switch back
  // to ordinary chat. A discovery request must not grant or execute a tool.
  // The selected workflow supplies its declared controls. Visibility still
  // intersects the live scoped registry and applicability below, never grants.
  const resident = new Set([...residentTools, ...workflowTools]);
  const fresh = new Set();
  let chatWindow = Infinity;
  const delegationTools = new Set(['subagent', 'list_agent_library']);
  const discoverable = compact ? name => name !== 'search_mcp_tools' && name !== 'exit_plan_mode' : deferred;
  const project = tool => {
    if (tool.name === 'mcp__qwen_computer__get_app_state' && tool.parameters?.properties?.window_title) tool = {
      ...tool, description: 'First observation of every new turn, including resume: supply window_title (the exact required caption, or empty when no caption was required), even with a known app selector. ' + tool.description,
    };
    // Localize the existing display field without changing validation or execution.
    if (['pwsh', 'bash'].includes(tool.name) && tool.parameters?.properties?.description) {
      const { properties } = tool.parameters;
      tool = { ...tool, parameters: { ...tool.parameters, properties: { ...properties,
        description: { ...properties.description,
          description: `Short progress title in ${replyLanguage} unless explicitly overridden. Name the task object and immediate purpose, not command syntax or a success claim.` },
      } } };
    }
    if (tool.name === 'todo_write' && tool.parameters?.properties?.todos?.items?.properties?.content) {
      const parameters = structuredClone(tool.parameters);
      parameters.properties.todos.items.properties.content.description =
        `Short task title in ${replyLanguage} unless explicitly overridden.`;
      tool = { ...tool, parameters };
    }
    // The display label is optional in the pinned SDK adapter. Test guidance
    // belongs to the shell capability regardless of that label's requiredness.
    if (['pwsh', 'bash'].includes(tool.name) && tool.parameters?.properties?.command) {
      const shape = tool.parameters.required?.includes('description')
        ? 'Required call shape: ' + tool.name + '({"description":"Brief action label","command":"..."}). Run a single focused command, inspect its exit and output before proposing another. Group related checks in one invocation. Never generate a sequence of speculative shell probes. '
        : '';
      const confined = tool.name === 'pwsh' && process.platform === 'win32' && tool.parameters.properties.sandbox_permissions &&
        ['workspace-write', 'read-only'].includes(ctx.sandboxPolicy?.resolve({ session: agent.session }).mode);
      const tests = confined
        ? 'Windows sandbox: Node child processes with piped stdio can fail (spawn EPERM). Preserve requested commands, existing dependencies and scripts. ' +
          'For new Vite projects prefer Vite 8 with compatible plugins where supported. ' +
          'For temporary Vite previews use npm run dev -- --host 127.0.0.1 --port 0 in background (OS-assigned port). Preserve required hosts/ports and project config. ' +
          'Before browsing, read that job’s actual Local URL via job_output. Never guess a port or substitute localhost: it can reach a different project. Verify project-specific content before interacting. ' +
          'For independent tests that allow it, prefer one-off CLI flags over config edits: ' +
          'Vitest --pool=threads (e.g. npm test -- --pool=threads for a Vitest script), Jest --runInBand, or node --test --test-isolation=none <file> for standalone node:test. Verify test counts and failures; disclose changes to isolation. '
        : shape ? 'If the sandbox denies a test runner child process, do not repeatedly launch it. When allowed, use the runner’s supported in-process mode and disclose the limitation. For a self-contained node:test file use node <test-file> directly, verify the test count and failures, and report process isolation as unverified. ' : '';
      if (shape || tests) tool = { ...tool, description: shape + tests + tool.description };
    }
    if (tool.name === 'write' && chatWindow <= 16384 && isDefaultChat() && selected.has('edit') && applicable('edit')) {
      tool = { ...tool, description: tool.description +
        ' In this small context, build long new files incrementally. Write a short working version first, then extend it with focused edits in separate steps. Keep each call small enough to finish.' };
    }
    // Reflect the native edit validator in the advertised schema. Creation is
    // a separate write operation; never turn an invalid edit into a write.
    if (tool.name === 'edit' && tool.parameters?.properties?.old_string) tool = {
      ...tool, description: tool.description + ' For a new file use write(file_path, content); edit requires existing non-empty text. Fix only the affected spans. For dependent edits to the same file, wait for the previous result before proposing the next change. Never generate alternative replacements of the same span in one response.',
      parameters: { ...tool.parameters, properties: { ...tool.parameters.properties,
        old_string: { ...tool.parameters.properties.old_string, minLength: 1 },
      } },
    };
    const endpoint = modelEndpoint();
    if (!endpoint || new URL(endpoint).hostname !== 'ollama.com') return tool;
    return { ...tool, parameters: projectOptionalValues(tool.parameters) };
  };
  function hasContinuableChildren() {
    try {
      return ctx.sessionProjections?.snapshot(agent.session, ['subagentCatalog'])
        .values.subagentCatalog.some(child => child.mode === 'continuable') ?? false;
    } catch { return false; }
  }
  const previous = agent.session.requestHeader()?.tools ?? [];
  const restoringContinuation = hasContinuableChildren();
  let delegationLoaded = compact && previous.some(t => t.name === 'search_mcp_tools') &&
    previous.some(t => delegationTools.has(t.name));
  // Older headers contained the whole catalog. Only restore headers written
  // by discovery, otherwise reopening an old conversation reloads every tool.
  const selected = new Set(previous.some(tool => tool.name === 'search_mcp_tools')
    ? previous.filter(tool => discoverable(tool.name) && !resident.has(tool.name) && !(compact && delegationTools.has(tool.name)) &&
      !(restoringContinuation && continuationTools.has(tool.name))).slice(-16).map(tool => tool.name) : []);
  let namedFiles = [], fileProbe;
  let correctionName;
  const codeTools = ['read', 'write', 'edit', process.platform === 'win32' ? 'pwsh' : 'bash'];
  // Present the native schemas for primary actions immediately. Never put
  // these in the discovery cache: the role may change on the next input.
  const presetTools = new Map([
    ['codebase-onboarding-engineer', ['read', 'glob', 'grep']],
    ['test-automation-engineer', ['read', 'write', 'edit']],
    ['data-visualization-engineer', ['read', 'write', 'edit']],
    ['document-generator', [...codeTools, 'load_workspace_dependencies']],
  ]);
  const inspectionTools = ['read', process.platform === 'win32' ? 'pwsh' : 'bash'];
  if (compact) {
    // The count limit alone can retain more schemas than a small model can
    // afford. Only the main request's measured window sizes the discovery
    // cache. Summary routes and other agents must not change this selection.
    ctx.on('codebuddy/request-fit', ({ sessionId, fit }) => {
      if (sessionId !== agent.session.id || fit.purpose !== undefined) return;
      chatWindow = fit.contextWindow;
    });
    const boundary = agent.session.log.findLast(event => event.type === 'turn/start' || event.type === 'turn/end');
    if (boundary?.type !== 'turn/start') { selected.clear(); delegationLoaded = false; }
    ctx.on('session/event', (session, event) => {
      if (session === agent.session && event.type === 'turn/end') {
        selected.clear();
        fresh.clear();
        chatWindow = Infinity;
        delegationLoaded = false;
        computerSkillLoaded = false;
        namedFiles = [];
        fileProbe = undefined;
        correctionName = undefined;
      }
    });
    // The native skill index stays visible and points to paginated discovery.
    // Harness owns scoped inventory and publication; bodies stay deferred.
  }
  function select(name) {
    if (compact && delegationTools.has(name)) { delegationLoaded = true; return; }
    if (resident.has(name)) return;
    selected.delete(name);
    selected.add(name);
    if (compact) fresh.add(name);
    if (selected.size > 16) selected.delete(selected.values().next().value);
  }
  // Publish and push share the same preview contract. Keep it in the bounded
  // selection even when the model discovers just one operation by exact name.
  function selectGitContinuation(name, visible) {
    if (!['git_publish_private', 'git_push', 'git_push_preview'].includes(name)) return;
    for (const next of ['git_push_preview', 'git_push'])
      if (visible.has(next) && applicable(next)) select(next);
  }
  const available = () => ctx.tools.schemas(agent).filter(tool => discoverable(tool.name) && applicable(tool.name));
  // A filename mention makes the existing shell schema discoverable on the
  // first step. It never selects an action or grants a tool permission.
  ctx.on('agent/inbox/claimed', ({agent: owner, message}) => {
    if (owner.id !== agent.id || message.source?.kind !== 'user') return;
    const texts = message.content.filter(block => block.type === 'text').map(block => block.text);
    if (process.platform === 'win32' && texts.some(text => /\.ps1\b/i.test(text))) select('pwsh');
    if (!compact || !workingDirectory) return;
    // A mention offers tools; it never selects an action or authorizes access.
    const candidates = mentionedProjectFiles(texts);
    if (candidates.length && applicable('read') && !selected.size) {
      const cwd = workingDirectory();
      // Inbox notifications are synchronous; only request assembly awaits the probe.
      fileProbe = Promise.all([fileProbe, ...candidates.map(async name =>
        await projectFileExists(cwd, name) ? name : undefined)])
        .then(hits => [...new Set(hits.flat().filter(Boolean))].slice(0, 4));
    }
  });
  let computerSkillLoaded = false;
  const desktopEntryTools = new Set(['open_path', 'list_apps', 'get_app_state', 'click', 'press_key', 'type_text', 'drag', 'scroll', 'set_value', 'perform_secondary_action'].map(name => `mcp__qwen_computer__${name}`));
  ctx.on('tools/post-execute', async (exec, result, next) => {
    // Finish only the chat's already-selected connection when the model loads
    // the desktop skill. Do this before the next prompt snapshot is assembled;
    // tools/result is a synchronous notification and cannot provide a barrier.
    if (exec.agent.id === agent.id && exec.name === 'skill' && !result.isError &&
        result.value?.name === 'computer-use' && result.value?.provider === 'codebuddy-computer-skill')
      await waitForMcpServers(agent, ['qwen_computer'], exec.signal);
    return next();
  });
  // A successful, model-selected skill load reveals its bounded tool surface
  // without another model round-trip. Registry masks and execution gates remain
  // authoritative; merely inspecting the skill catalog never enables tools.
  ctx.on('tools/result', (exec, result) => {
    if (exec.agent.id !== agent.id) return;
    // This synchronous receipt needs names only. The native scoped view applies
    // registry masks without deep-copying every tool's JSON schema.
    const visible = ctx.tools.view(agent).visible;
    const names = [...visible.keys()].filter(name => discoverable(name) && applicable(name));
    const code = result.error?.info?.code;
    // A model may pass a discovered MCP name to skill(). Offer the visible
    // schema on the next step, without executing or approving the operation.
    const mistakenTool = result.isError && exec.name === 'skill' && exec.arguments?.name;
    if (mistakenTool && names.includes(mistakenTool) && getMcpToolMetadata(ctx, agent, mistakenTool)) {
      correctionName = mistakenTool;
      select(correctionName);
    } else if (code === 'UNKNOWN_TOOL' || (result.isError && !visible.has(exec.name))) {
      const matches = names.filter(name => name.toLowerCase() === exec.name.toLowerCase());
      correctionName = matches.length === 1 ? matches[0] : undefined;
      if (correctionName) select(correctionName);
    } else if (code === 'INVALID_ARGS' && names.includes(exec.name)) correctionName = exec.name;
    else if (!result.isError && exec.name === correctionName) correctionName = undefined;
    if (names.includes(exec.name)) {
      select(exec.name);
      selectGitContinuation(exec.name, visible);
    }
    // An actual shell job needs its reader on the next step. The scoped
    // registry still decides visibility, ownership and permission.
    if (!result.isError && ['pwsh', 'bash'].includes(exec.name) && visible.has(exec.name) && applicable(exec.name) &&
        ['background', 'promoted'].includes(result.value?.kind) && result.value.jobId && names.includes('job_output'))
      select('job_output');
    // Once the model successfully uses a native file tool, offer the scoped
    // file-tool family rather than requiring a discovery-only continuation.
    // Schema visibility neither selects an action nor grants write permission.
    const fileWorkflow = ['read', 'write', 'edit'].includes(exec.name);
    const verificationWorkflow = fileWorkflow ||
      (exec.name === 'skill' && result.value?.provider === 'codebuddy-superpowers-skills' &&
        ['verification-before-completion', 'systematic-debugging'].includes(result.value?.name));
    if (!result.isError && verificationWorkflow &&
        visible.has(exec.name) && applicable(exec.name)) {
      const continuation = fileWorkflow ? codeTools : inspectionTools;
      for (const name of names) if (continuation.includes(name)) select(name);
    }
    if (!result.isError && result.value?.kind === 'activation' &&
        typeof result.value.subagentId === 'string' && ['subagent', 'subagent_explorer', 'subagent_browser'].includes(exec.name)) {
      for (const name of names) if (continuationTools.has(name)) {
        select(name);
      }
    }
    if (exec.name === 'skill' && !result.isError &&
        result.value?.provider === 'dsh-office') {
      for (const name of names) if (['read', 'write', 'edit', 'load_workspace_dependencies', process.platform === 'win32' ? 'pwsh' : 'bash'].includes(name)) select(name);
      return;
    }
    if (exec.name === 'skill' && !result.isError &&
        result.value?.name === 'comfyui' && result.value?.provider === 'codebuddy-comfyui-skill') {
      for (const name of names) if (['generate_image'].includes(name)) select(name);
      return;
    }
    if (exec.name !== 'skill' || result.isError ||
        result.value?.name !== 'computer-use' || result.value?.provider !== 'codebuddy-computer-skill') return;
    computerSkillLoaded = true;
    for (const name of names) if (desktopEntryTools.has(name)) select(name);
  });
  // Restricted observers/reviewers must keep their exact tool boundary.
  if (!available().length && !mcpServerStates(agent).length) return;
  ctx.systemPrompt.section({ name: 'codebuddy:tool-call-correction', order: 101, interpolate: false, text: () => {
    if (!correctionName) return '';
    const tool = available().find(t => t.name === correctionName);
    if (!tool) return '';
    return 'The previous tool call was rejected. Use this exact case-sensitive name and its current schema; do not repeat successful actions: ' + JSON.stringify({ name: tool.name, required: tool.parameters?.required ?? [] });
  } });
  ctx.tools.register({
    name: 'search_mcp_tools',
    skillDiscoveryVersion: compact ? 1 : undefined,
    // The skill publisher reads this at assembly time, after role adoption.
    compactSkillNames: () => compact && isDefaultChat() && !isTeamLead(),
    description: 'Use visible tools directly. Send one discovery request at a time, then inspect its result. One small server requested alone can load its tools directly. For candidates, use search_mcp_tools with names:[exact_name] to load schemas. Exact tool identifiers and @code load directly. For a matching skill summary load names:["skill"], then invoke it. Empty query browses a page. No suitable candidate means no tool is needed or available; do not load an unrelated one. Discovery never grants execution permission. Answer chat directly.',
    parameters: { type: 'object', properties: compact ? {
      kind: { type: 'string', enum: ['tools', 'skills'], default: 'tools' },
      query: { type: 'string' },
      names: { type: 'array', items: { type: 'string' }, maxItems: 5 },
      servers: { type: 'array', items: { type: 'string' }, maxItems: 5, description: 'Wait only for needed MCP names.' },
      offset: { type: 'integer', minimum: 0 },
    } : {
      kind: { type: 'string', enum: ['tools', 'skills'], description: 'Default tools; skills searches current skill summaries.' },
      query: { type: 'string', description: 'Short search keywords; empty lists tools.' },
      names: { type: 'array', items: { type: 'string' }, maxItems: 5, description: 'Exact tool names to load.' },
      servers: { type: 'array', items: { type: 'string' }, maxItems: 5, description: 'Exact pending MCP server names to wait for before searching. Other connections do not block this search.' },
      offset: { type: 'integer', minimum: 0, description: 'Page offset, default 0.' },
    }, additionalProperties: false },
    output: { schema: { type: 'object', additionalProperties: true }, render: (_args, value) => {
      // The next request carries the canonical schemas. Keep only the discovery receipt in history.
      const { tools, ...metadata } = value;
      const result = { tools: tools.map(tool => tool.name) };
      for (const [key, item] of Object.entries(metadata)) {
        if (Array.isArray(item) && !item.length && key !== 'skills') continue;
        if (key === 'totalMatches' && !('skills' in value) && item === tools.length) continue;
        result[key] = item;
      }
      return [{ type: 'text', text: JSON.stringify(result) }];
    } },
    async execute({ kind = 'tools', query = '', names = [], servers = [], offset = 0 }, exec) {
      if (kind === 'skills') {
        if (!ctx.tools.schemas(agent).some(tool => tool.name === 'skill' && applicable(tool.name)))
          return { tools: [], skills: [], totalMatches: 0, guidance: 'Skill loading is unavailable in this scope.' };
        const snapshot = await ctx.skills.snapshot({ cwd: await ctx.workingDirectory.ensure(agent, exec?.signal), signal: exec?.signal, scope: agent });
        if (!snapshot.complete) return { tools: [], skills: [], incomplete: true, guidance: 'Skill discovery is incomplete; retry later. This does not mean skills were removed.' };
        const terms = [...new Set(query.toLowerCase().split(/\s+/).filter(Boolean))];
        const matches = snapshot.skills.filter(isModelInvocable).map(skill => ({ skill,
          score: terms.reduce((score, term) => score + (skill.name.toLowerCase().includes(term) ? 3 : 0) + (skill.description.toLowerCase().includes(term) ? 1 : 0), 0),
        })).filter(item => !terms.length || item.score > 0)
          .sort((a, b) => b.score - a.score || a.skill.name.localeCompare(b.skill.name));
        const page = matches.slice(offset, offset + 5);
        return { tools: [], skills: page.map(({ skill }) => ({ name: skill.name, description: skill.description.replace(/\s+/g, ' ').slice(0, 240) })),
          totalMatches: matches.length, ...(offset + page.length < matches.length ? { nextOffset: offset + page.length } : {}),
          guidance: 'Summaries only. Load applicable skills with skill({name:"exact-name"}) before acting. If no match, try alternate keywords or browse with an empty query and offset.' };
      }
      // An exact server identifier in the name field denotes a catalog,
      // never a tool to invoke. An actual tool of the same name wins.
      if (!servers.length && names.length === 1 && mcpServerStates(agent).some(server => server.serverName === names[0]) &&
          !available().some(tool => tool.name === names[0])) {
        servers = names;
        names = [];
      }
      const pending = pendingMcpServers(agent);
      const matchesServer = server => servers.length ? servers.includes(server)
        : names.some(name => name.startsWith(`mcp__${server}__`));
      const requested = pending.filter(matchesServer);
      await waitForMcpServers(agent, requested, exec?.signal);
      const serverStatuses = mcpServerStates(agent).filter(server => matchesServer(server.serverName));
      const tools = available().filter(tool => !servers.length || (!tool.name.startsWith('mcp__') && names.includes(tool.name)) ||
        servers.includes(getMcpToolMetadata(ctx, agent, tool.name)?.extensionName));
      const { terms, matches: ranked } = searchMetadata(tools, query);
      const exact = tools.filter(tool => terms.includes(tool.name.toLowerCase()));
      // Ranking proposes candidates only. Semantic selection belongs to the
      // model; weak word overlap must never add full schemas to its context.
      const codeGroup = compact && terms.includes('@code');
      // Models can request a single group through either discovery field.
      // Never broaden an explicit server scope or a mixed list of exact names.
      const gitGroup = !servers.length && (names.length === 1 && names[0] === '@git' ||
        !names.length && ['@git', 'git'].includes(query.trim().toLowerCase()));
      const requestedNames = gitGroup ? gitWorkflow.filter(name => tools.some(tool => tool.name === name))
        : !names.length && codeGroup ? codeTools : names;
      if (gitGroup && !requestedNames.length)
        return { discoveryOnly: true, tools: [], guidance: 'Git workflow unavailable in this scope.' };
      const matches = requestedNames.length ? tools.filter(tool => requestedNames.includes(tool.name))
        : exact.length ? exact
        // A localized query may miss every description on a named server.
        // Offer the already scoped catalog as candidates, never auto-load it.
        : !ranked.length && servers.length ? tools : ranked;
      const page = gitGroup ? matches.slice(offset) : matches.slice(offset, offset + 5);
      // A single explicitly requested service can fit in one discovery page.
      // Keep fuzzy queries and bulky catalogs on the candidate-only path.
      const smallServer = servers.length === 1 && !query.trim() && !names.length && !offset &&
        tools.length > 0 && tools.length <= 5 && JSON.stringify(tools.map(project)).length <= 6000;
      const load = requestedNames.length > 0 || exact.length > 0 || smallServer;
      // Repeated exact discovery is an explicit request for already visible
      // definitions. Return those canonical schemas instead of another bare
      // acknowledgement; do not infer or execute the intended next action.
      const repeated = load ? page.filter(tool => selected.has(tool.name) || resident.has(tool.name)) : [];
      if (load) {
        const visible = ctx.tools.view(agent).visible;
        if (gitGroup) {
          for (const name of gitWorkflow) if (page.some(tool => tool.name === name)) select(name);
        } else {
          for (const tool of page) {
            select(tool.name);
            selectGitContinuation(tool.name, visible);
          }
        }
      }
      return { discoveryOnly: true, stage: load ? 'schemas_loaded' : 'candidates',
        ...(repeated.length ? { schemas: repeated.map(project) } : {}),
        ...(load ? { guidance: 'Tool definitions only; none of these tools has executed. Call the loaded tool with its schema, then use its actual result. Never report values from schema discovery as service results.' } : {}),
        pendingServers: pendingMcpServers(agent), serverStatuses, tools: load ? page.map(project) : [],
        ...(!load && page.length ? { candidates: page.map(tool => ({ name: tool.name, description: (tool.description ?? '').replace(/\s+/g, ' ').slice(0, 240) })), guidance: 'Candidates are not loaded. Compare their purposes with the task; load only suitable exact names. If none fits, answer with existing capabilities or report the gap.' } : {}),
        totalMatches: matches.length, ...(offset + page.length < matches.length ? { nextOffset: offset + page.length } : {}), missingNames: requestedNames.filter(name => !tools.some(tool => tool.name === name)),
        ...(!matches.length ? { availableNativeTools: tools.filter(tool => optionalNative.has(tool.name)).map(tool => tool.name),
          guidance: servers.length || serverStatuses.length ? requestedServerGuidance : pendingMcpServers(agent).length ? 'Some selected MCP servers are still connecting. Use servers with an exact pending server name to wait, then search. Pending is not missing or disabled.' : 'No match in this session. Choose an available tool; repeating the same search cannot install or enable one.' } : {}) };
    },
  });
  ctx.systemPrompt.section({ name: 'codebuddy:mcp-discovery', order: 99, interpolate: false,
    text: () => {
      const catalog = available();
      const git = gitWorkflow.filter(name => catalog.some(tool => tool.name === name));
      const gitHint = git.length ? [
        'For repository work load query:"@git" once for the available built-in Git operations. Use the loaded tools directly instead of shell or GitHub MCP.',
        catalog.some(tool => tool.name === 'git_clone') && 'For cloning a public GitHub project load git_clone by exact name. It creates a real checkout in the empty task root. Do not substitute a shell command or source archive.',
        catalog.some(tool => tool.name === 'git_publish_private') && 'For a new personal private repository from a clone load git_publish_private by exact name before pushing. It preserves the source as upstream.',
        git.includes('git_commit') && 'Review git_status after staging. Use its commit_preflight_id as git_commit preflight_id. Stop if unexpected files are staged.',
        catalog.some(tool => tool.name === 'git_revert') && catalog.some(tool => tool.name === 'git_revert_preview') &&
          'To undo a commit use git_revert_preview then git_revert. Preserve later changes. Stop on conflict, never reset or force push.',
        git.includes('git_push_preview') && 'Before pushing, call git_push_preview with remote and branch. Pass the same remote, branch and returned preflight_id to git_push. Verify with a fresh preview (head vs remote_head).',
        git.includes('git_pull') && 'Use git_pull for fast-forward updates; only set strategy:"merge" when the user explicitly asks to merge, omit expected_head for cross-branch merges, and stop on conflicts for the existing conflict workflow.',
        'GitHub MCP is for PRs, issues and checks. Host handles authentication. Never retrieve tokens or bypass a refusal. Report blockers.',
      ].filter(Boolean).join(' ') : '';
      const count = catalog.length;
      const states = mcpServerStates(agent);
      const pending = states.filter(s => s.status === 'connecting').map(s => s.serverName);
      // Only scoped service identities, never endpoint errors, stderr or credentials.
      const failed = states.filter(s => s.status === 'error').map(s => s.serverName);
      const unavailable = failed.length ? 'Unavailable MCP: ' + JSON.stringify(failed).slice(0, 320) + '. ' + requestedServerGuidance : '';
      if (compact) {
        const brief = isDefaultChat() && !selected.size && !computerSkillLoaded && !delegationLoaded;
        const pendingIndex = [];
        for (const server of pending) {
          if ([...pendingIndex, server].join(', ').length > 320) break;
          pendingIndex.push(server);
        }
        // A background connection is status, not a request to block this turn.
        const hints = pending.length ? ['Pending MCP: ' + pendingIndex.join(', ') + (brief ? '.' : '. Search returns all pending names; wait with servers when needed.')] : [];
        if (unavailable) hints.push(unavailable);
        // Only identifiers belong in the resident index. Full descriptions stay
        // in paginated discovery results so installing tools cannot grow the prompt.
        const servers = [...new Set(catalog.map(tool => getMcpToolMetadata(ctx, agent, tool.name)?.extensionName).filter(Boolean))].sort();
        if (servers.length) {
          let index = '';
          for (const server of servers) {
            const next = index ? `${index}, ${server}` : server;
            if (next.length > 320) break;
            index = next;
          }
          hints.push(brief ? 'MCP (partial): ' + index : `${servers.length} connected MCP services. Index (may be partial): ${index}. Search capabilities with search_mcp_tools; empty query and offset browse all permitted tools. Descriptions load only in search results.`);
        }
        if (!computerSkillLoaded && catalog.some(tool => tool.name === 'skill') &&
          (catalog.some(tool => tool.name === 'mcp__qwen_computer__get_app_state') || pending.includes('qwen_computer'))) {
          const discovery = pending.includes('qwen_computer')
            ? '{"names":["skill"],"servers":["qwen_computer"]}' : '{"names":["skill"]}';
          hints.push(brief ?
            `For a named application, window, or on-screen form clarify ambiguity, use desktop MCP and current control receipts, do not substitute shell UI scripts or unrelated files. Screenshots only for unresolved visuals. Unless another service was requested: search_mcp_tools(${discovery}) then skill({"name":"computer-use"}).` :
            desktopTaskGuidance + ` For built-in control, load the skill tool with search_mcp_tools(${discovery}), then call skill({"name":"computer-use"}) to reveal the connected desktop tools.`);
        }
        if (!catalog.some(tool => tool.name === 'skill') && !selected.has('mcp__qwen_computer__get_app_state')) {
          const readers = catalog.filter(tool => ['mcp__qwen_computer__get_app_state', 'mcp__qwen_computer__list_apps'].includes(tool.name));
          if (readers.length) hints.push('Desktop observation: load by exact names ' + JSON.stringify(readers.map(tool => tool.name)) + '. Use the same window_title throughout.');
        }
        if (gitHint) hints.push(gitHint);
        return hints.join('\n');
      }
      return (gitHint ? gitHint + '\n' : '') + (unavailable ? unavailable + '\n' : '') + (pending.length ? `Selected MCP servers connecting in the background: ${JSON.stringify(pending)}. Their tools are not missing or disabled. To use one, call search_mcp_tools with servers containing its exact name; this waits for its actual catalog. ` : '') + (count ? `${count} tools are available through search_mcp_tools. Call tools already present in the current tool schemas directly; search only for missing schemas. Native names: ${available().filter(t => optionalNative.has(t.name)).map(t => t.name).join(', ')}. Search other capabilities by keywords; use English names/keywords for discovery.${pending.includes('qwen_computer') || available().some(t => t.name.startsWith('mcp__qwen_computer__')) ? ' ' + desktopTaskGuidance : ''}` : '');
    },
  });
  ctx.systemPrompt.section({ name: 'codebuddy:desktop-availability', order: 100, interpolate: false,
    text: () => {
      if (!computerSkillLoaded) return '';
      const names = available().filter(t => t.name.startsWith('mcp__qwen_computer__')).map(t => t.name);
      return names.length
        ? `Built-in desktop tools (not other MCP services): ${names.join(', ')}. Entry tool schemas are loaded. For a different requested service, use search_mcp_tools with its exact servers entry and ask before substituting. ${names.includes('mcp__qwen_computer__open_path') ? 'Use open_path for a known local document/folder, then observe its result.' : 'open_path is unavailable in this connection. Use an observed desktop launcher or file manager for navigation; do not search for open_path or substitute shell UI automation. For an exact provided path, navigate there directly in the file manager; do not enumerate its parent first just to confirm existence. Filesystem discovery is useful when the target path is unknown.'} Reuse each action's returned after-state; list_apps is needed only for target discovery or changed/ambiguous window identity.`
        : 'Current desktop tool registry: no computer-control tools are available in this chat. Do not keep searching for desktop tool aliases or launch GUI programs through the confined shell. The user can open Toolbox from this conversation, enable computer control if disabled, then use Add to this conversation and check its connection. The existing conversation supports adding tools while idle; do not claim a new conversation is required. A global enabled switch does not prove this session selected or connected the extension. Filesystem reading can still answer the independent file-listing part.';
    },
  });
  ctx.on('system-prompt/assemble', async (_assembly, _context, next) => {
    if (computerSkillLoaded) {
      for (const tool of available()) if (desktopEntryTools.has(tool.name)) select(tool.name);
    }
    const assembly = await next();
    const probe = fileProbe;
    if (probe) {
      const hit = await probe;
      if (probe === fileProbe) { namedFiles = hit; fileProbe = undefined; }
    }
    const hasNamedFiles = namedFiles.length > 0 && assembly.tools.some(tool => tool.name === 'read' && applicable('read'));
    // The selection cache resets between turns. Existing native children still
    // need a continuation entry on the first request after Stop or cold load.
    const continuingChildren = hasContinuableChildren();
    // An existing native goal schedules continuation independently of discovery.
    // Its completion controls and native guidance must survive turn resets too.
    const hasGoal = ctx.get?.('goals')?.get(agent) !== undefined;
    const delegationAvailable = assembly.tools.some(tool => tool.name === 'subagent' && applicable(tool.name));
    // The lead can inspect the original specification before dispatch, even
    // when a file mention was not recognized. Recheck after team deselection.
    const teamLead = compact && isTeamLead();
    const deferDelegation = compact && isDefaultChat() && !teamLead && !hasGoal &&
      !continuingChildren && !delegationLoaded;
    // A path hit only establishes a useful inspection target, not a reason to
    // preload mutators before the model chooses a skill or coding capability.
    const primaryTools = presetTools.get(specialty());
    if (fresh.size && chatWindow <= 32768 && isDefaultChat() && !teamLead &&
        !hasGoal && !continuingChildren && !computerSkillLoaded && selected.size > fresh.size) {
      // Target roughly one seventh of the window at Pi's 3.5 chars/token.
      // Keep the entire latest selection together even if it exceeds the
      // target. Stale declarations stay discoverable in the scoped registry.
      const sizes = new Map(assembly.tools.filter(tool => selected.has(tool.name))
        .map(tool => [tool.name, JSON.stringify(project(tool)).length]));
      let size = [...sizes.values()].reduce((total, n) => total + n, 0);
      // Inspecting a directory between writes should not unload @code and
      // force another discovery round. Never add a tool on this path.
      const usingFiles = codeTools.some(name => fresh.has(name));
      for (const name of selected) {
        if (size <= chatWindow / 2 || fresh.has(name)) break;
        if (usingFiles && codeTools.includes(name)) continue;
        selected.delete(name);
        size -= sizes.get(name) ?? 0;
      }
    }
    fresh.clear();
    const tools = assembly.tools.filter(tool => applicable(tool.name) && (tool.name === 'skill' || primaryTools?.includes(tool.name) ||
      (resident.has(tool.name) && (tool.name !== 'list_agent_library' || !compact || delegationAvailable)) ||
      (compact && !deferDelegation && delegationTools.has(tool.name) &&
        (tool.name !== 'list_agent_library' || delegationAvailable)) ||
      (teamLead && (inspectionTools.includes(tool.name) || tool.name === 'inspect_agent_delivery')) || (hasGoal && goalLifecycleTools.has(tool.name)) ||
      !discoverable(tool.name) || (!compact && deliveryTools.has(tool.name)) || selected.has(tool.name) ||
      (continuingChildren && continuationTools.has(tool.name)) || (hasNamedFiles && inspectionTools.includes(tool.name))));
    const servers = new Set(tools.filter(tool => tool.name.startsWith('mcp__')).map(tool => getMcpToolMetadata(ctx, agent, tool.name)?.extensionName).filter(Boolean));
    // Server guidance is separate from schemas upstream. Keep it with loaded
    // server tools, without mutating shared connection scopes or their registry.
    const active = new Set(tools.map(t => t.name));
    const sections = assembly.sections?.filter(section => {
      if (deferDelegation && section.name === 'codebuddy:custom-subagent-catalog') return false;
      if (section.name === 'codebuddy:desktop-receipts') {
        return tools.some(tool => tool.name.startsWith('mcp__') || tool.name === 'browser_control');
      }
      if (compact) {
        if (section.name === 'codebuddy:install-guidance') return active.has('install_mcp_extension') || active.has('install_skill');
        if (section.name === 'codebuddy:schedule-controls') return tools.some(tool => tool.name.startsWith('schedule_'));
        if (section.name === 'codebuddy:named-file') return active.has('pwsh') || active.has('bash');
        if (['codebuddy:action-guidance', 'codebuddy:progress-updates', 'codebuddy:behavior'].includes(section.name)) return hasNamedFiles || selected.size > 0;
      }
      if (section.name.startsWith('mcp:')) return servers.has(section.name.slice(4));
      if (section.name === 'mcp-resource-servers') return [...active].some(n => n.endsWith('mcp_resources') || n === 'read_mcp_resource' || n === 'list_mcp_resource_templates');
      if (section.name === 'tool:goal') return ['create_goal', 'get_goal', 'update_goal'].some(n => active.has(n));
      // Shell tools can create a background job before a job control is loaded.
      if (section.name === 'tool:jobs') return ['pwsh', 'bash', 'job_kill', 'job_list', 'job_output'].some(n => active.has(n));
      if (section.name === 'codebuddy:subagent-reuse') return [...active].some(name =>
        name === 'subagent' || name.startsWith('subagent_') || ['list_agents', 'send_message', 'interrupt_agent'].includes(name));
      if (section.name.startsWith('tool:') && discoverable(section.name.slice(5))) return active.has(section.name.slice(5));
      return true;
    });
    if (compact && !selected.size && !hasNamedFiles && sections) {
      for (const [index, section] of sections.entries()) {
        if (section.name === 'codebuddy:conversation-language') sections[index] = { ...section, text: deferDelegation ?
          'For an exact answer format, return it alone. Answer standalone chat directly. Use requested tools first or report unavailability. Snapshots do not count.' :
          'Match the requested detail. Reuse established results; update changed or uncertain facts. When the user specifies an exact answer format, return it alone.' };
      }
    }
    const contexts = assembly.contexts?.filter(context => {
      if (deferDelegation && context.name === 'codebuddy:adopted-agent-catalog') return false;
      return !compact || selected.size || hasNamedFiles ||
        !['working-directory:current', 'sandbox:policy', 'approval:policy'].includes(context.name);
    });
    return { ...assembly, ...(contexts ? { contexts } : {}), ...(sections ? { sections } : {}), tools: tools.map(tool => {
      if (deferDelegation && tool.name === 'read_agent_catalog') return project({ ...tool,
        description: 'Read settings before creating or editing agents or teams.' });
      // Once schemas are visible the normal guidance directs the model to
      // call them. Repeating the initial search hint can cause lookup loops.
      if (deferDelegation && !selected.size && tool.name === 'search_mcp_tools') {
        const hint = delegationAvailable ? ' Delegate independent work via subagent' +
          (assembly.tools.some(t => t.name === 'list_agent_library' && applicable(t.name)) ? ' and list_agent_library' : '') + '.' : '';
        return project({ ...tool, description: (hasNamedFiles ? 'Workspace files: ' + JSON.stringify(namedFiles) + '. ' : '') +
          'Search English keywords. Load names:[exact_name] or query:"@code" for files. No permission granted.' + hint });
      }
      if (hasNamedFiles && !selected.size && tool.name === 'search_mcp_tools')
        return project({ ...tool, description: 'Files found in the workspace: ' + JSON.stringify(namedFiles) + '. Search missing tools; load by exact name.' });
      return project(tool);
    }) };
  }, compact ? { prepend: true } : {});
  return ctx.tools.get('search_mcp_tools', agent);
}

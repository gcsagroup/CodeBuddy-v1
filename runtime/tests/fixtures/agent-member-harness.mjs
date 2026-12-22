import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp,realpath,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname,basename} from 'node:path';
import {randomUUID} from 'node:crypto';
import {openStore} from '../../store.mjs';
import {Compat} from '../../compat.mjs';
import {createHarnessDriver} from '../../harness/index.mjs';
import {createConversationDriver} from '../../conversation-driver.mjs';
import {replyToNoActionReview} from '../../harness/test/review-fixture.mjs';
import {answerTitleRequest} from './title-request.mjs';
import { withAgentCatalog } from '../../agent-configurations.mjs';

export const messageText = message => typeof message.content === 'string' ? message.content :
  (message.content ?? []).filter(block => block.type === 'text').map(block => block.text).join('\n');

export async function fixture(t, { onToolStart, onMainModelPrepare, beforeModelResponse, legacyAdoption = false, teamCollaboration = false } = {}) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'codebuddy-role-member-')));
  const plans = new Map(), requests = [], notifications = [];
  const plan = actions => { const key = 'MEMBER_PLAN_' + randomUUID(); plans.set(key, actions); return key; };
  const server = createServer(async (req, res) => {
    if (req.method === 'GET') {
      if (!req.url.includes('models')) { res.writeHead(404); return res.end('{}'); }
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ data: [{ id: 'parent-model' }, { id: 'member-model' }] }));
    }
    let raw = ''; for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    if (replyToNoActionReview(body, res) || answerTitleRequest(body, res)) return;
    requests.push(body);
    const index = body.messages.findLastIndex(message => message.role === 'user' &&
      [...plans.keys()].some(key => messageText(message).includes(key)));
    const key = [...plans.keys()].find(candidate => messageText(body.messages[index] ?? { content: '' }).includes(candidate));
    const done = body.messages.slice(index + 1).filter(message => message.role === 'tool').length;
    const action = plans.get(key)?.[done];
    await beforeModelResponse?.({ body, key, done, response: res });
    if (res.destroyed || res.writableEnded) return;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const actions = Array.isArray(action) ? action : action ? [action] : [];
    const tool_calls = await Promise.all(actions.map(async (item, index) => ({ index, id: randomUUID(), type: 'function',
      function: { name: item.name, arguments: JSON.stringify(typeof item.arguments === 'function'
        ? await item.arguments({ body, key, done }) : item.arguments) } })));
    const delta = action ? { role: 'assistant', tool_calls }
      : { role: 'assistant', content: 'Assigned work ended. Refer to the actual tool results.' };
    for (const [value, finish_reason] of [[delta, null], [{}, action ? 'tool_calls' : 'stop']])
      res.write(`data: ${JSON.stringify({ id: randomUUID(), object: 'chat.completion.chunk', model: body.model,
        choices: [{ index: 0, delta: value, finish_reason }] })}\n\n`);
    res.end('data: [DONE]\n\n');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let host, store, native;
  const connection = { sessionIds: new Set(), notify(method, params) { notifications.push({ method, params }); },
    async ask() { throw new Error('This isolated member scenario must not ask for approval'); } };
  async function start() {
    store = await openStore(join(root, 'host'));
    native = await createHarnessDriver({ dataDir: join(root, 'native'), cwd: root });
    if (onToolStart) {
      const prompt = native.prompt.bind(native);
      native.prompt = (id, content, options) => prompt(id, content, { ...options, onToolStart: async call => {
        await options.onToolStart?.(call);
        await onToolStart(call, native);
      } });
    }
    host = new Compat(store, createConversationDriver(native, store));
    if (teamCollaboration) {
      const options = host.sessionOptions.bind(host);
      host.sessionOptions = async (...args) => ({ ...await options(...args), teamCollaboration: true });
    }
    if (legacyAdoption) {
      // Exercise pre-catalog persisted input/member contracts with the current
      // native adapter. This is only an old-data fixture, not a product flag.
      const prepare = host.prepareAgentConfiguration.bind(host);
      host.prepareAgentConfiguration = (session, configuration) => prepare(session, withAgentCatalog(configuration, undefined));
    }
    if (onMainModelPrepare) {
      const sessionOptions = host.sessionOptions.bind(host);
      host.sessionOptions = async (...args) => {
        const options = await sessionOptions(...args), prepare = options.mainAgentRole.prepareModel;
        return { ...options, mainAgentRole: { ...options.mainAgentRole, prepareModel: async (configuration, context) => {
          await onMainModelPrepare(configuration, context);
          return prepare(configuration, context);
        } } };
      };
    }
    await host.initialize();
  }
  await start();
  await store.update(state => {
    state.providers = [{ id: 'fixture', displayName: 'Isolated model fixture', engine: 'openai_compatible',
      apiUrl: `http://127.0.0.1:${server.address().port}/v1`, models: ['parent-model', 'member-model'], requiresAuth: false }];
    state.defaults = { providerId: 'fixture', modelId: 'parent-model' };
  });
  t.after(async () => {
    await host?.close();
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    assert.equal(dirname(root), await realpath(tmpdir()));
    assert.ok(basename(root).startsWith('codebuddy-role-member-'));
    await rm(root, { recursive: true, force: true });
  });
  const request = (method, input = {}) => host.request(method, input, connection);
  async function saveRole(overrides = {}) {
    const { profile } = await request('_codebuddy/agents/save', { profile: {
      name: 'Saved member', avatar: '🔬', prompt: 'ROLE_MEMBER_SENTINEL: Investigate only the assigned task.',
      capabilities: 'selected', skills: ['codebuddy-debug'], tools: ['read', 'skill'], mcpServers: [],
      inference: { model: { providerId: 'fixture', modelId: 'member-model' }, thinkingEffort: 'low' }, ...overrides,
    } });
    return profile;
  }
  async function createRole(overrides = {}) {
    const profile = await saveRole(overrides);
    const { sessionId } = await request('session/new', { cwd: root, mcpServers: [] });
    await request('_codebuddy/agents/select', { sessionId, id: profile.id, expectedRevision: 0 });
    return { profile, sessionId };
  }
  const prompt = (sessionId, text) => request('session/prompt', { sessionId, prompt: [{ type: 'text', text }] });
  const children = sessionId => native.listSubagentChildren(host.driver.nativeSessionId(sessionId));
  return { root, plans, requests, notifications, connection, plan, request, saveRole, createRole, prompt, children,
    get store() { return store; }, get native() { return native; }, get host() { return host; },
    async restart() { await host.close(); await start(); } };
}

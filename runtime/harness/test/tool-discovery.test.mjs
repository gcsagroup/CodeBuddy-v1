import { replyToNoActionReview } from './review-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtemp, mkdir, readFile, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHarnessDriver} from '../index.mjs';

// Load native SDK consumers after the same serialized bootstrap as the driver.
const {installToolDiscovery, projectOptionalValues} = await import('../tool-discovery.mjs');

// Resolve the scoped catalog at lookup time so registration and role changes are visible.
function registry(schemas) {
  return { schemas, view: agent => ({ visible: new Map(schemas(agent).map(tool => [tool.name, tool])) }) };
}

test('small chat evicts stale schemas while keeping the latest file family, permissions and rediscovery', async () => {
  const hooks = new Map();
  const shell = process.platform === 'win32' ? 'pwsh' : 'bash';
  const files = ['read', 'write', 'edit', shell];
  const catalog = ['git_status', 'git_diff', 'git_push', 'git_push_preview', ...files].map(name => ({
    name, description: 'details '.repeat(name === shell ? 570 : 140), parameters: { type: 'object' },
  }));
  const agent = { id: 'main', session: { id: 'chat', log: [], requestHeader: () => undefined } };
  let search, allowEdit = true;
  installToolDiscovery({
    tools: { ...registry(() => catalog), register: tool => { search = tool; }, get: () => search },
    systemPrompt: { section() {} }, on: (name, handler) => hooks.set(name, handler),
  }, agent, undefined, name => name !== 'edit' || allowEdit, true, undefined, [], undefined, () => true);
  const assemble = async () => (await hooks.get('system-prompt/assemble')({}, {}, async () => ({
    tools: [...catalog, search],
  }))).tools;
  const fit = (sessionId, contextWindow, purpose) =>
    hooks.get('codebuddy/request-fit')({ sessionId, fit: { contextWindow, purpose } });
  fit('chat', 12800);
  await search.execute({ query: '@git' });
  assert.ok((await assemble()).some(t => t.name === 'git_status'));
  fit('chat', 65536, 'compaction');
  fit('another', 65536);
  hooks.get('tools/result')({ agent, name: 'read' }, { isError: false });
  const active = await assemble();
  assert.deepEqual(active.map(t => t.name), [...files, 'search_mcp_tools']);
  assert.match(active.find(t => t.name === 'write').description, /incrementally/);
  assert.deepEqual(await assemble(), active);
  hooks.get('tools/result')({ agent, name: shell }, { isError: false });
  assert.deepEqual(await assemble(), active, 'a shell inspection must not evict the rest of the active file workflow');
  assert.ok(!catalog.find(t => t.name === 'write').description.includes('incrementally'));
  fit('chat', 65536);
  await search.execute({ names: ['git_status'] });
  allowEdit = false;
  const restored = await assemble();
  assert.ok(restored.some(t => t.name === 'git_status'));
  assert.ok(restored.some(t => t.name === 'read'));
  assert.ok(!restored.some(t => t.name === 'edit'));
  assert.equal(restored.find(t => t.name === 'write').description, catalog.find(t => t.name === 'write').description);
});

test('interactive discovery defers schemas while preserving native skill summary ownership', async () => {
  const hooks = new Map();
  const catalog = ['read', 'write', 'edit', 'skill', 'pwsh'].map(name => ({ name, description: 'usable with pwsh', parameters: { type: 'object' } }));
  const agent = { id: 'main', session: { log: [], requestHeader: () => undefined } };
  let search;
  installToolDiscovery({
    tools: { ...registry(() => catalog), register: tool => { search = tool; }, get: () => search },
    systemPrompt: { section() {} }, on: (name, handler) => hooks.set(name, handler),
  }, agent, undefined, name => name !== 'edit', true, undefined, [], undefined, () => true);
  const assemble = async () => hooks.get('system-prompt/assemble')({}, {}, async () => ({
    tools: [...catalog, search], sections: [{ name: 'codebuddy:session-instructions', text: 'Always follow the project rules.' }],
  }));
  const messages = ['user', 'skill-invocation', 'skill-catalog'].map(kind => ({ source: { kind } }));
  const step = async () => hooks.has('agent/pre-step')
    ? (await hooks.get('agent/pre-step')({ agent }, async () => ({ messages }))).messages : messages;
  assert.deepEqual((await assemble()).tools.map(t => t.name), ['skill', 'search_mcp_tools']);
  const shell = await search.execute({ query: 'pwsh' });
  assert.deepEqual(shell.tools.map(tool => tool.name), ['pwsh']);
  assert.deepEqual((await assemble()).tools.map(t => t.name), ['skill', 'pwsh', 'search_mcp_tools']);
  hooks.get('session/event')(agent.session, { type: 'turn/end' });
  assert.equal((await assemble()).sections[0].text, 'Always follow the project rules.');
  assert.deepEqual(await step(), messages, 'the model needs skill summaries before discovering the loader');
  const found = await search.execute({ names: ['read', 'skill', 'edit'] });
  assert.deepEqual(found.missingNames, ['edit']);
  assert.deepEqual(JSON.parse(search.output.render({}, found)[0].text).tools, ['read', 'skill']);
  const receipt = JSON.parse(search.output.render({}, found)[0].text);
  assert.equal(receipt.discoveryOnly, true);
  assert.equal(receipt.stage, 'schemas_loaded');
  assert.equal(receipt.schemas, undefined, 'First deferred load stays compact');
  const repeated = JSON.parse(search.output.render({}, await search.execute({ names: ['read', 'edit'] }))[0].text);
  assert.deepEqual(repeated.schemas, [catalog[0]], 'Repeated loading exposes the current callable schema without granting a masked tool');
  assert.deepEqual(repeated.missingNames, ['edit']);
  assert.equal(repeated.discoveryOnly, true);
  assert.equal((await assemble()).tools.find(t => t.name === search.name).description, search.description,
    'after discovery restore direct invocation guidance instead of inviting another lookup');
  assert.match(receipt.guidance, /none of these tools has executed/);
  assert.deepEqual((await assemble()).tools.map(t => t.name), ['read', 'skill', 'search_mcp_tools']);
  assert.deepEqual(await step(), messages);
  hooks.get('session/event')(agent.session, { type: 'turn/end' });
  assert.deepEqual((await assemble()).tools.map(t => t.name), ['skill', 'search_mcp_tools']);
  const group = await search.execute({ query: '@code' });
  assert.deepEqual((await search.execute({ query: '@code file shell' })).tools, group.tools);
  const available = process.platform === 'win32' ? ['read', 'write', 'pwsh'] : ['read', 'write'];
  assert.deepEqual(group.tools.map(tool => tool.name), available);
  assert.ok(group.missingNames.includes('edit'));
  const shown = JSON.parse(search.output.render({}, group)[0].text);
  assert.deepEqual(shown.missingNames, group.missingNames);
  assert.equal(shown.pendingServers, undefined);
  assert.deepEqual((await assemble()).tools.map(t => t.name).sort(), [...available, 'skill', 'search_mcp_tools'].sort());
  assert.deepEqual((await search.execute({ names: ['write'] })).tools.map(t => t.name), ['write']);
});

test('file operations and shell jobs offer scoped continuation schemas without execution or permission changes', async () => {
  const hooks = new Map(), agent = { id: 'owner', session: { log: [], requestHeader() {} } };
  const shell = process.platform === 'win32' ? 'pwsh' : 'bash';
  const catalog = ['read', 'write', 'edit', shell, 'browser_control', 'skill'].map(name => ({ name }));
  let search, shellAllowed = true, readAllowed = false, schemaCopies = 0;
  installToolDiscovery({ tools: { view: () => ({ visible: new Map(catalog.map(t => [t.name, t])) }), schemas: () => { schemaCopies++; return catalog; }, register: t => { search = t; }, get: () => search },
    systemPrompt: { section() {} }, on: (n, h) => hooks.set(n, h) }, agent, undefined,
    name => (name !== 'read' || readAllowed) && (name !== shell || shellAllowed), true);
  const shown = async () => (await hooks.get('system-prompt/assemble')({}, {}, async () => ({ tools: [...catalog, search] }))).tools.map(t => t.name);
  const reset = () => hooks.get('session/event')(agent.session, { type: 'turn/end' });
  const result = (name, value, owner = agent) => hooks.get('tools/result')({ name, agent: owner }, value);
  const beforeReceipt = schemaCopies;
  result('write', { isError: true });
  assert.equal(schemaCopies, beforeReceipt, 'a receipt needs no schema copies');
  assert.equal((await shown()).includes(shell), false, 'failed or denied writes do not imply a completed editing workflow');
  reset();
  result('edit', { isError: false }, { id: 'another-agent' });
  assert.deepEqual(await shown(), ['skill', 'search_mcp_tools']);
  for (const name of ['write', 'edit']) {
    reset(); result(name, { isError: false });
    assert.deepEqual(await shown(), ['write', 'edit', shell, 'skill', 'search_mcp_tools']);
    shellAllowed = false;
    assert.deepEqual(await shown(), ['write', 'edit', 'skill', 'search_mcp_tools'], 'the current role mask still wins after selection');
    shellAllowed = true;
  }
  reset();
  assert.deepEqual(await shown(), ['skill', 'search_mcp_tools'], 'completed-turn schemas do not accumulate across unrelated turns');
  result('skill', { value: { provider: 'other-provider', name: 'verification-before-completion' } });
  assert.equal((await shown()).includes(shell), false);
  result('skill', { value: { provider: 'codebuddy-superpowers-skills', name: 'verification-before-completion' } });
  assert.deepEqual(await shown(), [shell, 'skill', 'search_mcp_tools']);
  reset(); readAllowed = true;
  result('read', { isError: true });
  assert.deepEqual(await shown(), ['read', 'skill', 'search_mcp_tools']);
  result('read', { isError: false });
  assert.deepEqual(await shown(), ['read', 'write', 'edit', shell, 'skill', 'search_mcp_tools']);
  catalog.push({ name: 'job_output' });
  for (const kind of ['background', 'promoted']) {
    reset();
    const started = { isError: false, value: { kind, jobId: 'pwsh-4' } };
    result(shell, started, { id: 'another-agent' });
    result(shell, { isError: true, value: started.value });
    result(shell, { value: { kind: 'foreground', exitCode: 0 } });
    assert.ok(!(await shown()).includes('job_output'));
    result(shell, started);
    assert.ok((await shown()).includes('job_output'));
  }
  reset();
  assert.ok(!(await shown()).includes('job_output'));
});

for (const compact of [false, true]) test(`agent authoring keeps only its thin scoped catalog resident (compact=${compact})`, async () => {
  const hooks = new Map(), agent = { id: 'owner', session: { log: [{ type: 'turn/start' }], requestHeader: () => ({
    tools: [{ name: 'search_mcp_tools' }, { name: 'read_agent_catalog' }],
  }) } };
  let allowed = true, registered = true, search;
  const catalog = [{ name: 'read_agent_catalog', parameters: { type: 'object', properties: {} } },
    { name: 'propose_agent_configuration', parameters: { type: 'object', properties: { proposal: { type: 'string' } } } },
    ...Array.from({ length: 1000 }, (_, i) => ({ name: `mcp__catalog__tool_${i}` }))];
  const current = () => registered ? catalog : catalog.filter(tool => tool.name !== 'read_agent_catalog');
  installToolDiscovery({ tools: { view: () => ({ visible: new Map(current().map(tool => [tool.name, tool])) }), schemas: current, register: tool => { search = tool; }, get: () => search },
    systemPrompt: { section() {} }, on: (name, hook) => hooks.set(name, hook) }, agent, undefined,
    name => allowed || name !== 'read_agent_catalog', compact);
  const assemble = () => hooks.get('system-prompt/assemble')({}, {}, async () => ({ tools: [...current(), search],
    sections: [{ name: 'codebuddy:behavior', text: 'Task guidance' }], contexts: [{ name: 'working-directory:current' }] }));
  const initial = await assemble();
  assert.deepEqual(initial.tools.map(tool => tool.name), ['read_agent_catalog', 'search_mcp_tools']);
  if (compact) {
    assert.deepEqual(initial.sections, [], 'restoring the resident entry cannot retain optional behavior guidance');
    assert.deepEqual(initial.contexts, []);
  }
  hooks.get('tools/result')({ agent, name: 'read_agent_catalog' }, { isError: false });
  assert.deepEqual((await assemble()).sections, initial.sections, 'reading metadata cannot occupy the selection cache');
  const proposal = await search.execute({ names: ['propose_agent_configuration'] });
  assert.equal(proposal.discoveryOnly, true);
  assert.deepEqual(proposal.tools.map(tool => tool.name), ['propose_agent_configuration']);
  assert.ok((await assemble()).tools.some(tool => tool.name === 'propose_agent_configuration'));
  for (let i = 0; i < 17; i++) await search.execute({ names: [`mcp__catalog__tool_${i}`] });
  const loaded = (await assemble()).tools.map(tool => tool.name);
  assert.ok(loaded.includes('read_agent_catalog'), 'the resident index survives cache eviction');
  assert.ok(!loaded.includes('mcp__catalog__tool_0'));
  assert.equal(loaded.filter(name => name.startsWith('mcp__')).length, 16);
  if (compact) {
    hooks.get('session/event')(agent.session, { type: 'turn/end' });
    assert.deepEqual((await assemble()).tools.map(tool => tool.name), ['read_agent_catalog', 'search_mcp_tools']);
    assert.deepEqual((await assemble()).sections, []);
  }
  allowed = false;
  assert.ok(!(await assemble()).tools.some(tool => tool.name === 'read_agent_catalog'), 'the role applicability owner may remove the entry');
  allowed = true; registered = false;
  assert.ok(!(await assemble()).tools.some(tool => tool.name === 'read_agent_catalog'), 'discovery must not add an absent root-only tool to a child registry');
});

test('a named local file offers scoped coding tools without executing or exposing other capabilities', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'discovery-path-'));
  await writeFile(path.join(root, 'entry.ts'), 'export {}');
  const hooks = new Map(), agent = {id:'owner', session:{log:[], requestHeader(){}}};
  const catalog = ['read','edit','write','bash','pwsh'].map(name => ({name}));
  let search;
  installToolDiscovery({systemPrompt:{section(){}},
    tools:{view: () => ({ visible: new Map(catalog.map(t => [t.name, t])) }), schemas:()=>catalog,register:t=>{search=t},get:()=>search}, on:(n,h)=>hooks.set(n,h)},
    agent, undefined, n=>n!=='write', true, ()=>root);
  const claim=text=>hooks.get('agent/inbox/claimed')({agent,message:{source:{kind:'user'},content:[{type:'text',text}]}});
  const schemas=async()=>(await hooks.get('system-prompt/assemble')({}, {}, async()=>({tools:[...catalog,search]}))).tools;
  const shown=async()=>(await schemas()).map(t=>t.name);
  await claim('Does missing.ts exist?');
  assert.deepEqual(await shown(), ['search_mcp_tools']);
  await mkdir(path.join(root,'nested'));
  await writeFile(path.join(root,'nested','item.ts'),'export {}');
  const external=await mkdtemp(path.join(tmpdir(),'discovery-external-'));
  await writeFile(path.join(external,'entry.ts'),'export {}');
  await symlink(external,path.join(root,'linked'),process.platform==='win32'?'junction':'dir');
  await claim('https://host/entry.ts ../entry.ts /nested/item.ts C:\\remote\\entry.ts \\\\host\\entry.ts linked/entry.ts');
  assert.deepEqual(await shown(), ['search_mcp_tools'],'external references and links cannot advertise a project file by basename');
  await claim('Explain entry.ts without changing it.');
  const offered = ['read',process.platform==='win32'?'pwsh':'bash','search_mcp_tools'];
  assert.deepEqual(await shown(), offered);
  const discovery = (await schemas()).find(tool => tool.name === 'search_mcp_tools');
  assert.match(discovery.description, /entry\.ts/);
  assert.match(discovery.description, /exact name/i);
  assert.doesNotMatch(discovery.description, /\bread\b/i, 'a location hint does not instruct the model to read again');
  hooks.get('tools/result')({agent,name:'read'},{isError:true});
  assert.deepEqual(await shown(), offered);
  hooks.get('tools/result')({agent,name:'read'},{isError:false});
  assert.deepEqual(await shown(), ['read','edit',process.platform==='win32'?'pwsh':'bash','search_mcp_tools'],
    'successful file inspection offers the family while the denied write schema stays hidden');
  assert.equal(await readFile(path.join(root,'entry.ts'),'utf8'), 'export {}');
  hooks.get('session/event')(agent.session,{type:'turn/end'});
  assert.deepEqual(await shown(), ['search_mcp_tools']);
});

test('discovery avoids weak keyword matches without losing exact names or pagination', async () => {
  const catalog = [
    { name: 'skill', description: 'Load an installed skill' },
    { name: 'install_skill', description: 'Install a skill for Office' },
    { name: 'generate_image', description: 'Consult the matching skill first' },
    { name: 'ledger_summary', description: 'Quarterly invoice totals by region' },
    { name: 'weather_summary', description: 'Weather by region' },
    { name: 'invoice_pdf', description: 'Read invoice documents' },
    { name: 'web_fetch', description: 'Fetch the content of a specific HTTP(S) URL and return it decoded to text.' },
    { name: 'git_pull', description: 'Fetch the selected remote branch and fast-forward the current clean branch only.' },
  ];
  const agent = { id: 'owner', session: { log: [], requestHeader() {} } }, hooks = new Map();
  let search;
  installToolDiscovery({ tools: { ...registry(() => catalog), register: t => { search = t; }, get: () => search },
    systemPrompt: { section() {} }, on: (n, h) => hooks.set(n, h) }, agent, undefined, () => true, true);
  assert.deepEqual((await search.execute({ query: 'skill office-xlsx' })).tools.map(t => t.name), ['skill']);
  hooks.get('session/event')(agent.session, { type: 'turn/end' });
  const found = await search.execute({ query: 'invoice totals region invoice' });
  assert.deepEqual(found.tools, []);
  assert.deepEqual(found.candidates.map(t => t.name), ['ledger_summary']);
  const shown = await hooks.get('system-prompt/assemble')({}, {}, async () => ({ tools: [...catalog, search] }));
  assert.deepEqual(shown.tools.map(t => t.name), ['skill', 'search_mcp_tools'], 'ranked candidates do not load schemas');
  const rendered = JSON.parse(search.output.render({}, found)[0].text);
  assert.equal(rendered.candidates[0].description, catalog[3].description);
  assert.ok(!('parameters' in rendered.candidates[0]));
  assert.deepEqual((await search.execute({ names: ['weather_summary'] })).tools.map(t => t.name), ['weather_summary']);
  assert.deepEqual((await search.execute({ query: 'fetch webpage scrape html' })).candidates.map(t => t.name), ['web_fetch']);
  const page = await search.execute({});
  assert.equal(page.totalMatches, 8);
  assert.equal((await search.execute({ offset: page.nextOffset })).candidates.length, 3);
});

test('a vague delivery search cannot silently load a browser schema', async () => {
  const browser = { name: 'browser_control', description: 'Present a browser page to the user; open a local file for acceptance.', parameters: { type: 'object', properties: { operation: { type: 'string' } } } };
  const hooks = new Map(); let search;
  const agent = { id: 'owner', session: { log: [], requestHeader() {} } };
  installToolDiscovery({ tools: { ...registry(() => [browser]), register: t => { search = t; }, get: () => search },
    systemPrompt: { section() {} }, on: (n,h) => hooks.set(n,h) }, agent, undefined, () => true, true);
  const found = await search.execute({ query: 'present final deliverable file to user' });
  assert.deepEqual(found.tools, []);
  assert.equal(found.candidates[0].name, browser.name);
  const assemble = () => hooks.get('system-prompt/assemble')({}, {}, async () => ({ tools: [browser, search] }));
  assert.deepEqual((await assemble()).tools.map(t=>t.name), ['search_mcp_tools']);
  await search.execute({ names: [browser.name] });
  assert.deepEqual((await assemble()).tools.map(t=>t.name), ['browser_control','search_mcp_tools']);
});

test('invalid edit recovers through write and one-call sandbox approval without widening the session', { timeout: 30000 }, async t => {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw); if (replyToNoActionReview(body, res)) return;
    requests.push(body);
    const receipts = body.messages.filter(m => m.role === 'tool');
    const proposals = [
      ['search_mcp_tools', { query: '@code' }],
      ['edit', { file_path: 'recovery.txt', old_string: '', new_string: 'once' }],
      ['write', { file_path: 'recovery.txt', content: 'once' }],
      ['write', { file_path: 'recovery.txt', content: 'once', sandbox_permissions: 'workspace-write', justification: 'Write the requested isolated output once.' }],
    ];
    const proposal = proposals[receipts.length];
    const delta = proposal ? { tool_calls: [{ index: 0, id: 'repair-' + receipts.length, type: 'function', function: { name: proposal[0], arguments: JSON.stringify(proposal[1]) } }] } : { content: 'Finished checking the tool receipts.' };
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end('data: ' + JSON.stringify({ id: 'repair', object: 'chat.completion.chunk', model: body.model,
      choices: [{ index: 0, delta, finish_reason: proposal ? 'tool_calls' : 'stop' }] }) + '\n\ndata: [DONE]\n\n');
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const root = await mkdtemp(path.join(tmpdir(), 'toolbox-recovery-'));
  const driver = await createHarnessDriver({ dataDir: path.join(root, 'state'), cwd: root });
  t.after(async () => { await driver.close(); server.closeAllConnections(); await new Promise(r => server.close(r)); });
  for (const allow of [true, false]) {
    const cwd = path.join(root, String(allow)); await mkdir(cwd);
    const { sessionId } = await driver.createSession({ cwd,
      provider: { id: 'fixture', baseUrl: `http://127.0.0.1:${server.address().port}/v1`, contextWindow: 65536 },
      model: 'fixture', options: { mainAgentRole: { baseline: () => null, input: () => null } } });
    await driver.permissions(sessionId, { preset: 'read-only' });
    const approvals = [], start = requests.length;
    await driver.prompt(sessionId, 'Create the isolated output using the appropriate file operation.', {
      onToolPolicy: () => ({ kind: 'allow' }), onPermission: async call => {
        approvals.push(call); await assert.rejects(readFile(path.join(cwd, 'recovery.txt')), { code: 'ENOENT' }); return allow;
      },
    });
    const turns = requests.slice(start);
    const edit = turns[1].tools.find(t => t.function.name === 'edit').function;
    assert.equal(edit.parameters.properties.old_string.minLength, 1);
    assert.match(edit.description, /new file use write/);
    assert.ok(turns[1].tools.some(t => t.function.name === 'write'));
    assert.match(JSON.stringify(turns[2].messages), /old_string must be a non-empty string/);
    assert.match(JSON.stringify(turns[3].messages), /sandbox/);
    assert.equal(approvals.length, 1, 'only the exact escalation requests approval');
    assert.equal((await driver.permissions(sessionId)).preset, 'read-only');
    if (allow) assert.equal(await readFile(path.join(cwd, 'recovery.txt'), 'utf8'), 'once');
    else await assert.rejects(readFile(path.join(cwd, 'recovery.txt')), { code: 'ENOENT' });
  }
});

test('first provider request can inspect a supplied workspace filename without a discovery round trip', {timeout:30000}, async t => {
  let names;
  const server = http.createServer(async(req,res)=>{
    let raw='';for await(const chunk of req) raw+=chunk;
    const request=JSON.parse(raw);if(replyToNoActionReview(request,res))return;
    names ??= request.tools?.map(t=>t.function.name);
    res.writeHead(200,{'content-type':'text/event-stream'});
    res.end('data: '+JSON.stringify({id:'entry',object:'chat.completion.chunk',created:1,model:'fixture',
      choices:[{index:0,delta:{role:'assistant',content:'ok'},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n');
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const root=await mkdtemp(path.join(tmpdir(),'codebuddy-read-first-'));
  await writeFile(path.join(root,'entry.ts'),'export {}');
  await mkdir(path.join(root,'package'));
  await writeFile(path.join(root,'package','api.ts'),'export {}');
  const driver=await createHarnessDriver({dataDir:path.join(root,'state'),cwd:root});
  t.after(async()=>{await driver.close();server.closeAllConnections();await new Promise(r=>server.close(r));});
  const session=await driver.createSession({cwd:root,provider:{id:'fixture',baseUrl:`http://127.0.0.1:${server.address().port}/v1`,contextWindow:65536},
    model:'fixture',options:{mainAgentRole:{baseline:()=>null,input:()=>null}}});
  await driver.prompt(session.sessionId,'Compare 1.0.0 to 2.0.0, 3.3.1, 4.3.1 and 5.0.0 in package/api.ts',{onPermission:()=>true});
  assert.deepEqual(names?.sort(), ['read','skill',process.platform==='win32'?'pwsh':'bash','search_mcp_tools'].sort());
  names = undefined;
  await driver.prompt(session.sessionId,'Hello',{onPermission:()=>true});
  assert.deepEqual(names.sort(),['search_mcp_tools','skill']);
});

test('wrong tool casing and missing arguments recover without replaying or granting execution', {timeout:60000}, async t => {
 const shell=process.platform==='win32'?'pwsh':'bash', requests=[];
 const server=http.createServer(async(req,res)=>{
  let raw='';for await(const chunk of req)raw+=chunk;
  const request=JSON.parse(raw);
    if (replyToNoActionReview(request, res)) return;requests.push(request);
  const user=request.messages.findLastIndex(message=>message.role==='user');
  const results=request.messages.slice(user+1).filter(message=>message.role==='tool');
  res.writeHead(200,{'content-type':'text/event-stream'});
  const emit=(delta,finish_reason=null)=>res.write(`data: ${JSON.stringify({id:'schema-repair',object:'chat.completion.chunk',created:1,model:request.model,choices:[{index:0,delta,finish_reason}]})}\n\n`);
  if(results.length<3){
   const args=results.length===1?{description:'Missing execution command'}:{command:'echo DISCOVERY_SCHEMA_OK >> proof.txt'};
   emit({tool_calls:[{index:0,id:'shell-'+results.length,type:'function',function:{name:results.length===0?shell.toUpperCase():shell,arguments:JSON.stringify(args)}}]});emit({},'tool_calls');
  }else{emit({content:'done'});emit({},'stop');}
  res.end('data: [DONE]\n\n');
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const root=await mkdtemp(path.join(tmpdir(),'harness-schema-repair-'));
 const driver=await createHarnessDriver({dataDir:path.join(root,'state'),cwd:root});
 t.after(async()=>{await driver.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
 for(const allow of [true,false]){
  const cwd=path.join(root,allow?'allowed':'denied');await mkdir(cwd);
  const session=await driver.createSession({cwd,provider:{id:'fixture',baseUrl:`http://127.0.0.1:${server.address().port}/v1`,contextWindow:65536},model:'fixture'});
  const start=requests.length, approvals=[];
  await driver.prompt(session.sessionId,'Run the isolated schema repair fixture',{
   onToolPolicy:()=>({kind:'ask'}),onPermission:async({name})=>{approvals.push(name);return allow;},
  });
  const turns=requests.slice(start);
  assert.equal(turns[0].tools.some(tool=>tool.function.name===shell),false);
  const schema=turns[2].tools.find(tool=>tool.function.name===shell)?.function.parameters;
  assert.ok(schema?.required.includes('command'),'validation failure must reveal the execution field on the next request');
  assert.equal(schema?.required.includes('description'),false,'a missing UI label must not reject a valid command');
  if (allow) {
    assert.match(JSON.stringify(turns[1].messages), /previous tool call was rejected/);
    assert.match(JSON.stringify(turns[2].messages), /previous tool call was rejected/);
  }
  assert.deepEqual(approvals,[shell,shell],'reject unknown names before asking, and retain approval for every registered tool attempt');
  if(allow)assert.equal((await readFile(path.join(cwd,'proof.txt'),'utf8')).trim(),'DISCOVERY_SCHEMA_OK','invalid calls are not dispatched or replayed');
  else await assert.rejects(readFile(path.join(cwd,'proof.txt')), {code:'ENOENT'});
 }
});

test('Office selection reveals only scoped prerequisites; spelling hints never execute or restore revoked tools', async () => {
  const hooks = new Map(), sections = new Map(); let search;
  let catalog = ['skill','read','write','edit','pwsh','bash','load_workspace_dependencies','generate_image'].map(name=>({name,parameters:{type:'object'}}));
  const agent={id:'owner',session:{log:[],requestHeader(){}}};
  installToolDiscovery({tools:{view: () => ({ visible: new Map(catalog.map(t => [t.name, t])) }), schemas:()=>catalog,register:t=>{search=t},get:()=>search},
    systemPrompt:{section:s=>sections.set(s.name,s)},on:(n,h)=>hooks.set(n,h)},agent,undefined,n=>n!=='write',true);
  const result=(name,value,isError=false)=>hooks.get('tools/result')({agent,name},{isError,value});
  const names=async()=>(await hooks.get('system-prompt/assemble')({}, {},async()=>({tools:[...catalog,search]}))).tools.map(t=>t.name);
  result('skill',{provider:'third-party',name:'office-xlsx'});
  assert.deepEqual(await names(),['skill','search_mcp_tools']);
  result('skill',{provider:'dsh-office',name:'office-xlsx'},true);
  assert.deepEqual(await names(),['skill','search_mcp_tools']);
  result('skill',{provider:'dsh-office',name:'office-xlsx'});
  assert.deepEqual((await names()).sort(),['skill','read','edit',process.platform==='win32'?'pwsh':'bash','load_workspace_dependencies','search_mcp_tools'].sort());
  hooks.get('session/event')(agent.session,{type:'turn/end'});
  hooks.get('tools/result')({agent,name:'Skill'},{isError:true,error:{info:{code:'UNKNOWN_TOOL'}}});
  assert.match(sections.get('codebuddy:tool-call-correction').text(), /"name":"skill"/);
  assert.deepEqual(await names(),['skill','search_mcp_tools']);
  catalog=catalog.filter(t=>t.name!=='skill');
  assert.equal(sections.get('codebuddy:tool-call-correction').text(),'');
  assert.deepEqual(await names(),['search_mcp_tools']);
});

test('result-driven discovery respects agent and registry boundaries', async()=>{
 let catalog=[{name:'bash',parameters:{type:'object'}}];const hooks=new Map();
 const ctx={tools:{view: () => ({ visible: new Map(catalog.map(t => [t.name, t])) }), schemas:()=>catalog,get(){},register(){}},systemPrompt:{section(){}},on(name,hook){hooks.set(name,hook);}};
 const agent={id:'owner',session:{requestHeader:()=>undefined}};
 installToolDiscovery(ctx,agent);
 const assemble=()=>hooks.get('system-prompt/assemble')({}, {}, async()=>({tools:catalog}));
 hooks.get('tools/result')({agent:{id:'peer'},name:'bash'},{isError:true});
 assert.deepEqual((await assemble()).tools,[]);
 hooks.get('tools/result')({agent,name:'bash'},{isError:true});
 assert.deepEqual((await assemble()).tools,catalog);
 catalog=[];
 assert.deepEqual((await assemble()).tools,[],'remembered selection cannot restore a revoked tool');
});

test('Ollama optional-value declarations preserve required nulls, payload data and the registry', async () => {
 const parameters = {type:'object',properties:{
   location:{type:['string','null'],description:'City',default:null},
   coordinates:{anyOf:[{$ref:'#/$defs/Coordinates'},{type:'null'}]},
   requiredNull:{type:['string','null']},
   nullOnly:{type:'null'},
   nested:{type:'object',properties:{enabled:{type:['boolean','null']}}},
   values:{type:'array',items:{type:['string','null']}},
   payload:{type:'object',default:{properties:{x:{type:['string','null']}}}},
 },required:['requiredNull'], $defs:{Coordinates:{type:'object',properties:{latitude:{type:'number'},longitude:{type:'number'}},required:['latitude','longitude']}}};
 const original = structuredClone(parameters);
 const catalog = [{name:'mcp__queries__weather',parameters}];
 let hook,search,endpoint='https://ollama.com/v1';
 const ctx={tools:{...registry(()=>catalog),get:()=>search,register(t){search=t;}},systemPrompt:{section(){}},on(_n,h){hook=h;}};
 installToolDiscovery(ctx,{session:{requestHeader:()=>undefined}},()=>endpoint);
 const found = await search.execute({names:[catalog[0].name]});
 const projected = found.tools[0].parameters;
 assert.deepEqual(projected.properties.location,{type:'string',description:'City'});
 assert.deepEqual(projected.properties.coordinates,parameters.$defs.Coordinates);
 assert.deepEqual(projected.properties.requiredNull,original.properties.requiredNull);
 assert.deepEqual(projected.properties.nullOnly,original.properties.nullOnly);
 assert.deepEqual(projected.properties.values,original.properties.values,'null array entries are meaningful values');
 assert.deepEqual(projected.properties.payload,original.properties.payload,'defaults are data, not schemas');
 assert.equal(projected.properties.nested.properties.enabled.type,'boolean');
 assert.deepEqual(parameters,original,'discovery must not alter canonical validation');
 assert.deepEqual((await hook({}, {},async()=>({tools:catalog}))).tools[0].parameters,projected);
 endpoint='https://example.com/v1';
 assert.equal((await hook({}, {},async()=>({tools:catalog}))).tools[0],catalog[0],'model changes must not retain another route projection');
 assert.equal((await search.execute({names:[catalog[0].name]})).tools[0],catalog[0]);
});

test('optional projection does not overwrite intersecting union constraints', () => {
 const schema={type:'object',properties:{choice:{type:'number',anyOf:[{type:'integer',minimum:1},{type:'null'}]}}};
 const projected=projectOptionalValues(schema);
 assert.equal(projected.properties.choice.type,'number');
 assert.deepEqual(projected.properties.choice.anyOf,[{type:'integer',minimum:1}]);
 assert.deepEqual(schema.properties.choice.anyOf,[{type:'integer',minimum:1},{type:'null'}]);
});

test('model declaration references retain constraints, cycles and reference scopes', () => {
 const schema={type:'object',properties:{
   coordinate:{$ref:'#/$defs/alias',description:'Chosen coordinates'},
   constrained:{$ref:'#/$defs/number',minimum:5},
   recursive:{$ref:'#/$defs/node'},
   external:{$ref:'https://example.com/schema.json'},
   missing:{$ref:'#/$defs/missing'},
   escaped:{$ref:'#/$defs/a~1b~0c'},
   resource:{$id:'nested.json',$ref:'#/$defs/number'},
 },$defs:{
   alias:{$ref:'#/$defs/coordinate'},
   coordinate:{type:'object',properties:{latitude:{type:'number'}},required:['latitude']},
   number:{type:'number',minimum:1},
   node:{type:'object',properties:{next:{$ref:'#/$defs/node'}}},
   'a/b~c':{type:'string'},
 }};
 const original=structuredClone(schema);
 const result=projectOptionalValues(schema);
 assert.deepEqual(result.properties.coordinate,{...schema.$defs.coordinate,description:'Chosen coordinates'});
 assert.deepEqual(result.properties.constrained,{minimum:5,allOf:[schema.$defs.number]});
 assert.deepEqual(result.properties.recursive,schema.$defs.node);
 for(const name of ['external','missing','resource']) assert.deepEqual(result.properties[name],schema.properties[name]);
 assert.deepEqual(result.properties.escaped,{type:'string'});
 assert.deepEqual(schema,original);
});

test('native capabilities and guidance are loaded on demand without removing their registry entries', async () => {
 const names=['read','pwsh','edit','skill','project_memory','create_goal','subagent','job_list','web_fetch','load_workspace_dependencies'];
 const catalog=names.map(name=>({name,description:name,parameters:{type:'object',properties:{}}}));
 let hook,search;
 const ctx={tools:{...registry(()=>catalog),get:()=>search,register(t){search=t;}},systemPrompt:{section(){}},on(_n,h){hook=h;}};
 installToolDiscovery(ctx,{session:{requestHeader:()=>undefined}});
 const assembly=()=>({tools:catalog,sections:['tool:read','tool:pwsh','tool:edit','tool:goal','tool:subagent','codebuddy:subagent-reuse','tool:jobs','tool:web_fetch','tool:load_workspace_dependencies','sandbox'].map(name=>({name,text:name}))});
 const initial=await hook({}, {}, async()=>assembly());
 assert.deepEqual(initial.tools.map(t=>t.name),['read','edit','skill']);
 assert.deepEqual(initial.sections.map(s=>s.name),['tool:read','tool:edit','sandbox']);
 for(const name of names.slice(1).filter(name=>name!=='skill')) {
   const found=await search.execute({names:[name]});
   assert.equal(found.tools[0].name,name);
   assert.ok((await hook({}, {}, async()=>assembly())).tools.some(t=>t.name===name));
 }
 assert.deepEqual(ctx.tools.schemas().map(t=>t.name),names);
 const loaded=await hook({}, {}, async()=>assembly());
 assert.deepEqual(loaded.sections.map(s=>s.name),assembly().sections.map(s=>s.name));
});

test('delivery tools are present in the first request only when the scoped registry allows them', async () => {
 let hook;
 let catalog = ['read', 'write', 'edit', 'browser_control', 'pwsh'].map(name => ({ name }));
 installToolDiscovery({ tools: { ...registry(() => catalog), get() {}, register() {} },
   systemPrompt: { section() {} }, on(_name, callback) { hook = callback; } },
   { session: { requestHeader: () => undefined } });
 const assemble = () => hook({}, {}, async () => ({ tools: catalog }));
 assert.deepEqual((await assemble()).tools.map(t => t.name), ['read', 'write', 'edit', 'browser_control']);
 catalog = catalog.filter(t => !['write', 'browser_control'].includes(t.name));
 assert.deepEqual((await assemble()).tools.map(t => t.name), ['read', 'edit']);
});

for (const compact of [false, true]) test(`existing native children keep continuation tools visible across turn reset (compact=${compact})`, async () => {
  const hooks = new Map(), agent = { id: 'parent', session: { log: [], requestHeader: () => undefined } };
  let children = [], allowed = true, readable = true, canCreate = true;
  const catalog = ['subagent', 'send_message', 'list_agents', 'interrupt_agent'].map(name => ({ name }));
  installToolDiscovery({
    tools: { ...registry(() => catalog), get() {}, register() {} }, systemPrompt: { section() {} },
    on(name, hook) { hooks.set(name, hook); },
    sessionProjections: { snapshot(session, names) {
      assert.equal(session, agent.session);
      assert.deepEqual(names, ['subagentCatalog']);
      if (!readable) throw new Error('Native observation unavailable');
      return { values: { subagentCatalog: children } };
    } },
  }, agent, undefined, name => (canCreate || name !== 'subagent') && (allowed || name !== 'send_message'), compact);
  const assemble = () => hooks.get('system-prompt/assemble')({}, {}, async () => ({
    tools: catalog, sections: [{ name: 'codebuddy:subagent-reuse', text: 'Reuse the original child identity.' }],
  }));
  const creation = compact ? ['subagent'] : [];
  assert.deepEqual((await assemble()).tools.map(t => t.name), creation);
  children = [{ id: 'original', mode: 'continuable' }];
  const recovery = await assemble();
  assert.deepEqual(recovery.tools.map(t => t.name), [...creation, 'send_message', 'list_agents'],
    'The first recovery request must expose continuation without creating a replacement');
  assert.equal(recovery.sections.length, 1);
  canCreate = false;
  assert.deepEqual((await assemble()).tools.map(t => t.name), ['send_message', 'list_agents'],
    'depth exhaustion removes creation without hiding existing-child controls');
  canCreate = true;
  if (compact) hooks.get('session/event')(agent.session, { type: 'turn/end' });
  assert.deepEqual((await assemble()).tools.map(t => t.name), [...creation, 'send_message', 'list_agents']);
  allowed = false;
  assert.deepEqual((await assemble()).tools.map(t => t.name), [...creation, 'list_agents'], 'Discovery cannot widen the scoped registry');
  children = [{ id: 'one-shot', mode: 'one-shot' }];
  assert.deepEqual((await assemble()).tools.map(t => t.name), creation);
  readable = false;
  assert.deepEqual((await assemble()).tools.map(t => t.name), creation, 'Unavailable native facts cannot fabricate a resumable child');
});

test('automatic continuation schemas leave the sixteen explicit selections intact after a header roundtrip', async () => {
  const names = Array.from({ length: 16 }, (_, i) => `mcp__fixture__tool_${i}`);
  const catalog = [...names, 'send_message', 'list_agents'].map(name => ({ name }));
  const children = [{ id: 'original', mode: 'continuable' }];
  function install(previous) {
    let hook, search;
    const agent = { session: { requestHeader: () => previous } };
    installToolDiscovery({ tools: { ...registry(() => catalog), get: () => search, register(t) { search = t; } },
      systemPrompt: { section() {} }, on(name, callback) { if (name === 'system-prompt/assemble') hook = callback; },
      sessionProjections: { snapshot: () => ({ values: { subagentCatalog: children } }) },
    }, agent);
    return { search: () => search, assemble: () => hook({}, {}, async () => ({ tools: [...catalog, search] })) };
  }
  const initial = install();
  for (const name of names) await initial.search().execute({ names: [name] });
  const header = await initial.assemble();
  assert.deepEqual(header.tools.filter(t => names.includes(t.name)).map(t => t.name), names);
  const restored = install({ tools: header.tools });
  assert.deepEqual((await restored.assemble()).tools.filter(t => names.includes(t.name)).map(t => t.name), names,
    'Automatically displayed continuation tools cannot evict explicitly discovered schemas during cold recovery');
  children.length = 0;
  const childReporter = install({ tools: [{ name: 'search_mcp_tools' }, { name: 'send_message' }] });
  assert.ok((await childReporter.assemble()).tools.some(t => t.name === 'send_message'),
    'A child with no children of its own keeps its explicitly selected parent-message tool');
});

test('compact delegation entries survive cache eviction and recovery without reviving unavailable tools', async () => {
  const selectedNames = Array.from({ length: 16 }, (_, i) => `mcp__direct_fixture__${i}`);
  let admissible = true, registered = true;
  const catalog = [...selectedNames, 'subagent', 'list_agent_library', 'subagent_browser'].map(name => ({ name }));
  function install(previous) {
    const hooks = new Map(); let search;
    const scoped = () => registered ? catalog : catalog.filter(tool => tool.name !== 'subagent');
    const agent = { id: 'root', session: { log: [{ type: 'turn/start' }], requestHeader: () => previous } };
    installToolDiscovery({ tools: { ...registry(scoped), get: () => search, register(tool) { search = tool; } },
      systemPrompt: { section() {} }, on(name, hook) { hooks.set(name, hook); } },
    agent, undefined, name => admissible || name !== 'subagent', true);
    return { search: () => search, reset: () => hooks.get('session/event')(agent.session, { type: 'turn/end' }),
      assemble: () => hooks.get('system-prompt/assemble')({}, {}, async () => ({ tools: [...scoped(), search],
        sections: [{ name: 'tool:subagent', text: 'Upstream purpose supplied by the assembly.' }] })) };
  }
  const initial = install();
  assert.deepEqual((await initial.assemble()).tools.map(tool => tool.name), ['subagent', 'list_agent_library', 'search_mcp_tools']);
  for (const name of selectedNames) await initial.search().execute({ names: [name] });
  await initial.search().execute({ names: ['subagent', 'list_agent_library'] });
  const header = await initial.assemble();
  assert.deepEqual(header.tools.filter(tool => selectedNames.includes(tool.name)).map(tool => tool.name), selectedNames);
  assert.equal(header.sections.length, 1, 'retain a purpose section only when the assembly actually supplies it');
  const restored = install({ tools: header.tools });
  assert.deepEqual((await restored.assemble()).tools.filter(tool => selectedNames.includes(tool.name)).map(tool => tool.name), selectedNames);
  admissible = false;
  const narrowed = install({ tools: header.tools });
  assert.deepEqual((await narrowed.assemble()).tools.map(tool => tool.name), [...selectedNames, 'search_mcp_tools']);
  assert.deepEqual((await narrowed.assemble()).sections, []);
  admissible = true; registered = false;
  assert.ok(!(await initial.assemble()).tools.some(tool => tool.name === 'subagent'));
  assert.ok(!(await initial.assemble()).tools.some(tool => tool.name === 'list_agent_library'));
  registered = true;
  restored.reset();
  assert.deepEqual((await restored.assemble()).tools.map(tool => tool.name), ['subagent', 'list_agent_library', 'search_mcp_tools']);
});

test('legacy full-catalog headers are not restored as selected tools', async () => {
 const catalog=Array.from({length:200},(_,i)=>({name:'mcp__old__tool_'+i}));
 let assemble;
 installToolDiscovery({tools:{...registry(()=>catalog),get(){},register(){}},systemPrompt:{section(){}},on(_name,hook){assemble=hook;}},
  {session:{requestHeader:()=>({tools:catalog})}});
 assert.deepEqual((await assemble({}, {}, async()=>({tools:catalog}))).tools,[]);
});

test('optional Git and role tools load through the same registry and restore only selected declarations', async()=>{
 const catalog=['read','git_status','subagent_coder'].map(name=>({name,description:name,parameters:{type:'object',properties:{}}}));
 let hook,search;
 const ctx={tools:{...registry(()=>catalog),get:()=>search,register(t){search=t;}},systemPrompt:{section(){}},on(_n,h){hook=h;}};
 installToolDiscovery(ctx,{session:{requestHeader:()=>undefined}});
 const assembly=()=>({tools:catalog,sections:[{name:'mcp:unused',text:'UNNEEDED_SERVER_GUIDANCE'},{name:'sandbox',text:'PRESERVE_POLICY'}]});
 assert.deepEqual((await hook({}, {}, async()=>assembly())).tools.map(t=>t.name),['read']);
 await search.execute({names:['git_status','subagent_coder']});
 const loaded=await hook({}, {}, async()=>assembly());
 assert.equal(loaded.tools.length,3);assert.deepEqual(loaded.sections.map(s=>s.name),['sandbox']);
 installToolDiscovery(ctx,{session:{requestHeader:()=>({tools:[{name:'search_mcp_tools'},catalog[1]]})}});
 assert.deepEqual((await hook({}, {}, async()=>assembly())).tools.map(t=>t.name),['read','git_status']);
});

for (const toolCount of [10, 100, 1000]) test(`MCP discovery stays bounded with ${toolCount} tools and preserves permissions and restart`, {timeout:60000}, async t=>{
 const requests=[],calls=[];let initializations=0;
 const server=http.createServer(async(req,res)=>{
  if(req.method!=='POST'){res.writeHead(405).end();return;}
  let raw='';for await(const b of req)raw+=b;const m=JSON.parse(raw);
  if(replyToNoActionReview(m,res))return;
  if(req.url==='/mcp'){
   if(!('id' in m)){res.writeHead(202).end();return;}
   let result;
   if(m.method==='initialize'){initializations++;result={protocolVersion:'2025-03-26',capabilities:{tools:{}},serverInfo:{name:'catalog',version:'1'},instructions:'SERVER_GUIDANCE_ONLY_WHEN_LOADED'};}
   else if(m.method==='tools/list')result={tools:Array.from({length:toolCount},(_,i)=>({name:'tool_'+i,description:(i===7?'Read verification marker. ':'Catalog documentation. ')+ 'schema notes '.repeat(120),inputSchema:{type:'object',properties:{}}}))};
   else if(m.method==='tools/call'){calls.push(m.params.name);result={content:[{type:'text',text:'VERIFIED_MARKER'}]};}
   else {res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{}}));return;}
   res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({jsonrpc:'2.0',id:m.id,result}));return;
  }
  requests.push(m);res.writeHead(200,{'content-type':'text/event-stream'});
  const emit=(delta,finish_reason=null)=>res.write(`data: ${JSON.stringify({id:'test',object:'chat.completion.chunk',created:1,model:m.model,choices:[{index:0,delta,finish_reason}]})}\n\n`);
  const last=m.messages.findLast(x=>x.role==='user' && ['hello','hello again','discover verification marker'].includes(typeof x.content === 'string' ? x.content : x.content?.map(b=>b.text??'').join('')));const prompt=JSON.stringify(last?.content);
  const toolResults=m.messages.slice(m.messages.indexOf(last)+1).filter(x=>x.role==='tool');
  if(prompt.includes('discover')&&!toolResults.length){emit({tool_calls:[{index:0,id:'search',type:'function',function:{name:'search_mcp_tools',arguments:JSON.stringify({names:['mcp__catalog__tool_7']})}}]});emit({},'tool_calls');}
  else if(prompt.includes('discover')&&toolResults.length===1){emit({tool_calls:[{index:0,id:'call',type:'function',function:{name:'mcp__catalog__tool_7',arguments:'{}'}}]});emit({},'tool_calls');}
  else {emit({content:'done'});emit({},'stop');}res.end('data: [DONE]\n\n');
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const root=await mkdtemp(path.join(tmpdir(),'harness-discovery-'));let driver=await createHarnessDriver({dataDir:path.join(root,'state'),cwd:root});
 t.after(async()=>{await driver.close();server.closeAllConnections();await new Promise(r=>server.close(r));});
 const provider={id:'fixture',baseUrl:`http://127.0.0.1:${server.address().port}/v1`,contextWindow:65536};
 const options={mainAgentRole:{baseline:()=>null,input:()=>null},mcpServers:[{serverName:'catalog',transport:'streamable-http',url:`http://127.0.0.1:${server.address().port}/mcp`}]};
 const create=()=>driver.createSession({cwd:root,provider,model:'fixture',options});
 const a=await create();await driver.prompt(a.sessionId,'hello');
 assert.equal(requests.at(-1).tools.filter(x=>x.function.name.startsWith('mcp__')).length,0);
 assert.doesNotMatch(JSON.stringify(requests.at(-1).messages),/SERVER_GUIDANCE_ONLY_WHEN_LOADED/);
 assert.ok(JSON.stringify(requests.at(-1)).length < 14000, 'assembled first request must stay bounded');
 assert.doesNotMatch(JSON.stringify(requests.at(-1).messages), /schema notes/);
 assert.equal((await driver.listTools(a.sessionId)).filter(x=>x.name.startsWith('mcp__')).length,toolCount);
 const browse = await driver.callTool(a.sessionId, 'search_mcp_tools', { servers: ['catalog'], query: '当前时间' });
 assert.equal(browse.value.stage, 'candidates');
 assert.equal(browse.value.candidates.length, 5);
 assert.ok(browse.value.candidates.every(item => item.name.startsWith('mcp__catalog__')));
 assert.deepEqual(browse.value.tools, []);
 const named = await driver.callTool(a.sessionId, 'search_mcp_tools', { names: ['catalog'] });
 assert.equal(named.value.stage, 'candidates');
 const byServer = await driver.callTool(a.sessionId, 'search_mcp_tools', { servers: ['catalog'] });
 assert.deepEqual(named.value.candidates, byServer.value.candidates);
 assert.equal(named.value.candidates.length, 5);
 assert.deepEqual(named.value.tools, []);
 const events=[];
 await driver.prompt(a.sessionId,'discover verification marker',{onPermission:async()=>true,onEvent:event=>events.push(event)});
 assert.ok(events.some(event=>event.type==='tool_call'&&event.name==='search_mcp_tools'&&event.internalControl), 'Schema discovery remains an internal receipt, not a project operation');
 assert.ok(events.some(event=>event.type==='tool_call'&&event.name==='mcp__catalog__tool_7'&&!event.internalControl), 'The discovered tool execution remains visible');
 assert.ok(calls.includes('tool_7'));
 assert.match(JSON.stringify(requests.at(-1).messages),/SERVER_GUIDANCE_ONLY_WHEN_LOADED/);
 assert.equal(requests.at(-1).tools.filter(x=>x.function.name.startsWith('mcp__')).length,1);
 const afterDiscovery=requests.at(-1);
 const definition=afterDiscovery.tools.find(tool=>tool.function.name==='mcp__catalog__tool_7').function;
 assert.match(definition.description,/schema notes/);
 assert.deepEqual(definition.parameters,{type:'object',properties:{}});
 const receipts=afterDiscovery.messages.filter(message=>message.role==='tool');
 assert.match(JSON.stringify(receipts),/mcp__catalog__tool_7/);
 assert.doesNotMatch(JSON.stringify(receipts),/schema notes/);
 const b=await create();await driver.prompt(b.sessionId,'hello');
 assert.equal(requests.at(-1).tools.filter(x=>x.function.name.startsWith('mcp__')).length,0);assert.equal(initializations,1);
 const count=calls.length;
 const approvals=[];
 await driver.prompt(b.sessionId,'discover verification marker',{onPermission:async ({name})=>{approvals.push(name);return name==='search_mcp_tools';}});
 assert.ok(!approvals.includes('search_mcp_tools'),'loading tool schemas is read-only discovery, not an execution approval');
 assert.ok(approvals.includes('mcp__catalog__tool_7'));
 assert.equal(calls.length,count,'loading a tool must not bypass its execution permission');
 if (toolCount === 10) {
  const limited = await driver.createSession({cwd:root,provider,model:'fixture',options:{
   ...options,mcpServers:[{...options.mcpServers[0],selectedTools:['tool_1','tool_2']}]
  }});
  await driver.prompt(limited.sessionId,'hello');
  const small = await driver.callTool(limited.sessionId,'search_mcp_tools',{servers:['catalog']});
  assert.equal(small.value.stage,'schemas_loaded');
  assert.deepEqual(small.value.tools.map(t=>t.name).sort(),['mcp__catalog__tool_1','mcp__catalog__tool_2']);
  assert.equal(calls.length,count);
 }
 const explicit=await create(),explicitApprovals=[];
 await driver.prompt(explicit.sessionId,'hello');
 await driver.prompt(explicit.sessionId,'discover verification marker',{onToolPolicy:()=>({kind:'ask'}),onPermission:async ({name})=>{explicitApprovals.push(name);return name==='search_mcp_tools';}});
 assert.ok(explicitApprovals.includes('search_mcp_tools'),'an explicit ask policy still applies to discovery');
 assert.ok(explicitApprovals.includes('mcp__catalog__tool_7'));
 assert.equal(calls.length,count,'an explicit discovery grant does not approve the loaded tool');
 await driver.close();driver=await createHarnessDriver({dataDir:path.join(root,'state'),cwd:root});
 await driver.createSession({sessionId:a.sessionId,cwd:root,provider,model:'fixture',options});await driver.prompt(a.sessionId,'hello again');
 assert.ok(!requests.at(-1).tools.some(x=>x.function.name==='mcp__catalog__tool_7'), 'completed-turn schemas remain deferred after cold restore');
 const beforeRestoreCall=calls.length;
 await driver.prompt(a.sessionId,'discover verification marker',{onPermission:async()=>true});
 assert.ok(calls.length > beforeRestoreCall, 'restored sessions can rediscover and call tools');
});

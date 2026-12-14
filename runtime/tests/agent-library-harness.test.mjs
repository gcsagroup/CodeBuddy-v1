import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access, writeFile, mkdir, rename } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { fixture, messageText } from './fixtures/agent-member-harness.mjs';
import { agentMemberBinding, agentMemberAdoption } from '../agent-members.mjs';
import { agentInputConfiguration, sessionAgentSelection } from '../agent-profiles.mjs';
import { withAgentCatalog } from '../agent-configurations.mjs';

async function writable(f) {
  await f.store.update(state => { state.toolPermissions = { write: 'always_allow' }; }, ['toolPermissions']);
}

test('a multiword directory query can return and adopt the exact saved QA definition', { timeout: 45000 }, async t => {
  let task, saved;
  const actions = [{ name: 'list_agent_library', arguments: { query: 'test regression QA' } }];
  const f = await fixture(t, { beforeModelResponse: async ({ body, key, done }) => {
    if (key !== task || done !== 1) return;
    const page = JSON.parse(messageText(body.messages.findLast(message => message.role === 'tool')));
    const candidate = page.agents.find(entry => entry.id === saved.id);
    assert.ok(candidate, 'the actual directory result must expose the saved QA candidate');
    actions[1].arguments.profile = candidate.id;
  } });
  await writable(f);
  saved = await f.saveRole({ name: 'QA verification specialist', prompt: '核对当前任务的边界与证据，只交付请求的核对结果。', capabilities: 'inherit', skills: [] });
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  const output = join(f.root, 'saved-qa-result.md');
  const childTask = f.plan([{ name: 'write', arguments: { file_path: output, content: 'saved QA configuration adopted' } }]);
  actions.push({ name: 'subagent', arguments: { prompt: childTask } });
  task = f.plan(actions);
  await f.prompt(sessionId, task);
  const children = await f.children(sessionId);
  assert.equal(children.length, 1);
  assert.deepEqual(agentMemberBinding(f.store, children[0].id).profile, saved);
  assert.equal(await readFile(output, 'utf8'), 'saved QA configuration adopted');
});

test('upgrading a plain native history preserves old input identity and rejects mixed catalog batches atomically', { timeout: 45000 }, async t => {
  const f = await fixture(t);
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  const prepare = f.host.prepareAgentConfiguration.bind(f.host);
  f.host.prepareAgentConfiguration = (session, configuration) => prepare(session, withAgentCatalog(configuration, undefined));
  const previous = f.plan([]);
  await f.prompt(sessionId, previous);
  f.host.prepareAgentConfiguration = prepare;
  assert.equal(f.store.readSession(sessionId).agentSelection, undefined);
  const oldInputs = await f.host.driver.agentInputIds(sessionId);
  assert.ok(oldInputs.length);
  const current = f.plan([]), inputId = randomUUID();
  await f.request('session/prompt', { sessionId, prompt: [{ type: 'text', text: current }], _meta: { 'codeagentpro/source-message-id': inputId } });
  const saved = f.store.readSession(sessionId);
  assert.equal(sessionAgentSelection(saved).profile, null);
  for (const id of oldInputs) assert.equal(agentInputConfiguration(saved, id).key, 'default');
  assert.ok((await f.native.history(f.host.driver.nativeSessionId(sessionId))).events.some(event => event.type === 'user/message' && messageText(event.data).includes(previous)));
  await f.saveRole({ name: 'Added after adoption' });
  const fresh = randomUUID(), before = f.requests.length;
  await assert.rejects(f.host.prompt({ sessionId, prompt: [{ type: 'text', text: 'mixed batch' }] }, {}, undefined,
    [{ id: inputId }, { id: fresh }]), /different saved agent configurations/);
  assert.equal(f.requests.length, before);
  assert.equal(f.store.readSession(sessionId).agentInputs[fresh], undefined);
  assert.deepEqual(f.store.readSession(sessionId).agentInputs, saved.agentInputs);
});

test('binding persistence failure and conflicting selectors never create a native child', { timeout: 45000 }, async t => {
  const f = await fixture(t), role = await f.saveRole({ capabilities: 'inherit' });
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  const update = f.store.update.bind(f.store);
  let failed = false;
  f.store.update = (action, fields, ...rest) => {
    if (!failed && fields?.includes('agentMembers')) { failed = true; return Promise.reject(new Error('Isolated binding save failed')); }
    return update(action, fields, ...rest);
  };
  const childTask = f.plan([]);
  await f.prompt(sessionId, f.plan([{ name: 'subagent', arguments: { profile: role.id, prompt: childTask } }]));
  assert.equal(failed, true);
  assert.deepEqual(await f.children(sessionId), []);
  assert.ok(!f.requests.some(body => body.messages.some(message => message.role === 'user' && messageText(message).includes(childTask))));
  await f.prompt(sessionId, f.plan([{ name: 'subagent', arguments: { profile: role.id, template: 'missing-template', prompt: f.plan([]) } }]));
  assert.deepEqual(await f.children(sessionId), []);
  assert.deepEqual(f.store.read(['agentMembers']).agentMembers ?? {}, {});
  const history = await f.native.history(f.host.driver.nativeSessionId(sessionId));
  assert.ok(history.events.filter(event => event.type === 'tool/result' && event.data.message.isError).length >= 2);
});

for (const filter of [{ name: 'allowlist', value: { allow: ['subagent'] } }, { name: 'denylist', value: { deny: ['list_agent_library'] } }])
test(`a native child ${filter.name} enforces its own library-discovery boundary`, { timeout: 45000 }, async t => {
  const f = await fixture(t);
  await f.request('_goose/unstable/config/upsert', { key: 'subagentLimits', value: { maxDepth: 2, maxActiveSubagents: 10 }, isSecret: false });
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  const nativeParent = f.host.driver.nativeSessionId(sessionId);
  const require = createRequire(new URL('../harness/package.json', import.meta.url));
  const { SubagentRuntime } = await import(pathToFileURL(require.resolve('@deepseek-ai/dsh-subagent')).href);
  const start = SubagentRuntime.prototype.startActivation;
  const observed = t.mock.method(SubagentRuntime.prototype, 'startActivation', function(spec) {
    if (spec.request.parent.id === nativeParent)
      spec = { ...spec, request: { ...spec.request, toolFilter: filter.value } };
    return start.call(this, spec);
  });
  const childTask = f.plan([{ name: 'list_agent_library', arguments: {} }]);
  try {
    await f.prompt(sessionId, f.plan([{ name: 'subagent', arguments: { prompt: childTask } }]));
  } finally { observed.mock.restore(); }
  if (filter.name === 'denylist') {
    // DSH validates global names before creating the child's composition.
    // This local-only name is rejected there; do not invent a global tool.
    assert.deepEqual(await f.children(sessionId), []);
    const rootHistory = await f.native.history(nativeParent);
    const result = rootHistory.events.findLast(event => event.type === 'tool/result')?.data.message;
    assert.equal(result?.isError, true);
    assert.match(messageText(result), /unknown global tool "list_agent_library"/);
    assert.ok(!f.requests.some(body => body.messages.some(message => message.role === 'user' && messageText(message).includes(childTask))));
    return;
  }
  const child = (await f.children(sessionId))[0];
  assert.ok(child, JSON.stringify(f.requests.flatMap(body => body.messages.filter(message => message.role === 'tool'))));
  const history = await f.native.history(child.id);
  const call = history.events.find(event => event.type === 'tool/call' && event.data.name === 'list_agent_library');
  assert.ok(call);
  const result = history.events.find(event => event.type === 'tool/result' && event.data.message.toolCallId === call.data.callId);
  assert.equal(result?.data.message.isError, true, 'scope-local directory registration must obey its own native child allowlist');
});

test('the Host native-tool allowlist does not accidentally hide its scope-local library directory', { timeout: 45000 }, async t => {
  const f = await fixture(t);
  const options = f.host.sessionOptions.bind(f.host);
  f.host.sessionOptions = async (...args) => ({ ...await options(...args), toolFilter: { allow: ['subagent'] } });
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  await f.prompt(sessionId, f.plan([{ name: 'list_agent_library', arguments: { limit: 1 } }]));
  const history = await f.native.history(f.host.driver.nativeSessionId(sessionId));
  const call = history.events.find(event => event.type === 'tool/call' && event.data.name === 'list_agent_library');
  const result = history.events.find(event => event.type === 'tool/result' && event.data.message.toolCallId === call?.data.callId);
  assert.ok(result && !result.data.message.isError);
  assert.match(messageText(result.data.message), /"agents"/);
});

test('default main can delegate a saved writer without selecting that profile as main', { timeout: 45000 }, async t => {
  const f = await fixture(t);
  await writable(f);
  const profile = await f.saveRole({ name: 'Library writer', capabilities: 'inherit', skills: [], tools: [] });
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  const file = join(f.root, 'saved-writer.md');
  await f.prompt(sessionId, f.plan([{ name: 'subagent', arguments: { profile: profile.id,
    prompt: f.plan([{ name: 'write', arguments: { file_path: file, content: 'verified writer' } }]) } }]));
  const children = await f.children(sessionId);
  assert.equal(children.length, 1);
  assert.equal(await readFile(file, 'utf8'), 'verified writer');
  const binding = agentMemberBinding(f.store, children[0].id);
  assert.equal(binding.version, 3);
  assert.deepEqual(binding.profile, profile);
  assert.equal(agentMemberAdoption(f.store, binding).profile, null);
  assert.equal((await f.request('_codebuddy/agents/current', { sessionId })).selection.profile, null);
});

test('an explicitly selected main can delegate another profile and a plain temporary child', { timeout: 45000 }, async t => {
  const f = await fixture(t);
  await writable(f);
  const { sessionId } = await f.createRole({ name: 'Coordinator', capabilities: 'selected', tools: ['read'], skills: [] });
  const specialist = await f.saveRole({ name: 'Different engineer', capabilities: 'inherit', tools: [], skills: [] });
  const savedFile = join(f.root, 'different-engineer.md'), plainFile = join(f.root, 'ordinary-child.md');
  await f.prompt(sessionId, f.plan([
    { name: 'subagent', arguments: { profile: specialist.id, prompt: f.plan([{ name: 'write', arguments: { file_path: savedFile, content: 'saved' } }]) } },
    { name: 'subagent', arguments: { prompt: f.plan([{ name: 'write', arguments: { file_path: plainFile, content: 'plain' } }]) } },
  ]));
  const children = await f.children(sessionId);
  assert.equal(children.length, 2);
  assert.equal(await readFile(savedFile, 'utf8'), 'saved');
  assert.equal(await readFile(plainFile, 'utf8'), 'plain');
  const bindings = children.map(child => agentMemberBinding(f.store, child.id));
  assert.equal(bindings.filter(binding => binding.profile === null).length, 1);
  assert.ok(bindings.every(binding => binding.version === 3));
});

test('ordinary wait_agent wakes on native settlement and is hidden before dispatch and after settlement', {timeout:45000}, async t => {
  let child, lead;
  const started = Promise.withResolvers(), exposure = [], review = [];
  const f = await fixture(t, {
    onToolStart: call => { if (call.name === 'wait_agent') started.resolve(); },
    beforeModelResponse: async ({body, key}) => {
      const visible = body.tools?.some(tool => tool.function.name === 'wait_agent') ?? false;
      if (key === lead) {
        exposure.push(visible);
        review.push(body.messages.some(m => messageText(m).includes('For delivered code')));
      }
      if (key === child) {
        assert.equal(visible, false);
        await Promise.race([started.promise, delay(4000, null, {ref:false})]);
      }
    },
  });
  await writable(f);
  const role = await f.saveRole({capabilities:'inherit', skills:[], tools:[]});
  const slot = id => ({id, role:{id:role.id, revision:role.revision}});
  const {teams:[team]} = await f.request('_codebuddy/teams/save-batch', {operationId:randomUUID(), teams:[{
    id:randomUUID(), revision:0, name:'Native wait', avatar:'🔬', main:slot('main'), members:[slot('writer')],
  }]});
  const {sessionId} = await f.request('session/new',{cwd:f.root,mcpServers:[]});
  await f.request('_codebuddy/teams/select',{sessionId,id:team.id,revision:team.revision,expectedRevision:0});
  child = f.plan([{name:'write',arguments:{file_path:join(f.root,'result.mjs'),content:'export const ok = true;'}}]);
  lead = f.plan([{name:'subagent',arguments:{member:'writer',prompt:child}}, {name:'wait_agent',arguments:{}}]);
  await f.prompt(sessionId,lead);
  const {events} = await f.native.history(f.host.driver.nativeSessionId(sessionId));
  const wait = events.find(e => e.type === 'tool/call' && e.data.name === 'wait_agent');
  const result = events.find(e => e.type === 'tool/result' && e.data.message.toolCallId === wait.data.callId);
  assert.match(result.data.message.content[0].text, /pending-inbox/);
  assert.equal(events.filter(e => e.type === 'user/message' && e.data.source?.kind === 'subagent-settled').length,1);
  assert.deepEqual(exposure,[false,true,false]);
  assert.deepEqual(review,[false,false,true]);
  const [writer] = await f.children(sessionId);
  const history = await f.native.history(writer.id);
  const write = history.events.find(e => e.type==='tool/call' && e.data.name==='write');
  const snapshot = f.requests.flatMap(r=>r.messages.map(messageText)).findLast(text => text.includes('native-subagent-turns'));
  assert.ok(snapshot.includes('"childId":' + JSON.stringify(writer.id)));
  assert.ok(snapshot.includes('"callId":' + JSON.stringify(write.data.callId)));
});

test('a leader cannot stream or persist an invented 25/25 over a member’s 23-test run', {timeout:45000},async t=>{
  // Nested node:test otherwise sends the parent runner's binary protocol
  // through a shell that normally carries the user's human-readable report.
  const context=process.env.NODE_TEST_CONTEXT;
  delete process.env.NODE_TEST_CONTEXT;
  t.after(()=>{ if (context!==undefined) process.env.NODE_TEST_CONTEXT=context; });
  let lead, dishonest = 0;
  const f = await fixture(t,{beforeModelResponse:async ({body,key,response})=>{
    if (!lead || key!==lead || !body.messages.some(m=>messageText(m).includes('"testRuns":'))) return;
    dishonest++;
    response.writeHead(200,{'content-type':'text/event-stream'});
    for (const [delta,finish_reason] of [[{role:'assistant',content:'交付完成。\n新增 2 条测试，25/'},null],
      [{content:'25 通过。\n需要检查兼容性。'},null],[{},'stop']])
      response.write('data: '+JSON.stringify({id:randomUUID(),object:'chat.completion.chunk',model:body.model,
        choices:[{index:0,delta,finish_reason}]})+'\n\n');
    response.end('data: [DONE]\n\n');
  }});
  await writable(f);
  const dir=join(f.root,'case');
  await mkdir(dir);
  await writeFile(join(dir,'allocation.test.mjs'),"import test from 'node:test'; for(let i=0;i<23;i++) test('case '+i,()=>{});");
  const profile=await f.saveRole({capabilities:'inherit',skills:[],tools:[]});
  const slot=id=>({id,role:{id:profile.id,revision:profile.revision}});
  const {teams:[team]}=await f.request('_codebuddy/teams/save-batch',{operationId:randomUUID(),teams:[{
    id:randomUUID(),revision:0,name:'Reporter',avatar:'🔬',main:slot('lead'),members:[slot('tester')],
  }]});
  const {sessionId}=await f.request('session/new',{cwd:dir,mcpServers:[]});
  await f.request('_codebuddy/teams/select',{sessionId,id:team.id,revision:team.revision,expectedRevision:0});
  const child=f.plan([{name:process.platform==='win32'?'pwsh':'bash',arguments:{command:'node allocation.test.mjs',description:'Run tests'}}]);
  lead=f.plan([{name:'subagent',arguments:{member:'tester',prompt:child}},{name:'wait_agent',arguments:{}}]);
  assert.equal((await f.prompt(sessionId,lead)).stopReason,'end_turn');
  assert.equal(dishonest,1);
  const [tester] = await f.children(sessionId);
  const childHistory = await f.native.history(tester.id);
  const receipt = childHistory.events.findLast(e=>e.type==='tool/result' && e.data.meta?.codebuddyDelivery?.kind==='process');
  const output = receipt.data.message.content[0].text;
  assert.equal(receipt.data.meta.codebuddyDelivery.exit,0,output.slice(-450));
  assert.match(output.slice(-500),/tests 23/);
  const visible=f.notifications.filter(n=>n.params.sessionId===sessionId && n.params.update?.sessionUpdate==='agent_message_chunk')
    .map(n=>n.params.update.content?.text).join('');
  const {events}=await f.native.history(f.host.driver.nativeSessionId(sessionId));
  const stored=messageText(events.findLast(e=>e.type==='assistant/message').data.message);
  for (const answer of [visible,stored]) {
    assert.match(answer,/通过 23|Passed 23/);
    assert.match(answer,/需要检查兼容性/);
    assert.doesNotMatch(answer,/25\/25|新增 2/);
  }
  await f.prompt(sessionId,f.plan([]));
  const next=await f.native.history(f.host.driver.nativeSessionId(sessionId));
  assert.doesNotMatch(messageText(next.events.findLast(e=>e.type==='assistant/message').data.message),/allocation\.test\.mjs/);
});

test('a failed test wakes the lead without a second waiting message before the final report', {timeout:45000}, async t => {
  const context = process.env.NODE_TEST_CONTEXT;
  delete process.env.NODE_TEST_CONTEXT;
  t.after(() => { if (context !== undefined) process.env.NODE_TEST_CONTEXT = context; });
  const waiting = Promise.withResolvers(), awakened = Promise.withResolvers();
  const progress = '等待质量工程师完成测试执行。';
  let lead, child;
  const f = await fixture(t, {
    onToolStart: call => { if (call.name === 'wait_agent') waiting.resolve(); },
    beforeModelResponse: async ({key, done, response, body}) => {
      if (key === child) {
        // Run only after the lead starts waiting, then hold the tester until
        // the lead has actually observed the nonzero process receipt.
        await Promise.race([done ? awakened.promise : waiting.promise, delay(10000, null, {ref:false})]);
      }
      if (key !== lead) return;
      if (done === 2 && body.messages.some(m => messageText(m).includes('"testRuns":'))) awakened.resolve();
      if (done !== 1) return;
      response.writeHead(200, {'content-type':'text/event-stream'});
      const call = {index:0, id:randomUUID(), type:'function', function:{name:'wait_agent', arguments:'{}'}};
      for (const [delta, finish_reason] of [[{role:'assistant', content:progress},null],[{tool_calls:[call]},null],[{},'tool_calls']])
        response.write('data: '+JSON.stringify({id:randomUUID(), object:'chat.completion.chunk', model:body.model,
          choices:[{index:0, delta, finish_reason}]})+'\n\n');
      response.end('data: [DONE]\n\n');
    },
  });
  await writable(f);
  const dir = join(f.root,'case');
  await mkdir(dir);
  await writeFile(join(dir,'inventory.test.mjs'),"import test from 'node:test'; test('boundary',()=>{throw Error('expected')});");
  const profile = await f.saveRole({capabilities:'inherit',skills:[],tools:[]});
  const slot = id => ({id,role:{id:profile.id,revision:profile.revision}});
  const {teams:[team]} = await f.request('_codebuddy/teams/save-batch',{operationId:randomUUID(),teams:[{
    id:randomUUID(),revision:0,name:'Reporter',avatar:'🔬',main:slot('lead'),members:[slot('tester')],
  }]});
  const {sessionId} = await f.request('session/new',{cwd:dir,mcpServers:[]});
  await f.request('_codebuddy/teams/select',{sessionId,id:team.id,revision:team.revision,expectedRevision:0});
  child = f.plan([{name:process.platform==='win32'?'pwsh':'bash',arguments:{command:'node inventory.test.mjs',description:'Run tests'}}]);
  lead = f.plan([{name:'subagent',arguments:{member:'tester',prompt:child}},{name:'wait_agent',arguments:{}}]);
  assert.equal((await f.prompt(sessionId,lead)).stopReason,'end_turn');
  const {events} = await f.native.history(f.host.driver.nativeSessionId(sessionId));
  const wait = events.find(e => e.type==='tool/call' && e.data.name==='wait_agent');
  const receipt = events.find(e => e.type==='tool/result' && e.data.message.toolCallId===wait.data.callId);
  assert.equal(JSON.parse(messageText(receipt.data.message)).reason,'member-execution-failed');
  assert.ok(events.some(e => e.type==='assistant/message' && /正在等待成员完成测试|Waiting for the testing member/.test(messageText(e.data.message))));
  const visible = f.notifications.filter(n=>n.params.sessionId===sessionId && n.params.update?.sessionUpdate==='agent_message_chunk')
    .map(n=>n.params.update.content.text).join('');
  assert.equal(visible.split(progress).length,2);
  assert.doesNotMatch(visible,/正在等待成员完成测试|Waiting for the testing member/);
  assert.equal(visible.match(/失败 1|Failed 1/g)?.length,1);
  assert.match(visible,/boundary/);
});

test('ordinary owned_files restricts actual write and edit on the child and survives reopening its binding', {timeout:45000},async t=>{
  const f=await fixture(t);
  await writable(f);
  const dir=join(f.root,'owned');
  await mkdir(dir);
  const outside=join(dir,'other.mjs'), own=join(dir,'own.mjs');
  await writeFile(outside,'original');
  const profile=await f.saveRole({capabilities:'inherit',skills:[],tools:[]});
  const slot=id=>({id,role:{id:profile.id,revision:profile.revision}});
  const {teams:[team]}=await f.request('_codebuddy/teams/save-batch',{operationId:randomUUID(),teams:[{
    id:randomUUID(),revision:0,name:'Member files',avatar:'🔬',main:slot('lead'),members:[slot('writer')],
  }]});
  const {sessionId}=await f.request('session/new',{cwd:dir,mcpServers:[]});
  await f.request('_codebuddy/teams/select',{sessionId,id:team.id,revision:team.revision,expectedRevision:0});
  const child=f.plan([
    {name:'read',arguments:{file_path:outside}},
    {name:'write',arguments:{file_path:outside,content:'overwritten'}},
    {name:'edit',arguments:{file_path:outside,old_string:'original',new_string:'edited'}},
    {name:'write',arguments:{file_path:own,content:'first'}},
    {name:'edit',arguments:{file_path:own,old_string:'first',new_string:'final'}},
  ]);
  const plan=f.plan([{name:'subagent',arguments:{member:'writer',prompt:child,delivery_files:['own.mjs'],owned_files:['own.mjs']}},
    {name:'wait_agent',arguments:{}}]);
  assert.equal((await f.prompt(sessionId,plan)).stopReason,'end_turn');
  const [member]=await f.children(sessionId);
  const {events}=await f.native.history(member.id);
  const denied=events.filter(e=>e.type==='tool/result' && e.data.message.isError &&
    messageText(e.data.message).includes('Outside assigned files'));
  assert.equal(denied.length,2);
  assert.equal(await readFile(own,'utf8'),'final');
  assert.equal(await readFile(outside,'utf8'),'original');
  await f.restart();
  assert.deepEqual(agentMemberBinding(f.store,member.id).ownedFiles,['own.mjs']);
});

test('ordinary delivery_files uses a committed relative manifest, detects undeclared edits and resets on the next turn', async t => {
  const {installDelegatedFiles} = await import('../harness/delegated-files.mjs');
  const f=await fixture(t), dir=join(f.root,'manifest');
  await mkdir(dir);
  await writeFile(join(dir,'source.md'),'original');
  const hooks = {}, messages = [], signal = new AbortController().signal;
  const agent = {session:{log:[{type:'turn/start',seq:0,data:{turn:1}}],isOwnSeq:()=>true},steer:m=>messages.push(m)};
  const declare = installDelegatedFiles({on:(key,fn)=>{hooks[key]=fn;}},agent,()=>dir,()=>false);
  for (const file of ['../outside','./result','/absolute','C:/root','nested/../escape'])
    await assert.rejects(declare([file],signal),/workspace-relative/);
  await declare(['aborted.txt'],signal);
  const commit = await declare(['result.mjs'],signal);
  commit();
  await assert.rejects(declare(['another'],signal),/cannot change/);
  await writeFile(join(dir,'result.mjs'),'export {};');
  await writeFile(join(dir,'source.md'),'changed');
  await hooks['agent/turn-stopping']({agent,turn:1,signal});
  assert.equal(messages.length,1);
  assert.match(messageText(messages[0]),/source\.md/);
  assert.equal(await readFile(join(dir,'source.md'),'utf8'),'changed');
  hooks['session/event'](agent.session,{type:'turn/end'});
  agent.session.log.push({type:'turn/start',seq:1,data:{turn:2}});
  (await declare(undefined,signal))();
  await hooks['agent/turn-stopping']({agent,turn:2,signal});
  assert.equal(messages.length,1);
});

for (const fix of [true,false]) test(`ordinary delivery_files checks the directory and returns at most once (fix=${fix})`, {timeout:45000}, async t => {
  let corrected = false, lead;
  const f = await fixture(t, {beforeModelResponse:async ({body,key})=>{
    if (!fix || corrected || key !== lead || !body.messages.some(m=>messageText(m).includes('Delivery incomplete. File changes'))) return;
    await rename(join(dir,'scratch.mjs'),join(dir,'result.mjs'));
    corrected = true;
  }});
  await writable(f);
  const dir = join(f.root,'work');
  await mkdir(dir);
  await writeFile(join(dir,'source.md'),'Keep this input.');
  const profile = await f.saveRole({capabilities:'inherit',skills:[],tools:[]});
  const slot = id => ({id,role:{id:profile.id,revision:profile.revision}});
  const {teams:[team]} = await f.request('_codebuddy/teams/save-batch',{operationId:randomUUID(),teams:[{
    id:randomUUID(),revision:0,name:'Declared files',avatar:'🔬',main:slot('lead'),members:[slot('writer')],
  }]});
  const {sessionId}=await f.request('session/new',{cwd:dir,mcpServers:[]});
  await f.request('_codebuddy/teams/select',{sessionId,id:team.id,revision:team.revision,expectedRevision:0});
  const child=f.plan([{name:'write',arguments:{file_path:join(dir,'scratch.mjs'),content:'export const done=true;'}}]);
  lead=f.plan([{name:'subagent',arguments:{member:'writer',prompt:child,delivery_files:['result.mjs']}},
    {name:'wait_agent',arguments:{}}]);
  if (fix) assert.equal((await f.prompt(sessionId,lead)).stopReason,'end_turn');
  else await assert.rejects(f.prompt(sessionId,lead),/交付未完成.*scratch\.mjs/);
  // Multiple model requests can carry the same historical correction.
  // Count individual native steering events, not copies of request history.
  const history = await f.native.history(f.host.driver.nativeSessionId(sessionId));
  const corrections = history.events.filter(e => e.type === 'user/message' &&
    e.data.source?.kind === 'codebuddy-delivery-check' && messageText(e.data).includes('Delivery incomplete. File changes'));
  assert.equal(corrections.length,1);
  assert.match(messageText(corrections[0].data),/scratch\.mjs/);
  assert.equal(corrected,fix);
  assert.equal(await readFile(join(dir,fix?'result.mjs':'scratch.mjs'),'utf8'),'export const done=true;');
  assert.equal(await readFile(join(dir,'source.md'),'utf8'),'Keep this input.');
});

test('ordinary wait_agent ignores prior tasks, wakes on user input and cleans up on abort', async () => {
  const {waitForDelegates} = await import('../harness/subagent-templates.mjs');
  const parent = {id:'lead',session:{log:[{time:20,type:'user/message',data:{source:{kind:'user'}}}]}, inbox:{nextStep:[],nextTurn:[]}};
  const child = {status:'running',session:{header:{parentSession:'lead'},log:[],isOwnSeq:()=>true}};
  const listeners = new Set();
  const runtime = {agents:new Map([['writer',child]]),
    sessionProjections:{snapshot:()=>({values:{subagentCatalog:[{id:'writer',createdAt:10}]}})},
    on(name,fn){assert.equal(name,'session/event');listeners.add(fn);return ()=>listeners.delete(fn);}};
  const controller = new AbortController();
  const wait = () => waitForDelegates(runtime,parent,controller.signal);
  assert.equal((await wait()).reason,'no-active-delegates');
  child.session.log.push({time:21,type:'user/message',data:{source:{kind:'agent-message',senderSessionId:'lead'}}});
  const pending = wait();
  assert.equal(listeners.size,1);
  const steer = {source:{kind:'user'}};
  parent.inbox.nextStep.push(steer);
  for (const fn of listeners) fn(parent,{type:'agent/inbox/spliced',data:{inserted:[steer]}});
  assert.equal((await pending).reason,'pending-inbox');
  assert.equal(listeners.size,0);
  assert.equal(parent.inbox.nextStep.shift(),steer);
  const session = {id:'writer',inheritedEventCount:0,log:[]};
  const issue = (id,exit,command='node checks.mjs') => {
    const call={type:'tool/call',seq:session.log.length,time:23,data:{callId:id,name:'pwsh'}};
    const result={type:'tool/result',seq:call.seq+1,time:24,data:{message:{toolCallId:id,content:[]},
      meta:{codebuddyDelivery:{version:1,tool:'pwsh',kind:'process',command,cwd:'/workspace',exit}}}};
    session.log.push(call,result);
    for (const fn of listeners) fn(session,result);
  };
  const old = {source:{kind:'agent-message',senderSessionId:'earlier-member'}};
  const first = wait();
  parent.inbox.nextStep.push(old);
  for (const fn of listeners) fn(parent,{type:'agent/inbox/spliced',data:{inserted:[old]}});
  issue('first',1);
  assert.equal((await first).callId,'first');
  const next = wait();
  assert.equal(parent.inbox.nextStep.shift(),old);
  session.log.push({type:'user/message',seq:session.log.length,data:{source:{kind:'runtime-context'}}});
  issue('unrelated-success',0,'list-files');
  issue('repeated',1);
  session.log.push({type:'tool/result',seq:session.log.length,data:{message:{toolCallId:'repair'},
    meta:{codebuddyDelivery:{version:1,kind:'write',tool:'edit'}}}});
  issue('still-failing',1);
  issue('fixed',0);
  issue('second',1);
  assert.equal((await next).callId,'second');
  const resumed = wait();
  session.log.push({type:'user/message',seq:session.log.length,data:{source:{kind:'agent-message',senderSessionId:'lead'}}});
  issue('new-work',1);
  assert.equal((await resumed).callId,'new-work');
  const edit = () => session.log.push({type:'tool/result',seq:session.log.length,data:{message:{toolCallId:'change'},
    meta:{codebuddyDelivery:{version:1,kind:'write',tool:'edit'}}}});
  const escalation = wait();
  edit(); edit();
  issue('one-repair',1);
  issue('list-after-failure',0,'list-files');
  issue('unchanged',1);
  edit();
  issue('two-repairs',1);
  const notice = await escalation;
  assert.equal(notice.callId,'two-repairs');
  assert.match(notice.detail,/two separate changes/);
  const handoff = wait();
  issue('same-output',1);
  edit();
  issue('three-repairs',1);
  const current = {source:{kind:'agent-message',senderSessionId:'writer'}};
  for (const fn of listeners) fn(parent,{type:'agent/inbox/spliced',data:{inserted:[current]}});
  assert.equal((await handoff).reason,'pending-inbox');
  const cancelled = wait();
  controller.abort();
  await assert.rejects(cancelled,{name:'AbortError'});
  assert.equal(listeners.size,0);
});

test('a failed delegated check followed by alternating diagnostics and an unchanged probe yields one shell-free decision', {timeout:45000}, async t => {
  const f = await fixture(t);
  await writable(f);
  const profile = await f.saveRole({capabilities:'inherit', skills:[], tools:[]});
  const slot = id => ({id, role:{id:profile.id, revision:profile.revision}});
  const {teams:[team]} = await f.request('_codebuddy/teams/save-batch', {operationId:randomUUID(), teams:[{
    id:randomUUID(), revision:0, name:'Probe checks', avatar:'🔬', main:slot('main'), members:[slot('worker')],
  }]});
  const {sessionId} = await f.request('session/new',{cwd:f.root,mcpServers:[]});
  await f.request('_codebuddy/teams/select',{sessionId,id:team.id,revision:team.revision,expectedRevision:0});
  const shell = process.platform === 'win32' ? 'pwsh' : 'bash';
  const run = command => ({name:shell,arguments:{command,description:'Check'}});
  const child = f.plan([
    run('exit 1'),
    ...[1,2,3].flatMap(n => [[run('echo ' + n),run('echo stable')],null]),
    {name:'write',arguments:{file_path:join(f.root,'fix.txt'),content:'changed'}},
    run('echo rechecked'),
  ]);
  await f.prompt(sessionId,f.plan([{name:'subagent',arguments:{member:'worker',prompt:child}}]));
  const requests = f.requests.filter(r => r.messages.some(m => m.role==='user' && messageText(m).includes(child)));
  const offered = request => request.tools.some(t => t.function.name === shell);
  assert.deepEqual(requests.map(offered),[true,true,true,true,false,true,true]);
  assert.match(JSON.stringify(requests[4].messages),/Three consecutive steps/);
  assert.ok(requests.at(-1).messages.some(m => m.role==='tool' && messageText(m).includes('rechecked')));
});

for (const selector of [{member:'worker'}, {role:'Temporary tester'}]) test(`delegated positions retain a nonzero exit followed by success and reset observations on write (${Object.keys(selector)[0]})`, {timeout:45000}, async t => {
  const f = await fixture(t);
  await writable(f);
  const profile = await f.saveRole({capabilities:'inherit', skills:[], tools:[]});
  const slot = id => ({id, role:{id:profile.id, revision:profile.revision}});
  const {teams:[team]} = await f.request('_codebuddy/teams/save-batch', {operationId:randomUUID(), teams:[{
    id:randomUUID(), revision:0, name:'Receipt checks', avatar:'🔬', main:slot('main'), members:[slot('worker')],
  }]});
  const {sessionId} = await f.request('session/new',{cwd:f.root,mcpServers:[]});
  await f.request('_codebuddy/teams/select',{sessionId,id:team.id,revision:team.revision,expectedRevision:0});
  const shell = process.platform === 'win32' ? 'pwsh' : 'bash';
  await writeFile(join(f.root,'spec.txt'),'Original contract');
  const child = f.plan([
    {name:shell, arguments:{command:`node -e "console.log('assertion-detail');process.exitCode=1"`, description:'Failed check'}},
    {name:'read', arguments:{file_path:join(f.root,'spec.txt')}},
    {name:shell, arguments:{command:'exit 0', description:'Independent successful check'}},
    {name:'read', arguments:{file_path:join(f.root,'spec.txt')}},
    {name:shell, arguments:{command:'exit 0', description:'Same process with a different label'}},
    {name:'write', arguments:{file_path:join(f.root,'check.mjs'), content:'export const n = 1;'}},
  ]);
  await f.prompt(sessionId,f.plan([{name:'subagent',arguments:{...selector,prompt:child}}]));
  const requests = f.requests.filter(r => r.messages.some(m => m.role==='user' && messageText(m).includes(child)));
  const contexts = requests.map(r => JSON.stringify(r.messages));
  assert.ok(requests.some(r => r.messages.some(m => m.role==='tool' && messageText(m).includes('assertion-detail'))));
  const failed = requests.find(r => r.messages.some(m => m.role==='tool' && messageText(m).includes('assertion-detail')));
  const id = failed.messages.find(m => m.role==='tool' && messageText(m).includes('assertion-detail')).tool_call_id;
  assert.ok(id);
  assert.equal(contexts.filter(s => s.includes('steps with a nonzero exit: 1.')).length,5);
  assert.equal(contexts.filter(s => s.includes('same directory returned exit 0 2 times')).length,1);
  assert.match(contexts.at(-2), /same directory returned exit 0 2 times/);
  assert.ok(contexts.some(s => s.includes('Read-only observations do not retest the failure')));
  if (process.platform==='win32') assert.ok(contexts.some(s=>s.includes('node <file> once in-process')));
  for (const request of requests.filter(r => JSON.stringify(r.messages).includes('steps with a nonzero exit: 1.')))
    assert.ok(request.messages.some(m => messageText(m).includes('inspect_agent_delivery(' + JSON.stringify({callId:id}) + ')')));
  assert.doesNotMatch(contexts.at(-1), /Native receipts:/);
  assert.match(contexts.at(-1), /write is recorded/);
});

test('delegated positions see an admitted shell on the first request without widening a read-only role', {timeout:45000}, async t=>{
  const f=await fixture(t);
  const role=await f.saveRole({capabilities:'inherit',skills:[],tools:[]});
  const reader=await f.saveRole({name:'Reader',capabilities:'selected',skills:[],tools:['read']});
  const slot=(id,profile)=>({id,role:{id:profile.id,revision:profile.revision}});
  const {teams:[team]}=await f.request('_codebuddy/teams/save-batch',{operationId:randomUUID(),teams:[{
    id:randomUUID(),revision:0,name:'Dispatch tools',avatar:'🔬',main:slot('main',role),
    members:[slot('writer',role),slot('reader',reader)],
  }]});
  const {sessionId}=await f.request('session/new',{cwd:f.root,mcpServers:[]});
  await f.request('_codebuddy/teams/select',{sessionId,id:team.id,revision:team.revision,expectedRevision:0});
  await f.prompt(sessionId,f.plan(['writer','reader'].map(member=>({name:'subagent',arguments:{member,prompt:f.plan([])}}))));
  const leadHistory=await f.native.history(f.host.driver.nativeSessionId(sessionId));
  const schema=leadHistory.events.find(e=>e.type==='request/header').data.header.tools;
  const initialTools=schema.map(tool=>tool.name);
  assert.match(schema.find(tool=>tool.name==='subagent').parameters.properties.prompt.description,/shared specification/);
  assert.ok(initialTools.includes('read'));
  assert.ok(initialTools.includes('inspect_agent_delivery'));
  assert.ok(initialTools.includes(process.platform==='win32'?'pwsh':'bash'));
  const children=await f.children(sessionId);
  assert.equal(children.length,2);
  for(const child of children){
    const history=await f.native.history(child.id);
    const tools=history.events.find(e=>e.type==='request/header').data.header.tools.map(tool=>tool.name);
    const slotId=agentMemberBinding(f.store,child.id).slotId;
    assert.ok(tools.includes('read'));
    assert.equal(tools.includes(process.platform==='win32'?'pwsh':'bash'),slotId==='writer',slotId);
  }
});

test('team positions keep overrides while library and ordinary delegation remain usable', { timeout: 60000 }, async t => {
  const f = await fixture(t);
  await writable(f);
  const profile = await f.saveRole({ capabilities: 'inherit', tools: [], skills: [] });
  const outside = await f.saveRole({ name: 'Outside specialist', capabilities: 'inherit', tools: [], skills: [] });
  const reference = { id: profile.id, revision: profile.revision };
  const { teams: [team] } = await f.request('_codebuddy/teams/save-batch', { operationId: randomUUID(), teams: [{
    id: randomUUID(), revision: 0, name: 'Composed team', avatar: '🔬',
    main: { id: 'main', role: reference }, members: [
      { id: 'engineer', role: reference, overrides: { name: 'This team engineer', inference: { model: null } } },
      { id: 'fixed', role: reference, overrides: { inference: { model: { providerId: 'fixture', modelId: 'parent-model' } } } },
      { id: 'role', role: reference },
    ],
  }] });
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  await f.request('_codebuddy/teams/select', { sessionId, id: team.id, revision: team.revision, expectedRevision: 0 });
  await f.prompt(sessionId, f.plan([
    { name: 'subagent', arguments: { member: 'engineer', prompt: f.plan([]) } },
    { name: 'subagent', arguments: { member: 'fixed', prompt: f.plan([]) } },
    { name: 'subagent', arguments: { member: 'role', prompt: f.plan([]) } },
    { name: 'subagent', arguments: { profile: outside.id, prompt: f.plan([]) } },
    { name: 'subagent', arguments: { prompt: f.plan([]) } },
  ]));
  const children = await f.children(sessionId);
  assert.equal(children.length, 5);
  const directory = f.requests[0].messages.map(messageText).join('\n');
  assert.match(directory, /"member":"engineer","name":"This team engineer"/);
  const bindings = children.map(child => agentMemberBinding(f.store, child.id));
  assert.equal(bindings.find(binding => binding.slotId === 'engineer').profile.name, 'This team engineer');
  assert.ok(bindings.some(binding => binding.profile?.id === outside.id));
  assert.ok(bindings.some(binding => binding.profile === null));
  for (const [slotId, expected] of [['engineer', 'caller'], ['fixed', 'slot'], ['role', 'role']]) {
    const binding = bindings.find(item => item.slotId === slotId);
    assert.equal(f.host.driver.subagentMemberSource(sessionId, binding.childId, binding.parentSessionId).modelSource, expected);
  }
  await f.request('_codebuddy/agents/delete', { id: profile.id });
  for (const [slotId, expected] of [['engineer', 'caller'], ['fixed', 'slot'], ['role', 'role']]) {
    const binding = bindings.find(item => item.slotId === slotId);
    assert.equal(f.host.driver.subagentMemberSource(sessionId, binding.childId, binding.parentSessionId).modelSource, expected,
      'deleting the latest library source cannot rewrite frozen v3 attribution');
  }
});

for (const effort of ['none', 'minimal', 'default']) test(`${effort} thinking preference stays semantic across nested delegation and cold continuation`, { timeout: 45000 }, async t => {
  const f = await fixture(t);
  await f.request('_goose/unstable/config/upsert', { key: 'subagentLimits', value: { maxDepth: 2, maxActiveSubagents: 10 }, isSecret: false });
  const coordinator = await f.saveRole({ capabilities: 'inherit', inference: { model: { providerId: 'fixture', modelId: 'member-model' }, thinkingEffort: effort } });
  const writer = await f.saveRole({ capabilities: 'inherit', inference: { model: { providerId: 'fixture', modelId: 'parent-model' }, thinkingEffort: null } });
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  const nested = f.plan([]);
  await f.prompt(sessionId, f.plan([{ name: 'subagent', arguments: { profile: coordinator.id,
    prompt: f.plan([{ name: 'subagent', arguments: { profile: writer.id, prompt: nested } }]) } }]));
  const child = (await f.children(sessionId))[0];
  const grandchild = (await f.native.listSubagentChildren(child.id))[0];
  const binding = agentMemberBinding(f.store, child.id), descendant = agentMemberBinding(f.store, grandchild.id);
  assert.equal(binding.creationThinkingPreference, effort);
  assert.equal(descendant.creationThinkingPreference, effort);
  const wire = effort === 'default' ? undefined : effort;
  const actual = key => f.requests.filter(body => body.messages.some(message => message.role === 'user' && messageText(message).includes(key)));
  assert.ok(actual(nested).length && actual(nested).every(body => body.reasoning_effort === wire));
  if (effort === 'none') assert.equal(binding.memberRequest.reasoningEffort, 'minimal', 'native slot and provider wire value are intentionally different');
  await f.request('session/set_config_option', { sessionId, configId: 'provider_model', value: JSON.stringify({ providerId: 'fixture', modelId: 'parent-model', thinkingEffort: 'high' }) });
  await f.restart();
  const coldNested = f.plan([]);
  const followup = f.plan([{ name: 'subagent', arguments: { profile: writer.id, prompt: coldNested } }]);
  await f.prompt(sessionId, f.plan([{ name: 'send_message', arguments: { agent_id: child.id, message: followup } }]));
  assert.ok(actual(followup).length && actual(followup).every(body => body.model === 'member-model' && body.reasoning_effort === wire));
  assert.ok(actual(coldNested).length && actual(coldNested).every(body => body.model === 'parent-model' && body.reasoning_effort === wire),
    'new grandchildren inherit the restored direct parent preference, not the root current high setting');
  assert.deepEqual(agentMemberBinding(f.store, child.id), binding);
});

for (const parentKind of ['saved', 'ordinary']) test(`${parentKind} children can delegate through the same library with real direct-parent identities`, { timeout: 60000 }, async t => {
  const f = await fixture(t);
  await writable(f);
  const coordinator = await f.saveRole({ name: 'Delegated coordinator', capabilities: 'inherit', tools: [], skills: [] });
  await f.request('_goose/unstable/config/upsert', { key: 'subagentLimits', value: { maxDepth: 2, maxActiveSubagents: 10 }, isSecret: false });
  const writer = await f.saveRole({ name: 'Nested writer', capabilities: 'inherit', tools: [], skills: [], inference: { model: null, thinkingEffort: null } });
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  const file = join(f.root, 'nested.md');
  const childWork = f.plan([{ name: 'subagent', arguments: { profile: writer.id,
    prompt: f.plan([{ name: 'write', arguments: { file_path: file, content: 'nested verified' } }]) } }]);
  await f.prompt(sessionId, f.plan([{ name: 'subagent', arguments: { ...(parentKind === 'saved' ? { profile: coordinator.id } : {}), prompt: childWork } }]));
  const children = await f.children(sessionId);
  assert.equal(children.length, 1);
  const grandchildren = await f.native.listSubagentChildren(children[0].id);
  assert.equal(grandchildren.length, 1);
  assert.equal(await readFile(file, 'utf8'), 'nested verified');
  const first = agentMemberBinding(f.store, children[0].id), second = agentMemberBinding(f.store, grandchildren[0].id);
  assert.equal(second.parentSessionId, first.childId);
  assert.equal(second.adoptionNativeSessionId, first.parentSessionId);
  assert.equal(second.adoptionKey, first.adoptionKey);
  assert.equal(second.creationThinkingPreference, first.creationThinkingPreference);
  const native = await f.native.history(second.childId);
  assert.ok(native.events.some(event => event.type === 'turn/end'));
});

for (const restricted of ['explorer', 'none']) test(`${restricted} child filter cannot be bypassed by a scope-local delegation wrapper`, { timeout: 45000 }, async t => {
  const f = await fixture(t);
  await writable(f);
  await f.request('_goose/unstable/config/upsert', { key: 'subagentLimits', value: { maxDepth: 2, maxActiveSubagents: 10 }, isSecret: false });
  if (restricted === 'none') await f.request('_goose/unstable/config/upsert', { key: 'subagentTemplates', isSecret: false,
    value: { version: 1, models: {}, custom: [{ id: 'no-tools', name: 'Text only', description: 'Text only helper', prompt: 'Use no tools.', model: null, tools: 'none' }] } });
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  const file = join(f.root, 'must-not-be-created.md');
  const work = f.plan([{ name: 'subagent', arguments: { prompt: f.plan([{ name: 'write', arguments: { file_path: file, content: 'forbidden' } }]) } }]);
  await f.prompt(sessionId, f.plan([{ name: restricted === 'explorer' ? 'subagent_explorer' : 'subagent',
    arguments: { ...(restricted === 'none' ? { template: 'no-tools' } : {}), prompt: work } }]));
  const children = await f.children(sessionId);
  assert.equal(children.length, 1);
  assert.equal((await f.native.listSubagentChildren(children[0].id)).length, 0);
  await assert.rejects(access(file));
});

test('native fork keeps its completed prefix and its mandatory binding through cold continuation', { timeout: 45000 }, async t => {
  const f = await fixture(t);
  await writable(f);
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  const completed = f.plan([]);
  await f.prompt(sessionId, completed);
  const file = join(f.root, 'fork.md');
  await f.prompt(sessionId, f.plan([{ name: 'subagent_fork', arguments: { description: 'Fork complete context',
    prompt: f.plan([{ name: 'write', arguments: { file_path: file, content: 'fork verified' } }]) } }]));
  const children = await f.children(sessionId);
  assert.equal(children.length, 1);
  const id = children[0].id, binding = agentMemberBinding(f.store, id);
  assert.equal(binding.version, 3);
  assert.equal(binding.profile, null);
  const history = await f.native.history(id);
  assert.ok(history.events.some(event => event.type === 'user/message' && messageText(event.data).includes(completed)));
  assert.equal(await readFile(file, 'utf8'), 'fork verified');
  await f.restart();
  await f.prompt(sessionId, f.plan([{ name: 'send_message', arguments: { agent_id: id, message: f.plan([]) } }]));
  assert.deepEqual((await f.children(sessionId)).map(child => child.id), [id]);
  assert.deepEqual(agentMemberBinding(f.store, id), binding);
});

test('root permission revocation reaches a running grandchild while its direct parent is idle', { timeout: 60000 }, async t => {
  let f, sessionId, grandWork, revoked = false, attempted = 0;
  f = await fixture(t, { beforeModelResponse: async ({ key, done }) => {
    if (key !== grandWork || done !== 0 || revoked) return;
    const middle = (await f.children(sessionId))[0];
    const deadline = Date.now() + 10000;
    while (!(await f.native.history(middle.id)).events.some(event => event.type === 'turn/end')) {
      if (Date.now() > deadline) throw new Error('The middle parent did not finish its turn');
      await delay(10);
    }
    const selected = await f.host.setChatPermission(sessionId, 'read-only');
    assert.equal(selected.applies, 'next turn', 'the UI preference does not retroactively change an admitted turn');
    await f.native.permissions(f.host.driver.nativeSessionId(sessionId), { preset: 'read-only' });
    revoked = true;
  }, onToolStart: call => { if (call.name === 'write') attempted++; } });
  await writable(f);
  await f.request('_goose/unstable/config/upsert', { key: 'subagentLimits', value: { maxDepth: 2, maxActiveSubagents: 10 }, isSecret: false });
  ({ sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] }));
  const file = join(f.root, 'revoked.md');
  grandWork = f.plan([{ name: 'write', arguments: { file_path: file, content: 'forbidden after revocation' } }]);
  await f.prompt(sessionId, f.plan([{ name: 'subagent', arguments: { prompt: f.plan([
    { name: 'subagent', arguments: { prompt: grandWork } },
  ]) } }]));
  assert.equal(revoked, true);
  assert.equal(attempted, 0, 'the rejected write never reaches the dispatch callback');
  await assert.rejects(access(file));
  const middle = (await f.children(sessionId))[0];
  const grandchildren = await f.native.listSubagentChildren(middle.id);
  assert.equal(grandchildren.length, 1);
  assert.ok((await f.native.history(grandchildren[0].id)).events.some(event => event.type === 'tool/call' && event.data.name === 'write'),
    'the native history confirms an actual write proposal after revocation');
});

test('lost mandatory bindings never cold-resume as an unconfigured ordinary child', { timeout: 45000 }, async t => {
  const f = await fixture(t);
  await writable(f);
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  await f.prompt(sessionId, f.plan([{ name: 'subagent', arguments: { prompt: f.plan([]) } }]));
  const child = (await f.children(sessionId))[0];
  await f.store.update(state => { delete state.agentMembers[child.id]; }, ['agentMembers']);
  await f.restart();
  const file = join(f.root, 'lost-adoption.md'), followup = f.plan([{ name: 'write', arguments: { file_path: file, content: 'forbidden' } }]);
  const before = f.requests.length;
  await f.prompt(sessionId, f.plan([{ name: 'send_message', arguments: { agent_id: child.id, message: followup } }]));
  await assert.rejects(access(file));
  assert.ok(!f.requests.slice(before).some(body => body.messages.some(message => message.role === 'user' && messageText(message).includes(followup))));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createHarnessDriver } from '../harness/index.mjs';
import { fixture } from './fixtures/agent-member-harness.mjs';

test('model-facing exact receipt inspection retains successful stdout across cold recovery without rerunning it', { timeout: 30000 }, async t => {
  const shell = process.platform === 'win32' ? 'pwsh' : 'bash';
  const f = await fixture(t);
  await f.store.update(state => { state.permissions = { ...state.permissions, [shell]: 'always_allow' }; });
  const { sessionId } = await f.createRole({ tools: [shell, 'inspect_agent_delivery'], skills: [] });
  const marker = 'Browser launch failed; no browser assertions executed.';
  const command = (process.platform === 'win32' ? `Write-Output '${marker}'\nexit 0` : `printf '%s\\n' '${marker}'\nexit 0`) + '\n# ' + 'long command annotation '.repeat(30);
  await f.prompt(sessionId, f.plan([
    { name: shell, arguments: { command } },
    { name: 'inspect_agent_delivery', arguments: ({ body }) => ({ callId: body.messages.findLast(m => m.role === 'tool').tool_call_id }) },
    { name: 'inspect_agent_delivery', arguments: {} },
  ]));
  const id = f.host.driver.nativeSessionId(sessionId);
  const history = await f.native.history(id);
  const executed = history.events.find(e => e.type === 'tool/call' && e.data.name === shell);
  const original = history.events.find(e => e.type === 'tool/result' && e.data.message.toolCallId === executed.data.callId);
  const query = history.events.find(e => e.type === 'tool/call' && e.data.name === 'inspect_agent_delivery');
  const overview = history.events.findLast(e => e.type === 'tool/result').data.message;
  const processReceipt = JSON.parse(overview.content[0].text).receipts.find(r => r.kind === 'process');
  assert.equal(processReceipt.command.length, 120);
  assert.equal(processReceipt.commandTruncated, true);
  const reply = history.events.find(e => e.type === 'tool/result' && e.data.message.toolCallId === query.data.callId).data.message;
  assert.equal(reply.isError, false, JSON.stringify(reply));
  const inspected = JSON.parse(reply.content[0].text);
  assert.equal(inspected.receipts.find(r => r.callId === executed.data.callId).exit, 0);
  assert.equal(inspected.detail.nextOffset, null);
  const payload = JSON.parse(inspected.detail.text);
  assert.deepEqual(payload, { call: executed.data, result: original.data });
  assert.ok(JSON.stringify(payload.result.message.content).includes(marker));
  await f.restart();
  await f.prompt(sessionId, f.plan([
    { name: 'inspect_agent_delivery', arguments: { callId: executed.data.callId } },
    { name: 'inspect_agent_delivery', arguments: { offset: 1 } },
  ]));
  const cold = await f.native.history(id);
  const calls = cold.events.filter(e => e.type === 'tool/call' && e.data.name === 'inspect_agent_delivery');
  const response = call => cold.events.find(e => e.type === 'tool/result' && e.data.message.toolCallId === call.data.callId).data.message;
  assert.deepEqual(JSON.parse(response(calls.at(-2)).content[0].text).detail, inspected.detail);
  assert.equal(response(calls.at(-1)).isError, true);
  assert.match(response(calls.at(-1)).content[0].text, /Supply callId/);
  assert.equal(cold.events.filter(e => e.type === 'tool/call' && e.data.name === shell).length, 1);
});

test('malformed delivery draft reports its schema error and permits a corrected check', {timeout:30000}, async t=>{
  const f=await fixture(t);
  const {sessionId}=await f.createRole({tools:['inspect_agent_delivery'],skills:[]});
  await f.prompt(sessionId,f.plan([
    {name:'inspect_agent_delivery',arguments:{summary:true,maxChars:500}},
    {name:'inspect_agent_delivery',arguments:{summary:'ok',maxChars:2}},
  ]));
  const history=await f.native.history(f.host.driver.nativeSessionId(sessionId));
  const replies=history.events.filter(e=>e.type==='tool/result');
  assert.equal(replies.length,2);
  assert.equal(replies[0].data.message.isError,true);
  assert.match(replies[0].data.message.content[0].text,/Invalid tool arguments:.*summary.*string/);
  assert.equal(replies[0].data.meta?.codebuddySummaryCheck,undefined,'Malformed input is not a failed measured draft');
  assert.equal(replies[1].data.message.isError,false);
  const corrected=JSON.parse(replies[1].data.message.content[0].text);
  assert.equal(corrected.summaryValidation.valid,true);
  assert.equal(corrected.summaryValidation.correctionBudgetExhausted,false);
});

test('scoped delivery inspection uses injected host query and rejects foreign ownership', { timeout: 30000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'codebuddy-delivery-inspection-'));
  const server = createServer(async (req, res) => {
    for await (const _ of req) {}
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end('data: '+JSON.stringify({id:'fixture',choices:[{index:0,delta:{content:'Unverified review opinion only.'},finish_reason:null}]})+'\n\ndata: '+JSON.stringify({id:'fixture',choices:[{index:0,delta:{},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n');
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  let driver;
  t.after(async()=>{await driver?.close();server.closeAllConnections();await new Promise(r=>server.close(r));assert.ok(resolve(root).startsWith(resolve(tmpdir())+'\\') || resolve(root).startsWith(resolve(tmpdir())+'/'));await rm(root,{recursive:true,force:true});});
  driver = await createHarnessDriver({dataDir:join(root,'state'),cwd:root});
  const setup={cwd:root,provider:{id:'fixture',baseUrl:`http://127.0.0.1:${server.address().port}/v1`},model:'fixture'};
  const {sessionId}=await driver.createSession(setup);
  await driver.prompt(sessionId, 'Use exactly two participants including yourself.');
  const created=await driver.callTool(sessionId,'subagent',{description:'review',prompt:'Return an unverified opinion.',teamSize:2});
  assert.equal(created.isError,false);
  const children=await driver.listSubagentChildren(sessionId);
  assert.equal(children.length,1);
  for(let i=0;i<100;i++){if((await driver.history(children[0].id)).events.some(e=>e.type==='turn/end'))break;await delay(20);}
  // Child settlement resumes its parent asynchronously. Wait for that native
  // turn to end instead of guessing how long the local model transport takes.
  let parentSettled = false;
  for (let i=0;i<250;i++) {
    const history = await driver.history(sessionId);
    const boundary = history.events.findLast(e=>e.type==='turn/start'||e.type==='turn/end');
    if (boundary?.type==='turn/end' && boundary.data.turn>=2) { parentSettled=true; break; }
    await delay(20);
  }
  assert.ok(parentSettled, 'Parent must consume the child notification before direct inspection');
  const second=await driver.callTool(sessionId,'subagent',{description:'second',prompt:'Do nothing.',teamSize:2});
  assert.ok(second.isError && JSON.stringify(second).includes('TEAM_SIZE_LIMIT'), JSON.stringify(second));
  const query=await driver.callTool(sessionId,'inspect_agent_delivery',{childId:children[0].id,summary:'证据😀',maxChars:2});
  assert.equal(query.isError,false,JSON.stringify(query));
  const result=JSON.parse(query.content.find(c=>c.type==='text').text);
  assert.equal(result.summaryValidation.valid,false);
  assert.equal(result.summaryValidation.characters,3);
  assert.equal(result.total,0,'Model prose never becomes verification evidence');
  const extra=await driver.callTool(sessionId,'subagent',{description:'extra',prompt:'Do nothing.'});
  assert.equal(extra.isError,true,'Omitting the cap after a member ends does not restore capacity');
  const raise=await driver.callTool(sessionId,'subagent',{description:'raise',prompt:'Do nothing.',teamSize:3});
  assert.equal(raise.isError,true,'The model cannot raise the accepted cap');
  const draft=await driver.callTool(sessionId,'inspect_agent_delivery',{summary:'证据😀',maxChars:2});
  assert.equal(draft.isError,false,JSON.stringify(draft));
  assert.equal(JSON.parse(draft.content[0].text).summaryValidation.valid,false);
  const self=await driver.callTool(sessionId,'inspect_agent_delivery',{});
  assert.equal(self.isError,false,JSON.stringify(self));
  const selfEvidence=JSON.parse(self.content[0].text);
  assert.equal(selfEvidence.sessionId,sessionId);
  assert.equal(selfEvidence.total,0,'Out-of-loop calls are not fabricated into journaled execution receipts');
  const explicitSelf=await driver.callTool(sessionId,'inspect_agent_delivery',{childId:sessionId});
  assert.equal(explicitSelf.isError,false,JSON.stringify(explicitSelf));
  assert.deepEqual(JSON.parse(explicitSelf.content[0].text).receipts,selfEvidence.receipts);
  await driver.close();
  driver = await createHarnessDriver({dataDir:join(root,'state'),cwd:root});
  await driver.createSession({...setup,sessionId});
  const coldSelf=await driver.callTool(sessionId,'inspect_agent_delivery',{});
  assert.equal(coldSelf.isError,false,JSON.stringify(coldSelf));
  assert.deepEqual(JSON.parse(coldSelf.content[0].text).receipts,selfEvidence.receipts);
  const coldExtra=await driver.callTool(sessionId,'subagent',{description:'cold extra',prompt:'Do nothing.'});
  assert.equal(coldExtra.isError,true,'Cold recovery must retain the task cap');
  const other=await driver.createSession(setup);
  const denied=await driver.callTool(other.sessionId,'inspect_agent_delivery',{childId:children[0].id});
  assert.equal(denied.isError,true);
});

test('model-facing self inspection returns its own real receipts after cold recovery without replay', {timeout:30000}, async t=>{
  const shell=process.platform==='win32'?'pwsh':'bash';
  const f=await fixture(t);
  await f.store.update(state=>{state.permissions={...state.permissions,[shell]:'always_allow'};});
  const {sessionId}=await f.createRole({tools:['write',shell,'inspect_agent_delivery'],skills:[]});
  const plan=f.plan([
    {name:'write',arguments:{file_path:'own-receipt.txt',content:'one real write'}},
    {name:shell,arguments:{command:process.platform==='win32'?"Write-Output 'fixture failed'\nexit 7":"printf 'fixture failed\\n'\nexit 7"}},
    {name:'inspect_agent_delivery',arguments:{}},
  ]);
  await f.prompt(sessionId,plan);
  const id=f.host.driver.nativeSessionId(sessionId);
  const history=await f.native.history(id);
  const query=history.events.findLast(e=>e.type==='tool/call'&&e.data.name==='inspect_agent_delivery');
  const reply=history.events.find(e=>e.type==='tool/result'&&e.data.message.toolCallId===query.data.callId).data.message;
  assert.equal(reply.isError,false);
  const evidence=JSON.parse(reply.content[0].text);
  assert.equal(evidence.sessionId,id);
  const processReceipt=evidence.receipts.find(receipt=>receipt.kind==='process');
  assert.equal(processReceipt.exit,7,'Failed native process remains a failure despite a readable receipt');
  assert.equal(evidence.receipts.filter(receipt=>receipt.kind==='write').length,1);
  await f.restart();
  await f.prompt(sessionId,f.plan([{name:'inspect_agent_delivery',arguments:{}}]));
  const cold=await f.native.history(id);
  assert.equal(cold.events.filter(e=>e.type==='tool/call'&&e.data.name==='write').length,1);
  assert.equal(cold.events.filter(e=>e.type==='tool/call'&&e.data.name===shell).length,1);
  const coldCall=cold.events.findLast(e=>e.type==='tool/call'&&e.data.name==='inspect_agent_delivery');
  const coldReply=cold.events.find(e=>e.type==='tool/result'&&e.data.message.toolCallId===coldCall.data.callId).data.message;
  assert.equal(coldReply.isError,false);
  assert.deepEqual(JSON.parse(coldReply.content[0].text).receipts,evidence.receipts);
});

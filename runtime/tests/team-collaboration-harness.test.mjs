import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { fixture, messageText } from './fixtures/agent-member-harness.mjs';
import { agentMemberBinding } from '../agent-members.mjs';
import { browserTool } from '../browser-tool.mjs';
import { DEFAULT_AGENT_TEAMS } from '../agent-team-presets.mjs';
const { compactTaskEvidence, projectTeamHistory, reusedReviewNotification } = await import('../harness/team-collaboration.mjs');

test('reused review with a stale native verdict requires notifying its reviewer, not another task', () => {
  const source = [{ taskId: 'task-13', revision: 4, reviews: [
    { sessionId: 'qa', callId: 'original-review', verdict: 'passed', current: false },
  ] }];
  const before = JSON.stringify(source), feedback = reusedReviewNotification('qa', 'lead', source);
  assert.equal(feedback.messageRequired, true);
  assert.match(feedback.guidance, /new message was NOT sent/);
  assert.match(feedback.guidance, /send_message to this same reviewer/);
  assert.equal(JSON.stringify(source), before, 'Presentation cannot change native evidence');
  assert.equal(reusedReviewNotification('lead', 'lead', source).messageRequired, false);
  assert.equal(reusedReviewNotification('another', 'lead', source).messageRequired, false);
  source[0].reviews[0].current = true;
  assert.equal(reusedReviewNotification('qa', 'lead', source).messageRequired, false);
});

test('request projection deduplicates identical reads but preserves changed, failed and ranged evidence', () => {
  const call = (id, args) => ({ role:'assistant', content:[{type:'tool-call',id,name:'read',arguments:JSON.stringify(args)}] });
  const result = (id, text, isError=false) => ({role:'tool',toolCallId:id,isError,content:[{type:'text',text}]});
  const body='Unicode 中文 😀 source\n'.repeat(100);
  const messages=[call('a',{file_path:'a.txt'}),result('a',body),call('b',{file_path:'a.txt'}),result('b',body),
    call('range',{file_path:'a.txt',offset:2,limit:10}),result('range',body),
    call('different',{file_path:'b.txt'}),result('different',body),call('failed',{file_path:'a.txt'}),result('failed','denied',true)];
  const before=JSON.stringify(messages),projected=projectTeamHistory(messages);
  assert.match(projected[1].content[0].text,/later read b/);
  assert.deepEqual(projected.slice(2),messages.slice(2));
  assert.equal(JSON.stringify(messages),before);
  assert.equal(projectTeamHistory(projected),projected,'Projection is stable on middleware reentry');
  const changed=[...messages,call('changed',{file_path:'a.txt'}),result('changed',body+'changed')];
  assert.equal(projectTeamHistory(changed),changed,'Different versions are not interchangeable evidence');
});

test('historical full task evidence compacts after consumption without dropping negative findings', () => {
  const value={id:'task-1',submission:{receipts:[{callId:'p',kind:'process',command:'long '.repeat(1000),exit:0}]},
    reviews:[{callId:'v',verdict:'needs_work',remaining_issues:['stale write exposed'],coverage:[{requirement:'atomic read',status:'failed'}]}]};
  const messages=[{role:'assistant',content:[{type:'tool-call',id:'get',name:'team_task_get',arguments:'{"task_id":"task-1","detail":"full"}'}]},
    {role:'tool',toolCallId:'get',content:[{type:'text',text:JSON.stringify(value)}]}];
  assert.equal(projectTeamHistory(messages),messages,'An explicit fresh full read must remain full');
  assert.equal(projectTeamHistory([...messages,{role:'tool',toolCallId:'same-batch',content:[{type:'text',text:'same batch'}]}])[1],messages[1]);
  const history=[...messages,{role:'assistant',content:[{type:'text',text:'Consumed the full evidence.'}]},
    {role:'tool',toolCallId:'later',content:[{type:'text',text:'later result'}]}];
  const projected=projectTeamHistory(history),compact=JSON.parse(projected[1].content[0].text);
  assert.deepEqual(compact.reviews[0].remaining_issues,value.reviews[0].remaining_issues);
  assert.deepEqual(compact.reviews[0].coverage,value.reviews[0].coverage);
  assert.ok(projected[1].content[0].text.length<messages[1].content[0].text.length/3);
});

const target = slot => 'member-' + createHash('sha256').update(slot).digest('hex').slice(0, 16);

test('mistaken unstarted tasks cancel through native tombstones without erasing files or history', {timeout:60000}, async t=>{
  let completionPlan;
  const f=await fixture(t,{beforeModelResponse:async({key,done})=>{
    if(key!==completionPlan)return;
    const goal=await f.native.getGoal(group.rootId);
    if(done===1)Object.assign(f.plans.get(completionPlan)[1].arguments,{goal_id:goal.id,revision:goal.revision});
    if(done===2)await f.native.controlGoal(group.rootId,{action:'pause',goalId:goal.id,revision:goal.revision});
  }}),group=await workgroup(f,[]);
  await writeFile(join(f.root,'keep.txt'),'Existing user file');
  await f.prompt(group.sessionId,f.plan([
    {name:'team_task_create',arguments:{subject:'Mistaken report',description:'Not required by the user',write_scopes:['keep.txt']}},
    {name:'team_task_create',arguments:{subject:'Dependent',description:'Must resolve dependency before cancellation',blocked_by:['task-1']}},
  ]));
  const call=(name,args)=>f.native.callTool(group.rootId,name,args,{onPermission:()=>true});
  const cancel=(id,revision=1)=>call('team_task_cancel',{task_id:id,expected_revision:revision,reason:'Extra work was not requested; preserve the original goal.'});
  assert.equal((await cancel('task-1')).isError,true,'Live dependents block cancellation');
  assert.equal((await cancel('task-2',2)).isError,true,'Stale revisions cannot cancel work');
  assert.equal((await call('team_task_cancel',{task_id:'task-2',expected_revision:1,reason:'   '})).isError,true);
  assert.equal((await cancel('task-2')).isError,false);
  assert.equal((await cancel('task-1')).isError,false);
  assert.equal(await readFile(join(f.root,'keep.txt'),'utf8'),'Existing user file');
  const history=await f.native.history(group.rootId);
  assert.deepEqual(history.events.filter(e=>e.type==='team/task'&&e.data.task.id==='task-1').map(e=>e.data.task.status),['pending','deleted']);
  assert.ok(history.events.some(e=>e.type==='plugin:codebuddy/team-delivery'&&e.data.kind==='cancellation'&&e.data.taskId==='task-1'));
  await f.restart();
  await f.prompt(group.sessionId,f.plan([{name:'team_task_get',arguments:{task_id:'task-1'}},{name:'team_task_list',arguments:{}}]));
  const restored=await call('team_task_get',{task_id:'task-1'});
  assert.equal(JSON.parse(messageText(restored)).status,'deleted');
  assert.deepEqual(JSON.parse(messageText(await call('team_task_list',{}))).tasks,[]);
  completionPlan=f.plan([
    {name:'create_goal',arguments:{objective:'Deliver the original requested artifact',max_goal_rounds:1}},
    {name:'update_goal',arguments:{goal_id:'pending',revision:1,action:'complete'}},
  ]);
  await f.prompt(group.sessionId,completionPlan);
  const goalHistory=(await f.native.history(group.rootId)).events;
  const completion=goalHistory.findLast(e=>e.type==='tool/call'&&e.data.name==='update_goal');
  const completed=goalHistory.find(e=>e.type==='tool/result'&&e.data.message.toolCallId===completion.data.callId).data.message;
  assert.equal(completed.isError,true,'Cancelling tasks must not satisfy the original goal');
  assert.match(messageText(completed),/Create and verify the workgroup tasks/);
  assert.notEqual((await f.native.getGoal(group.rootId)).phase,'complete');
});

test('task cancellation cannot discard assigned or previously released work or bypass lead ownership', {timeout:60000}, async t=>{
  const f=await fixture(t),group=await workgroup(f,['worker']);
  const worker=f.plan([{name:'team_task_cancel',arguments:{task_id:'task-2',expected_revision:1,reason:'Member must not cancel lead work'}}]);
  await f.prompt(group.sessionId,f.plan([
    {name:'team_task_create',arguments:{subject:'Assigned work',description:'Must retain ownership history'}},
    {name:'team_task_create',arguments:{subject:'Lead work',description:'Only the lead can cancel'}},
    {name:'subagent',arguments:{member:'worker',task_id:'task-1',prompt:worker}},
  ]));
  const call=(name,args)=>f.native.callTool(group.rootId,name,args,{onPermission:()=>true});
  const child=(await f.children(group.sessionId))[0];
  const childHistory=await f.native.history(child.id??child.sessionId);
  const cancellationCall=childHistory.events.find(e=>e.type==='tool/call'&&e.data.name==='team_task_cancel');
  assert.ok(cancellationCall);
  assert.ok(childHistory.events.some(e=>e.type==='tool/result'&&e.data.message.toolCallId===cancellationCall.data.callId&&e.data.message.isError));
  assert.equal(JSON.parse(messageText(await call('team_task_get',{task_id:'task-2'}))).status,'pending');
  const cancel=revision=>call('team_task_cancel',{task_id:'task-1',expected_revision:revision,reason:'Cannot erase started work'});
  assert.equal((await cancel(2)).isError,true);
  assert.equal((await call('team_task_update',{task_id:'task-1',expected_revision:2,action:'release'})).isError,false);
  assert.equal((await cancel(3)).isError,true,'Releasing ownership must not erase its prior assignment');
  const task=JSON.parse(messageText(await call('team_task_get',{task_id:'task-1'})));
  assert.equal(task.revision,3);
  assert.equal(task.status,'pending');
});

for (const ending of ['aborted', 'error']) test(`team status distinguishes a member turn ending in ${ending} from an accepted delivery after restart`, { timeout: 45000 }, async t => {
  let child, main;
  const started = Promise.withResolvers(), release = Promise.withResolvers();
  const f = await fixture(t, { beforeModelResponse: async ({ key, done, response }) => {
    if (key === child) {
      started.resolve();
      if (ending === 'error') {
        response.writeHead(400, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ error: { type: 'invalid_request_error', message: 'Member request rejected' } }));
      } else await release.promise;
    } else if (key === main && done === 2 && ending === 'aborted') await release.promise;
  } });
  const team = DEFAULT_AGENT_TEAMS.find(item => item.name === '界面优化团队');
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  await f.request('_codebuddy/teams/select', { sessionId, id: team.id, revision: team.revision, expectedRevision: 0, collaboration: 'workgroup' });
  const status = async () => (await f.request('_codebuddy/teams/status', { sessionId })).state;
  child = f.plan([]);
  main = f.plan([
    { name: 'team_task_create', arguments: { subject: 'Check the form', description: 'Review without editing.' } },
    { name: 'subagent', arguments: { member: 'frontend', task_id: 'task-1', prompt: child, teamSize: 2 } },
    { name: 'wait_agent', arguments: {} },
  ]);
  const running = f.prompt(sessionId, main);
  try {
    await started.promise;
    if (ending === 'aborted') await f.request('session/cancel', { sessionId });
    await running;
  } finally { release.resolve(); }
  for (const cold of [false, true]) {
    if (cold) await f.restart();
    const { members, tasks } = await status();
    const member = members.find(item => item.slotId === 'frontend');
    assert.equal(member?.lastTurnReason, ending);
    assert.equal(tasks[0].status, 'in_progress', 'Stopping a turn does not cancel the outstanding task');
    assert.ok(!tasks[0].acceptanceCurrent);
  }
});

test('review settlement explains live member work without reopening sources or changing task state', {timeout:60000}, async t=>{
  let reviewer;
  const ready=Promise.withResolvers(),release=Promise.withResolvers();
  const f=await fixture(t,{beforeModelResponse:async({key})=>{
    if(key===reviewer){ready.resolve();await release.promise;}
  }});
  const group=await workgroup(f,['reviewer']);
  await f.prompt(group.sessionId,f.plan([
    {name:'team_task_create',arguments:{subject:'Artifact',description:'Deliver artifact.txt'}},
    {name:'team_task_update',arguments:{task_id:'task-1',expected_revision:1,action:'claim'}},
    {name:'write',arguments:{file_path:'artifact.txt',content:'ready'}},
    {name:'team_task_submit',arguments:{task_id:'task-1',expected_revision:2,artifacts:['artifact.txt'],summary:'Ready for independent review'}},
  ]));
  reviewer=f.plan([]);
  const running=f.prompt(group.sessionId,f.plan([{name:'subagent',arguments:{member:'reviewer',review_tasks:['task-1'],prompt:reviewer,teamSize:2}}]));
  try {
    await ready.promise;
    const state=(await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state;
    const task=state.tasks.find(task=>task.id==='task-2');
    assert.match(task.reviewSettlementPendingReason,/live or queued work/,JSON.stringify({task,members:state.members}));
    assert.match(task.reviewSettlementPendingReason,/Do not reopen accepted sources/);
    assert.equal(task.status,'in_progress');
    assert.equal(task.reviewSettlementCurrent,false);
    assert.equal(task.revision,2);
  } finally {release.resolve();await running;}
  const result=await f.native.callTool(group.rootId,'team_task_get',{task_id:'task-2'},{onPermission:()=>true});
  assert.match(JSON.parse(messageText(result)).reviewSettlementPendingReason,/has not passed acceptance/);
});

test('exhausted Team work retains coordination without another model request and admits a new assignment after restart', {timeout:60000}, async t=>{
  let failurePlan, failures=0;
  const f=await fixture(t,{beforeModelResponse:({key,body,response})=>{
    if(key!==failurePlan)return;
    failures++;
    response.writeHead(200,{'content-type':'text/event-stream'});
    response.end(`data: ${JSON.stringify({id:'bounded-length',model:body.model,choices:[{index:0,delta:{content:'unfinished'},finish_reason:'length'}],usage:{prompt_tokens:100,completion_tokens:128,total_tokens:228}})}\n\ndata: [DONE]\n\n`);
  }});
  const group=await workgroup(f,['worker'],{capabilities:'selected',tools:['read','write'],skills:[]});
  failurePlan=f.plan([]);
  await f.prompt(group.sessionId,f.plan([
    {name:'team_task_create',arguments:{subject:'Original implementation',description:'Produce the original required artifact.'}},
    {name:'subagent',arguments:{member:'worker',task_id:'task-1',prompt:failurePlan,teamSize:2}},
  ]));
  assert.equal(failures,2,'One request and one same-step recovery; no executed tool was lost');
  const lastTurn = async () => (await f.request('_codebuddy/teams/status', { sessionId: group.sessionId })).state
    .members.find(member => member.slotId === 'worker')?.lastTurnReason;
  assert.equal(await lastTurn(), 'limited', 'Do not label an output limit as a failed or completed handoff');
  await f.restart();
  assert.equal(await lastTurn(), 'limited');
  const workerRequests=()=>f.requests.filter(r=>r.messages.some(m=>m.role==='user'&&messageText(m).includes(failurePlan))).length;
  const before=workerRequests();
  const coordination=f.plan([{name:'read',arguments:{file_path:'missing.txt'}}]);
  await f.prompt(group.sessionId,f.plan([{name:'send_message',arguments:{target:target('worker'),message:coordination}}]));
  assert.equal(workerRequests(),before,'Ordinary parent coordination must not create another costly attempt');
  const child=(await f.children(group.sessionId))[0];
  const history=await f.native.history(child.id ?? child.sessionId);
  assert.ok(history.events.some(e=>e.type==='user/message'&&JSON.stringify(e.data).includes(coordination)),'The original coordination remains in native history');
  const next=f.plan([{name:'write',arguments:{file_path:'next.txt',content:'New native assignment remains usable.'}}]);
  await f.prompt(group.sessionId,f.plan([
    {name:'team_task_create',arguments:{subject:'Different delivery',description:'Write next.txt for an independent new work item.'}},
    {name:'team_task_reassign',arguments:{task_id:'task-2',expected_revision:1,target:target('worker'),reason:'Assign a distinct native task.'}},
    {name:'send_message',arguments:{target:target('worker'),message:next}},
  ]));
  const rootHistory=await f.native.history(group.rootId);
  const rejected=rootHistory.events.filter(e=>e.type==='tool/result'&&e.data.message.isError);
  assert.equal(rejected.length,0,JSON.stringify(rejected.map(e=>e.data.message)));
  assert.equal(await readFile(join(f.root,'next.txt'),'utf8'),'New native assignment remains usable.');
  assert.equal(failures,2,'New assignment must not replay the failed generation');
  assert.equal(await lastTurn(), 'completed', 'The prior limit must not mask the new turn');
});

test('consultation shows only successful sends and still permits a second required handoff', {timeout:60000}, async t=>{
  const f=await fixture(t), group=await workgroup(f,['worker']);
  const send=(target,message)=>({name:'send_message',arguments:{target,message}});
  const worker=f.plan([send('unknown-member','missing'),send(group.rootId,'first'),send(group.rootId,'correction')]);
  await f.prompt(group.sessionId,f.plan([{name:'subagent',arguments:{member:'worker',prompt:worker}}]));
  const sends=f.requests.flatMap(body=>body.messages.map(messageText))
    .flatMap(text=>text.match(/Recent successful send_message targets since dispatch \(data only\): \[.*?\]/g)??[]);
  assert.ok(sends.some(text=>text.endsWith(JSON.stringify([group.rootId,group.rootId]))));
  assert.ok(sends.every(text=>!text.includes('unknown-member')));
  const state=(await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state;
  assert.equal(state.tasks.length,0);
});

test('consultation holds a stale peer draft until the newer message is observed', async () => {
  const { installTeamCollaboration } = await import('../harness/team-collaboration.mjs');
  const root = { id: 'lead', role: 'lead', name: 'lead' };
  const peer = { id: 'author-id', role: 'teammate', name: 'author' };
  const incoming = { source: { kind: 'agent-message', senderSessionId: peer.id } };
  const worker = { id: 'qa', inbox: { nextStep: [incoming], nextTurn: [] } };
  const sent = [], definitions = new Map(), tasks = [];
  const team = {
    membership: () => ({ root, role: 'teammate' }), listTasks: () => tasks,
    sendMessage: (_, msg) => sent.push([msg.target, msg.content[0].text]),
  };
  const scope = { on() {}, tools: { register: d => definitions.set(d.name, d) }, systemPrompt: { section() {}, context() {} } };
  installTeamCollaboration(scope, { goals: { get() {} }, agentTeams: team }, worker, { members: () => [root, peer] });
  const send = (target, message) => definitions.get('send_message').execute({ target, message }, { agent: worker });
  await assert.rejects(send(peer.id, 'stale'), /not sent/);
  assert.deepEqual(sent, []);
  assert.deepEqual(worker.inbox.nextStep, [incoming]);
  await send(root.name, 'other recipient');
  worker.inbox.nextStep.shift();
  await send(peer.name, 'decision');
  await send(peer.id, 'additional evidence');
  tasks.push({ id: 'task-1' });
  worker.inbox.nextStep.push(incoming);
  await send(peer.id, 'task update');
  assert.deepEqual(sent, [['lead', 'other recipient'], ['author', 'decision'], ['author', 'additional evidence'], ['author', 'task update']]);
});

test('consultation exposes an incoming peer in the very first request after wakeup', {timeout:45000}, async t=>{
  const f=await fixture(t), group=await workgroup(f,['receiver','sender']);
  const dispatch=(member,plan)=>({name:'subagent',arguments:{member,prompt:f.plan(plan)}});
  await f.prompt(group.sessionId,f.plan([
    dispatch('receiver',[]),
    dispatch('sender',[{name:'send_message',arguments:{target:'receiver',message:'peer-update-for-receiver'}}]),
  ]));
  const child=(await f.children(group.sessionId)).find(x=>agentMemberBinding(f.store,x.id).slotId==='receiver');
  const {events}=await f.native.history(child.id);
  const arrival=events.findIndex(e=>e.type==='user/message' && e.data.source?.kind==='agent-message');
  assert.ok(arrival>=0);
  const request=events.findIndex((e,i)=>i>arrival && e.type==='request/header');
  assert.ok(request>arrival);
  const context=events.slice(0,request).findLast(e=>e.type==='user/message' && e.data.source?.kind==='runtime-context');
  assert.match(JSON.stringify(context.data.source.sections.map(s=>s.text).join(' ')), /Peer messages actually received from .*sender/);
});

test('consultation removes idle polling and restores waiting on a new dispatch', {timeout:30000}, async t=>{
  let worker, main;
  const release=Promise.withResolvers();
  t.after(()=>release.resolve());
  const f=await fixture(t,{beforeModelResponse:async({key,done})=>{
    if(key===worker && done===0)await release.promise;
    if(key===main && done===1)release.resolve();
  }});
  const group=await workgroup(f,['worker']);
  const dispatch=prompt=>({name:'subagent',arguments:{member:'worker',prompt}});
  await f.prompt(group.sessionId,f.plan([dispatch(f.plan([]))]));
  assert.ok(f.requests[0].messages.some(m=>messageText(m).includes('No teammates have joined')));
  const before=f.requests.length;
  worker=f.plan([]);
  main=f.plan([dispatch(worker)]);
  const visible=body=>body.tools.some(tool=>tool.function.name==='wait_agent');
  await f.prompt(group.sessionId,main);
  const leads=f.requests.slice(before).filter(body=>body.messages.some(m=>m.role==='user'&&messageText(m).includes(main)));
  assert.ok(leads[0].messages.some(m=>messageText(m).includes('Joined recipients')));
  assert.equal(visible(leads[0]),false);
  assert.equal(visible(leads[1]),true);
});

test('saved members retain a stable system prefix across native tool receipts and cold continuation', {timeout:60000}, async t=>{
  const f=await fixture(t),group=await workgroup(f,['worker'],{capabilities:'selected',tools:['read','subagent','send_message'],mcpServers:[]});
  const readBody='original evidence 中文 😀\n'.repeat(120);
  await writeFile(join(f.root,'receipt-fixture.txt'),readBody);
  const worker=f.plan(Array.from({length:4},()=>({name:'read',arguments:{file_path:'receipt-fixture.txt'}})));
  await f.prompt(group.sessionId,f.plan([{name:'subagent',arguments:{member:'worker',prompt:worker,teamSize:2}}]));
  const requests=f.requests.filter(body=>body.messages.some(m=>m.role==='user'&&messageText(m).includes(worker)));
  assert.equal(requests.length,5);
  const lastReads=requests.at(-1).messages.filter(message=>message.role==='tool').map(messageText);
  assert.equal(lastReads.filter(text=>text.includes('original evidence')).length,1,'The provider receives one identical file body, not all four');
  assert.equal(lastReads.filter(text=>text.includes('Duplicate read body omitted')).length,3);
  const system=body=>body.messages.filter(m=>m.role==='system');
  const samePrefix=(actual,expected)=>{
    const a=JSON.stringify(system(actual)),b=JSON.stringify(system(expected));
    let at=0;while(at<a.length&&a[at]===b[at])at++;
    assert.ok(a===b,JSON.stringify({at,actual:a.slice(Math.max(0,at-100),at+400),expected:b.slice(Math.max(0,at-100),at+400)}));
  };
  for(const request of requests.slice(1))samePrefix(request,requests[0]);
  assert.equal(requests.at(-1).messages.filter(m=>m.role==='tool').length,4);
  assert.match(JSON.stringify(requests.at(-1).messages),/original evidence/);
  await f.restart();
  const continuation=f.plan([{name:'read',arguments:{file_path:'receipt-fixture.txt'}},{name:'read',arguments:{file_path:'receipt-fixture.txt'}}]);
  await f.prompt(group.sessionId,f.plan([{name:'send_message',arguments:{target:target('worker'),message:continuation}}]));
  const resumed=f.requests.filter(body=>body.messages.some(m=>m.role==='user'&&messageText(m).includes(continuation)));
  assert.equal(resumed.length,3);
  assert.match(JSON.stringify(system(resumed[0])),/previousTurn/,'Cold continuation preserves prior action provenance');
  for(const request of resumed.slice(1))samePrefix(request,resumed[0]);
});

test('unchanged team facts retain one context snapshot while changed requirements refresh it', {timeout:60000}, async t=>{
  const f=await fixture(t),group=await workgroup(f,[]);
  await f.prompt(group.sessionId,f.plan([
    {name:'team_task_create',arguments:{subject:'Requirement A',description:'Keep the original acceptance condition.'}},
    {name:'team_task_list',arguments:{}},
    {name:'team_task_list',arguments:{}},
    {name:'team_task_get',arguments:{task_id:'task-1'}},
  ]));
  const snapshots=(await f.native.history(group.rootId)).events.filter(e=>e.type==='user/message'&&e.data.source?.kind==='runtime-context');
  const sections=snapshots.flatMap(e=>e.data.source.sections??[]).filter(s=>s.name==='codebuddy:assigned-team-tasks');
  const withTask=sections.filter(s=>s.text.includes('Requirement A'));
  assert.ok(withTask.length>0);
  assert.ok(sections.every(s=>!s.text.includes('observedAt')));
  assert.equal(new Set(withTask.map(s=>s.text)).size,1,'Repeated reads must not change native task facts');
  const afterCreate=snapshots.filter(e=>e.data.source.sections?.some(s=>s.name==='codebuddy:assigned-team-tasks'&&s.text.includes('Requirement A')));
  assert.equal(afterCreate.length,1,'Read-only steps must not invalidate the complete runtime context');
  const raw=await f.native.callTool(group.rootId,'team_task_list',{}, {onPermission:()=>true});
  assert.ok(JSON.parse(messageText(raw)).delivery.observedAt,'Explicit observations retain audit time');
  await f.prompt(group.sessionId,f.plan([{name:'team_task_update',arguments:{task_id:'task-1',expected_revision:1,action:'edit',description:'Changed acceptance condition.'}}]));
  const current=(await f.native.history(group.rootId)).events.filter(e=>e.type==='user/message'&&e.data.source?.kind==='runtime-context').at(-1);
  assert.match(current.data.source.sections.find(s=>s.name==='codebuddy:assigned-team-tasks').text, /"revision":2/);
});

test('compact review evidence preserves findings and references without copying commands or repeated file proofs',()=>{
  const artifacts=[{path:'server.mjs',bytes:20,sha256:'digest',modifiedAt:100}];
  const check={sessionId:'qa',callId:'check-1',kind:'process',command:'test command '.repeat(300),exit:0,startedAt:200};
  const review={sessionId:'qa',callId:'verify-1',verdict:'needs_work',coverage:[{requirement:'Persistence',status:'failed'}],remaining_issues:['Data lost after restart'],review:'Reproduced loss',artifacts,checks:[check]};
  const failure={sessionId:'author',callId:'failure-1',kind:'process',exit:1,errorOutput:'original failed assertion '.repeat(200)};
  const full={id:'task-1',description:'Original requirements',submission:{ownerId:'author',artifacts,receipts:[check,failure,review]},acceptance:{artifacts,checks:[check],verifications:[review]}};
  const compact=compactTaskEvidence(full);
  assert.deepEqual(compact.acceptance.verifications[0].remaining_issues,review.remaining_issues);
  assert.deepEqual(compact.acceptance.verifications[0].coverage,review.coverage);
  assert.deepEqual(compact.acceptance.verifications[0].checks,[{sessionId:'qa',callId:'check-1'}]);
  assert.equal(compact.acceptance.verifications[0].artifactsMatchAcceptance,true);
  assert.equal(full.acceptance.checks[0].command,check.command,'The native record must remain unchanged');
  assert.equal(compact.submission.receipts[0].exit,1,'Historical failures remain visible by exact reference');
  assert.equal(compact.submission.receipts[0].errorDetailAvailable,true);
  assert.deepEqual(compact.submission.receipts[1].remaining_issues,review.remaining_issues,'Nested reviewer findings cannot disappear');
  assert.deepEqual(compact.submission.successfulReceiptIndex[0].callIds,['check-1']);
  assert.deepEqual(compactTaskEvidence(compact),compact,'Repeated projection must retain diagnostic detail references');
  assert.ok(JSON.stringify(compact).length<JSON.stringify(full).length/3);
});

test('task evidence defaults to compact rendering and explicit full reads retain original proofs', {timeout:60000}, async t=>{
  const f=await fixture(t),group=await workgroup(f,[]);
  await f.prompt(group.sessionId,f.plan([
    {name:'team_task_create',arguments:{subject:'Evidence',description:'Keep evidence.txt with its exact contents.'}},
    {name:'team_task_update',arguments:{task_id:'task-1',expected_revision:1,action:'claim'}},
    {name:'write',arguments:{file_path:'evidence.txt',content:'Original proof'}},
    {name:'team_task_submit',arguments:{task_id:'task-1',expected_revision:2,artifacts:['evidence.txt'],summary:'Original content submitted'}},
  ]));
  const read=async detail=>{
    const result=await f.native.callTool(group.rootId,'team_task_get',{task_id:'task-1',...(detail?{detail}:{})},{onPermission:()=>true});
    assert.equal(result.isError,false,messageText(result));return JSON.parse(messageText(result));
  };
  const compact=await read(),full=await read('full');
  assert.equal(compact.submission.artifacts[0].sha256,undefined);
  assert.equal(full.submission.artifacts[0].sha256,createHash('sha256').update('Original proof').digest('hex'));
  assert.equal(compact.submission.artifacts[0].path,full.submission.artifacts[0].path);
  assert.equal(compact.description,full.description);
  assert.equal(full.acceptance,null,'Compact presentation does not accept a submission');
});

test('repeated handoff reads compact old proofs while preserving observed defects and native references',()=>{
  const check={callId:'probe',kind:'process',exit:0,command:'command '.repeat(1000),
    outputExcerpt:'Observed rejected expense has no resubmit action',outputTruncated:true};
  const rejection={callId:'review',kind:'task-verification',verdict:'needs_work',
    remaining_issues:['Required recovery workflow missing'],coverage:[{requirement:'Resubmit',status:'failed'}]};
  const original={handoff:{previousOwner:'author',reason:'Take over unfinished delivery',
    previousSubmission:{ownerId:'author',artifacts:[{path:'app.js',sha256:'digest',bytes:12}],receipts:[check,rejection]},
    previousEvidence:{receipts:[check,rejection]}}};
  const before=JSON.stringify(original),compact=compactTaskEvidence(original);
  assert.equal(compact.handoff.previousEvidence.receipts[0].sessionId,'author');
  assert.equal(compact.handoff.previousEvidence.receipts[0].outputExcerpt,check.outputExcerpt);
  assert.equal(compact.handoff.previousEvidence.receipts[0].detail,'inspect_agent_delivery by sessionId/callId');
  assert.deepEqual(compact.handoff.previousSubmission.receipts[0].remaining_issues,rejection.remaining_issues);
  assert.deepEqual(compact.handoff.previousEvidence.receipts[1].coverage,rejection.coverage);
  assert.equal(JSON.stringify(original),before,'Persisted evidence is immutable');
  assert.ok(JSON.stringify(compact).length<before.length/4,'Repeated native command bodies must not dominate handoff reads');
});

test('Team lead can present the finished site without reopening file ownership; copied browser definitions cannot inherit that capability', {timeout:60000}, async t=>{
  const f=await fixture(t);
  let copied=false,opened=0;
  const installBrowser=()=>{
    const options=f.host.sessionOptions.bind(f.host);
    f.host.sessionOptions=async(...args)=>{
      const current=await options(...args);
      const tool=browserTool({sessionId:args[0].id,cwd:f.root,request:async()=>{
        opened++;
        return {id:'finished-site',url:'http://127.0.0.1/finished',observationId:randomUUID(),view:'controls',nodes:[{node:1,role:'heading',name:'Finished site'}]};
      }});
      return {...current,tools:[...current.tools.filter(t=>t.name!=='browser_control'),copied?{...tool}:tool]};
    };
  };
  installBrowser();
  const group=await workgroup(f,[]);
  await f.store.update(s=>{s.toolPermissions.browser_control='always_allow';},['toolPermissions']);
  const browser={name:'browser_control',arguments:{operation:'open',url:'http://127.0.0.1/finished'}};
  await f.prompt(group.sessionId,f.plan([browser,{name:'write',arguments:{file_path:'unowned.txt',content:'must not write'}}]));
  const history=(await f.native.history(group.rootId)).events;
  const browserId=history.findLast(e=>e.type==='tool/call'&&e.data.name==='browser_control').data.callId;
  const receipt=history.find(e=>e.type==='tool/result'&&e.data.message.toolCallId===browserId);
  assert.equal(receipt.data.message.isError,false,messageText(receipt.data.message));
  assert.equal(receipt.data.meta.codebuddyDelivery.kind,'browser-observation');
  assert.equal(opened,1);
  assert.match(messageText(history.findLast(e=>e.type==='tool/result').data.message),/Claim an assigned ready Team task/);
  await assert.rejects(readFile(join(f.root,'unowned.txt')),e=>e.code==='ENOENT');
  copied=true;
  await f.restart();installBrowser();
  await f.prompt(group.sessionId,f.plan([browser]));
  const rejected=(await f.native.history(group.rootId)).events.findLast(e=>e.type==='tool/result').data.message;
  assert.equal(rejected.isError,true,messageText(rejected));
  assert.match(messageText(rejected),/Claim an assigned ready Team task/);
  assert.equal(opened,1,'A same-name copied tool must not gain post-delivery execution');
});

test('partial resubmission retains earlier artifacts and verified deletion cannot hide a recreated file', {timeout:60000}, async t=>{
  const f=await fixture(t),group=await workgroup(f,['author']);
  const shell=process.platform==='win32'?'pwsh':'bash';
  const call=(name,args)=>f.native.callTool(group.rootId,name,args,{onPermission:()=>true});
  const last=async name=>(await f.native.history(group.rootId)).events.findLast(e=>e.type==='tool/call'&&e.data.name===name).data.callId;
  const board=async()=>(await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state.tasks[0];
  const author=f.plan([
    {name:'write',arguments:{file_path:'a.txt',content:'A'}},
    {name:'write',arguments:{file_path:'b.txt',content:'B'}},
    {name:'team_task_submit',arguments:{task_id:'task-1',expected_revision:2,artifacts:['a.txt','b.txt'],summary:'Both outputs'}},
    {name:'write',arguments:{file_path:'a.txt',content:'A2'}},
    {name:'team_task_submit',arguments:{task_id:'task-1',expected_revision:3,artifacts:['never-created.txt'],summary:'Mistyped new artifact must fail'}},
    {name:'team_task_submit',arguments:{task_id:'task-1',expected_revision:3,artifacts:['a.txt'],summary:'Only changed file listed'}},
  ]);
  await f.prompt(group.sessionId,f.plan([
    {name:'team_task_create',arguments:{subject:'Two outputs',description:'Keep a.txt=A2 and b.txt=B until an explicit deletion revision.'}},
    {name:'subagent',arguments:{member:'author',task_id:'task-1',prompt:author,teamSize:2}},
  ]));
  assert.equal((await board()).submission.artifacts.length,2,'omitting an unchanged file must not erase delivery tracking');
  const authorId=(await f.children(group.sessionId))[0].id;
  assert.ok((await f.native.history(authorId)).events.some(e=>e.type==='tool/result'&&e.data.message.isError&&messageText(e.data.message).includes('never-created.txt')));
  const check={name:shell,arguments:{command:process.platform==='win32'
    ? "if ((Get-Content a.txt -Raw) -ne 'A2' -or (Get-Content b.txt -Raw) -ne 'B') { throw 'wrong outputs' }"
    : "test \"$(cat a.txt)\" = A2 && test \"$(cat b.txt)\" = B"}};
  await f.prompt(group.sessionId,f.plan([check,verifyTask('task-1',4,'Both outputs checked')]));
  const accept=async revision=>call('team_task_accept',{task_id:'task-1',expected_revision:revision,review:'Actual current check',checks:[{sessionId:group.rootId,callId:await last('team_task_verify')}]});
  assert.equal((await accept(4)).isError,false);
  await writeFile(join(f.root,'b.txt'),'changed outside the last partial submission');
  assert.equal((await board()).acceptanceCurrent,false);
  await f.restart();
  assert.equal((await board()).acceptanceCurrent,false);
  await f.prompt(group.sessionId,f.plan([{name:'team_task_update',arguments:{task_id:'task-1',expected_revision:5,action:'reopen'}}]));
  assert.equal((await board()).status,'pending');
  await unlink(join(f.root,'b.txt'));
  const absentCheck={name:shell,arguments:{command:process.platform==='win32'
    ? "if ((Get-Content a.txt -Raw) -ne 'A2' -or (Test-Path b.txt)) { throw 'wrong deletion' }"
    : "test \"$(cat a.txt)\" = A2 && test ! -e b.txt"}};
  await f.prompt(group.sessionId,f.plan([absentCheck]));
  const staleCheck=await last(shell);
  await f.prompt(group.sessionId,f.plan([{name:'subagent',arguments:{member:'author',task_id:'task-1',prompt:f.plan([
    {name:'team_task_submit',arguments:{task_id:'task-1',expected_revision:7,artifacts:['a.txt'],summary:'b.txt intentionally removed; verify absence'}},
  ]),teamSize:2}}]));
  const resubmitted=await board();
  if(!resubmitted.submission){
    t.diagnostic(JSON.stringify(resubmitted));
    for(const child of await f.children(group.sessionId))t.diagnostic(JSON.stringify((await f.native.history(child.id)).events.filter(e=>e.type==='tool/result').slice(-3)));
  }
  const deleted=resubmitted.submission.artifacts.find(file=>file.path.endsWith('b.txt'));
  assert.equal(deleted.absent,true);
  const stale=await call('team_task_verify',{task_id:'task-1',expected_revision:8,verdict:'passed',review:'Old check',remaining_issues:[],coverage:[{requirement:'b is absent',status:'passed'}],checks:[staleCheck]});
  assert.equal(stale.isError,true);assert.match(messageText(stale),/predates.*deletion/i);
  await f.prompt(group.sessionId,f.plan([absentCheck,verifyTask('task-1',8,'a is current and b absent')]));
  const accepted=await accept(8);assert.equal(accepted.isError,false,messageText(accepted));
  assert.equal((await board()).acceptanceCurrent,true);
  const confirmed=await call('team_task_verify',{task_id:'task-1',expected_revision:9,verdict:'passed',review:'Confirm the unchanged accepted deletion using its actual post-deletion check.',
    remaining_issues:[],coverage:[{requirement:'a is current and b absent',status:'passed'}],checks:[await last(shell)]});
  assert.equal(confirmed.isError,false,messageText(confirmed));
  assert.equal((await board()).revision,9,'Late confirmation must not manufacture another submission or acceptance');
  assert.deepEqual(JSON.parse(messageText(await call('team_task_list',{}))).delivery.artifactCounts,{recorded:2,current:1,independentlyAccepted:1});
  await f.restart();
  assert.equal((await board()).acceptanceCurrent,true);
  await writeFile(join(f.root,'b.txt'),'unexpected reappearance');
  assert.equal((await board()).acceptanceCurrent,false);
});

test('native background checks carry model-visible references and independent acceptance survives reload', {timeout:60000}, async t=>{
  const f=await fixture(t);
  const group=await workgroup(f,['author']);
  const shell=process.platform==='win32'?'pwsh':'bash';
  const author=f.plan([
    {name:'write',arguments:{file_path:'artifact.txt',content:'ready'}},
    {name:'team_task_submit',arguments:{task_id:'task-1',expected_revision:2,artifacts:['artifact.txt'],summary:'Ready for independent verification'}},
  ]);
  await f.prompt(group.sessionId,f.plan([
    {name:'team_task_create',arguments:{subject:'Artifact',description:'Deliver artifact.txt containing ready'}},
    {name:'subagent',arguments:{member:'author',task_id:'task-1',prompt:author,teamSize:2}},
  ]));
  const verifyArgs=({body})=>{
    const text=messageText(body.messages.findLast(m=>m.role==='tool'));
    const line=text.match(/Process receipt: (\{[^\n]+\})/)?.[0];
    assert.ok(line,'The model must receive the actual background receipt reference: '+text);
    const receipt=JSON.parse(line.slice('Process receipt: '.length));
    assert.equal(receipt.reference.sessionId,group.rootId);
    return {task_id:'task-1',expected_revision:3,verdict:'passed',review:'Checked the current artifact with a background process.',
      remaining_issues:[],coverage:[{requirement:'artifact.txt contains ready',status:'passed'}],checks:[receipt.reference.callId]};
  };
  const readJob={name:'job_output',arguments:({body})=>{
    const match=messageText(body.messages.findLast(m=>m.role==='tool')).match(/started background job (\S+)/);
    assert.ok(match);return {job_id:match[1],wait:true,timeout_ms:10000};
  }};
  await f.prompt(group.sessionId,f.plan([
    {name:shell,arguments:{command:process.platform==='win32'?"Write-Output 'PASS'; exit 7":"printf PASS; exit 7",run_in_background:true}},
    readJob,{name:'team_task_verify',arguments:verifyArgs},
  ]));
  let events=(await f.native.history(group.rootId)).events;
  const failed=events.findLast(e=>e.type==='tool/result').data.message;
  assert.equal(failed.isError,true);assert.match(messageText(failed),/successful native process/);
  await f.prompt(group.sessionId,f.plan([
    {name:shell,arguments:{command:process.platform==='win32'
      ?"if ((Get-Content -LiteralPath 'artifact.txt' -Raw) -ne 'ready') { throw 'wrong artifact' }; Write-Output ACTUAL_CHECK"
      :"test \"$(cat artifact.txt)\" = ready || exit 1; printf ACTUAL_CHECK",run_in_background:true}},
    readJob,{name:'team_task_verify',arguments:verifyArgs},
  ]));
  events=(await f.native.history(group.rootId)).events;
  const verification=events.findLast(e=>e.type==='tool/call'&&e.data.name==='team_task_verify').data.callId;
  assert.equal(events.findLast(e=>e.type==='tool/result').data.message.isError,false);
  const read=events.findLast(e=>e.type==='tool/result'&&e.data.meta?.codebuddyDelivery?.jobId);
  assert.equal(read.data.meta.codebuddyDelivery.exit,0);
  assert.ok(read.data.meta.codebuddyDelivery.time<=read.time);
  await f.prompt(group.sessionId,f.plan([{name:'team_task_accept',arguments:{task_id:'task-1',expected_revision:3,
    review:'Independent native background check passed.',checks:[{sessionId:group.rootId,callId:verification}]}}]));
  await f.restart();
  const task=(await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state.tasks[0];
  assert.equal(task.acceptanceCurrent,true);assert.equal(task.status,'completed');
  assert.equal(task.acceptance.checks[0].tool,'job_output');
});

test('independent built-in browser observations verify a current Team artifact without a substitute shell check', {timeout:60000}, async t=>{
  const f=await fixture(t);
  let browserCwd=f.root,observationError;
  const installBrowser=()=>{
    const options=f.host.sessionOptions.bind(f.host);
    f.host.sessionOptions=async(...args)=>{
    const current=await options(...args);
    return {...current,tools:[...current.tools.filter(tool=>tool.name!=='browser_control'),browserTool({
      sessionId:args[0].id,cwd:browserCwd,request:async()=>({id:'test-page',url:'http://127.0.0.1/project',
        observationId:randomUUID(),view:'controls',nodes:[{node:1,role:'button',name:'Save'},{node:2,role:'status',name:'Saved'}],
        dispatched:true,verified:false,...(observationError?{observationError}:{})}),
    })]};
    };
  };
  installBrowser();
  const group=await workgroup(f,['author']);
  await f.store.update(s=>{s.toolPermissions.browser_control='always_allow';},['toolPermissions']);
  const browser={name:'browser_control',arguments:{operation:'open',url:'http://127.0.0.1/project'}};
  const call=(name,args)=>f.native.callTool(group.rootId,name,args,{onPermission:()=>true});
  const last=async name=>(await f.native.history(group.rootId)).events.findLast(e=>e.type==='tool/call'&&e.data.name===name).data.callId;
  await f.prompt(group.sessionId,f.plan([
    {name:'team_task_create',arguments:{subject:'Interactive page',description:'Show Save and a Saved status after the action.'}},
    {name:'team_task_create',arguments:{subject:'Browser inspection',description:'Independently exercise the submitted page; do not take implementation ownership.'}},
    {name:'team_task_update',arguments:{task_id:'task-2',expected_revision:1,action:'claim'}},browser,
  ]));
  const stale=await last('browser_control');
  const staleReceipt=(await f.native.history(group.rootId)).events.find(e=>e.type==='tool/result'&&e.data.message.toolCallId===stale);
  assert.equal(staleReceipt.data.meta?.codebuddyDelivery?.kind,'browser-observation',JSON.stringify(staleReceipt));
  const author=f.plan([{name:'write',arguments:{file_path:'index.html',content:'<button>Save</button><output>Saved</output>'}},
    {name:'team_task_submit',arguments:{task_id:'task-1',expected_revision:2,artifacts:['index.html'],summary:'Ready'}}]);
  await f.prompt(group.sessionId,f.plan([{name:'subagent',arguments:{member:'author',task_id:'task-1',prompt:author,teamSize:2}}]));
  const verify=checks=>({task_id:'task-1',expected_revision:3,verdict:'passed',remaining_issues:[],coverage:[{requirement:'Current task requirements',status:'passed'}],review:'Checked the actual returned button and status against this requirement.',checks});
  const old=await call('team_task_verify',verify([stale]));
  assert.equal(old.isError,true);assert.match(messageText(old),/predates.*artifacts/);
  observationError='Fresh observation failed';
  await f.prompt(group.sessionId,f.plan([browser]));
  assert.equal((await call('team_task_verify',verify([await last('browser_control')]))).isError,true);
  // Nested package directories are valid; this must be genuinely outside.
  observationError=undefined;browserCwd=join(f.root,'..');
  await f.restart();installBrowser();
  await f.prompt(group.sessionId,f.plan([browser]));
  const foreign=await call('team_task_verify',verify([await last('browser_control')]));
  assert.equal(foreign.isError,true);assert.match(messageText(foreign),/Team workspace/);
  browserCwd=f.root;
  await f.restart();installBrowser();
  await f.prompt(group.sessionId,f.plan([browser]));
  const observation=await last('browser_control');
  const events=(await f.native.history(group.rootId)).events;
  const meta=events.find(e=>e.type==='tool/result'&&e.data.message.toolCallId===observation).data.meta.codebuddyDelivery;
  assert.equal(meta.kind,'browser-observation');assert.equal(meta.nodeCount,2);
  assert.equal(meta.exit,undefined,'Observation is not a fabricated process exit');
  await f.prompt(group.sessionId,f.plan([{name:'team_task_verify',arguments:verify([observation])}]));
  const verification=await last('team_task_verify');
  const verdict=(await f.native.history(group.rootId)).events.find(e=>e.type==='tool/result'&&e.data.message.toolCallId===verification).data.message;
  assert.equal(verdict.isError,false,messageText(verdict));
  const accepted=await call('team_task_accept',{task_id:'task-1',expected_revision:3,review:'Review covers the stated UI requirement.',
    checks:[{sessionId:group.rootId,callId:verification}]});
  assert.equal(accepted.isError,false,messageText(accepted));
  await f.restart();
  const restored=(await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state.tasks[0];
  assert.equal(restored.acceptanceCurrent,true);assert.equal(restored.acceptance.checks[0].kind,'browser-observation');
  assert.equal(restored.acceptance.checks[0].callId,observation);
  await writeFile(join(f.root,'index.html'),'<p>Changed after browser verification</p>');
  assert.equal((await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state.tasks[0].acceptanceCurrent,false);
});

// Explicit reviewer step: the fixture model selects its own real process call,
// then the product validates and persists the task-bound verdict.
const verifyTask = (task, revision, review) => ({ name:'team_task_verify', arguments:({body}) => ({
  task_id:task, expected_revision:revision, verdict:'passed', review, remaining_issues:[], coverage:[{requirement:review,status:'passed'}],
  checks:[body.messages.flatMap(message=>message.tool_calls??[]).findLast(call=>['pwsh','bash'].includes(call.function.name)).id],
}) });

test('unaccepted reviews survive cold lookup and reuse checks; changed files and new findings stay visible', {timeout:60000}, async t=>{
  const f=await fixture(t),group=await workgroup(f,['author']);
  const shell=process.platform==='win32'?'pwsh':'bash';
  const author=f.plan([
    {name:'write',arguments:{file_path:'reuse.txt',content:'expected'}},
    {name:'team_task_submit',arguments:{task_id:'task-1',expected_revision:2,artifacts:['reuse.txt'],summary:'Ready'}},
  ]);
  await f.prompt(group.sessionId,f.plan([
    {name:'team_task_create',arguments:{subject:'Evidence reuse',description:'reuse.txt contains expected.'}},
    {name:'subagent',arguments:{member:'author',task_id:'task-1',prompt:author,teamSize:2}},
  ]));
  await f.prompt(group.sessionId,f.plan([
    {name:shell,arguments:{command:'node -e "require(\'node:assert/strict\').equal(require(\'node:fs\').readFileSync(\'reuse.txt\',\'utf8\'),\'expected\')"'}},
    verifyTask('task-1',3,'Independently checked required content.'),
  ]));
  const get=async()=>{
    const r=await f.native.callTool(group.rootId,'team_task_get',{task_id:'task-1'},{onPermission:()=>true});
    assert.equal(r.isError,false,messageText(r));return JSON.parse(messageText(r));
  };
  const first=await get();
  const memberContext = body => body.messages.filter(message=>message.role==='user').map(messageText)
    .findLast(text=>text.includes('Current native Team task records assigned to you'));
  const submittedRequest=f.requests.filter(body=>body.messages.some(message=>message.role==='user'&&messageText(message).includes(author))).at(-1);
  assert.match(memberContext(submittedRequest),/"submissionCurrent":true/,
    'A member must see that its current delivery is already submitted, not just in_progress');
  assert.equal(first.owner.slotId,'author');
  assert.equal(first.owner.sessionId,first.submission.ownerId);
  assert.equal(first.acceptance,null);
  assert.equal(first.reviews.length,1);assert.equal(first.reviews[0].current,true);
  assert.equal(first.reviews[0].unresolved,false);
  assert.equal(first.reviews[0].checks.length,1);
  await f.restart();
  await f.prompt(group.sessionId,f.plan([]));
  const restored=await get();
  assert.deepEqual(restored.reviews,first.reviews,'Cold recovery queries original native receipts');
  assert.ok(JSON.stringify(f.requests.at(-1)).includes(restored.reviews[0].callId),
    'The lead receives existing verification references automatically before requesting another review');
  const release=await f.native.callTool(group.rootId,'team_task_update',{task_id:'task-1',expected_revision:3,action:'release'},{onPermission:()=>true});
  assert.equal(release.isError,true,'Review must not destroy an existing submission by releasing its owner');
  assert.match(messageText(release),/submitted.*release|release.*submitted/i);
  const preserved=await get();
  assert.equal(preserved.revision,3);
  assert.deepEqual(preserved.submission,restored.submission);
  assert.deepEqual(preserved.reviews,restored.reviews);
  const unknown=await f.native.callTool(group.rootId,'team_task_release',{task_id:'task-1',expected_revision:3},{onPermission:()=>true});
  assert.equal(unknown.isError,true);
  assert.match(messageText(unknown),/unknown tool/);
  assert.doesNotMatch(messageText(unknown),/Claim an assigned/);
  const reference={sessionId:restored.reviews[0].sessionId,callId:restored.reviews[0].callId};
  const accepted=await f.native.callTool(group.rootId,'team_task_accept',{task_id:'task-1',expected_revision:3,
    checks:[reference],review:'Reuse the current independent review.'},{onPermission:()=>true});
  assert.equal(accepted.isError,false,messageText(accepted));
  const acceptedView=await get();
  assert.equal(acceptedView.acceptanceCurrent,true);
  assert.ok(acceptedView.independentReviewers.some(member=>member.sessionId===group.rootId));
  assert.ok(!acceptedView.independentReviewers.some(member=>member.sessionId===restored.submission.ownerId));
  const wrongReviewer=await f.native.callTool(group.rootId,'team_task_review',{
    target:restored.submission.ownerId,task_ids:['task-1'],message:'Review the accepted source.'},{onPermission:()=>true});
  assert.equal(wrongReviewer.isError,true);
  assert.match(messageText(wrongReviewer),/"acceptanceCurrent":true/);
  assert.match(messageText(wrongReviewer),/team_goal_verify/);
  assert.deepEqual(await get(),acceptedView,'Rejected reviewer selection must preserve accepted evidence and revision');
  const events=(await f.native.history(group.rootId)).events;
  assert.equal(events.filter(e=>e.type==='tool/call'&&e.data.name===shell).length,1,'Lookup and acceptance must not rerun the suite');
  await f.prompt(group.sessionId,f.plan([{name:'team_task_verify',arguments:{task_id:'task-1',expected_revision:4,
    checks:[],verdict:'needs_work',review:'A required boundary was missed.',remaining_issues:['Missing boundary'],
    coverage:[{requirement:'Required boundary',status:'failed'}]}}]));
  const negative=await get();
  assert.equal(negative.reviews[0].unresolved,true);
  assert.deepEqual(negative.reviews[0].remaining_issues,['Missing boundary']);
  await writeFile(join(f.root,'reuse.txt'),'changed');
  const stale=await get();
  assert.notEqual(stale.acceptanceCurrent,true);assert.equal(stale.reviews[0].current,false);
});

test('lead accepts independent verification using its model-visible receipt reference without journal lookup', {timeout:60000}, async t=>{
  const f=await fixture(t);
  const shell=process.platform==='win32'?'pwsh':'bash';
  const group=await workgroup(f,['author']);
  const author=f.plan([
    {name:'write',arguments:{file_path:'result.json',content:'{"value":42}'}},
    {name:'team_task_submit',arguments:{task_id:'task-1',expected_revision:2,artifacts:['result.json'],summary:'Ready'}},
  ]);
  await f.prompt(group.sessionId,f.plan([
    {name:'team_task_create',arguments:{subject:'Result',description:'result.json contains value=42.'}},
    {name:'subagent',arguments:{member:'author',task_id:'task-1',prompt:author,teamSize:2}},
  ]));
  let visible;
  await f.prompt(group.sessionId,f.plan([
    {name:shell,arguments:{command:'node -e "require(\'node:assert/strict\').equal(JSON.parse(require(\'node:fs\').readFileSync(\'result.json\',\'utf8\')).value,42)"'}},
    verifyTask('task-1',3,'Checked the exact required value independently.'),
    {name:'team_task_accept',arguments:({body})=>{
      const toolResults = body.messages.filter(message => message.role === 'tool').slice(-2).map(messageText);
      assert.doesNotThrow(() => { visible = JSON.parse(toolResults.at(-1)); },
        'Expected a verification receipt after the native check: ' + toolResults.join('\n').slice(-1600));
      return {task_id:'task-1',expected_revision:3,review:'Use the returned verification reference.',
        checks:[visible.reference??{sessionId:'missing-reference',callId:'missing-reference'}]};
    }},
  ]));
  const state=(await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state;
  assert.equal(state.tasks[0].status,'completed','A reviewer must expose a usable reference to the model');
  assert.equal(state.tasks[0].acceptanceCurrent,true);
  assert.equal(visible.reference.sessionId,group.rootId);
  const events=(await f.native.history(group.rootId)).events;
  const receipt=events.find(e=>e.type==='tool/result'&&e.data.message.toolCallId===visible.reference.callId);
  assert.equal(receipt.data.meta.codebuddyDelivery.kind,'task-verification');
  assert.equal(visible.review,undefined,'Positive echo is an index, not a repeated report');
  assert.deepEqual(visible.coverageSummary,{passed:1,total:1});
  assert.equal(receipt.data.meta.codebuddyDelivery.review,'Checked the exact required value independently.');
  assert.equal(receipt.data.meta.codebuddyDelivery.coverage[0].status,'passed');
  assert.equal(receipt.data.meta.codebuddyDelivery.reference,undefined,'The reference is presentation, not a second persisted authority');
  assert.equal(state.tasks[0].acceptance.verifications[0].callId,visible.reference.callId);
});

test('review argument correction reuses the original independent check without another process', {timeout:60000}, async t=>{
  const f=await fixture(t),group=await workgroup(f,['author']);
  const shell=process.platform==='win32'?'pwsh':'bash';
  const author=f.plan([
    {name:'write',arguments:{file_path:'result.txt',content:'original'}},
    {name:'team_task_submit',arguments:{task_id:'task-1',expected_revision:2,artifacts:['result.txt'],summary:'Ready'}}]);
  await f.prompt(group.sessionId,f.plan([
    {name:'team_task_create',arguments:{subject:'Original',description:'result.txt must contain original'}},
    {name:'subagent',arguments:{member:'author',task_id:'task-1',prompt:author,teamSize:2}}]));
  const correct=verifyTask('task-1',3,'Verified original content.');
  let checkId,verified;
  await f.prompt(group.sessionId,f.plan([
    {name:shell,arguments:{command:'node -e "require(\'node:assert/strict\').equal(require(\'node:fs\').readFileSync(\'result.txt\',\'utf8\'),\'original\')"'}},
    {name:'team_task_verify',arguments:ctx=>{
      const args=correct.arguments(ctx);checkId=args.checks[0];
      return {...args,checks:[{callId:checkId,sessionId:group.rootId}]};}},
    {name:'team_task_verify',arguments:ctx=>{
      assert.match(messageText(ctx.body.messages.findLast(m=>m.role==='tool')),/must be a string/);
      return correct.arguments(ctx);}},
    {name:'team_task_accept',arguments:({body})=>{
      verified=JSON.parse(messageText(body.messages.findLast(m=>m.role==='tool')));
      return {task_id:'task-1',expected_revision:3,review:'Independent unchanged evidence.',checks:[verified.reference]};}}]));
  const events=(await f.native.history(group.rootId)).events;
  assert.equal(events.filter(e=>e.type==='tool/call'&&e.data.name===shell).length,1);
  const state=(await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state;
  assert.equal(state.tasks[0].acceptanceCurrent,true);
  assert.equal(state.tasks[0].acceptance.checks[0].callId,checkId);
  const full=await f.native.callTool(group.rootId,'team_task_get',{task_id:'task-1',detail:'full'},{onPermission:()=>true});
  assert.equal(JSON.parse(messageText(full)).acceptance.verifications[0].review,'Verified original content.');
});

test('a live member job cannot block recording a real review gap or bypass exclusive shell ownership', {timeout:60000}, async t=>{
  let author, main, group, observed=false, browserOpened=0;
  const ready=Promise.withResolvers(),finished=Promise.withResolvers();
  const f=await fixture(t,{beforeModelResponse:async({key,done,body})=>{
    if (!done) return;
    const result=messageText(body.messages.findLast(m=>m.role==='tool'));
    if(key===author&&done===3){
      assert.match(result,/started background job/);ready.resolve();await finished.promise;
    }
    if(key===main&&done===2)await ready.promise;
    if(key===main&&done===3)assert.match(result,/live background job/);
    if(key===main&&done===4)assert.equal(browserOpened,1,'QA must be able to visit the app while its server is alive');
    if(key===main&&done===5){
      try { assert.equal(JSON.parse(result).verdict,'needs_work');observed=true; }
      finally { finished.resolve(); }
    }
  }});
  const options=f.host.sessionOptions.bind(f.host);
  f.host.sessionOptions=async(...args)=>{
    const current=await options(...args);
    return {...current,tools:[...current.tools.filter(tool=>tool.name!=='browser_control'),browserTool({
      sessionId:args[0].id,cwd:f.root,request:async()=>{
        browserOpened++;
        return {id:'live-preview',url:'http://127.0.0.1/project',observationId:randomUUID(),view:'controls',nodes:[{node:1,role:'heading',name:'Preview'}]};
      },
    })]};
  };
  group=await workgroup(f,['author']);
  await f.store.update(s=>{s.toolPermissions.browser_control='always_allow';},['toolPermissions']);
  const shell=process.platform==='win32'?'pwsh':'bash';
  const nodeCommand=process.platform==='win32'?`& '${process.execPath.replaceAll("'","''")}'`:`'${process.execPath.replaceAll("'","'\\''")}'`;
  author=f.plan([
    {name:'write',arguments:{file_path:'REPORT.json',content:'{"delivered":1}'}},
    {name:'team_task_submit',arguments:{task_id:'task-1',expected_revision:2,artifacts:['REPORT.json'],summary:'Submitted'}},
    {name:shell,arguments:{command:`${nodeCommand} -e "setTimeout(()=>{},30000)"`,run_in_background:true}},
  ]);
  main=f.plan([
    {name:'team_task_create',arguments:{subject:'Delivery',description:'REPORT.json must report delivered=2.'}},
    {name:'subagent',arguments:{member:'author',task_id:'task-1',prompt:author,teamSize:2}},
    {name:shell,arguments:{command:'node -e "console.log(123)"'}},
    {name:'browser_control',arguments:{operation:'open',url:'http://127.0.0.1/project'}},
    {name:'team_task_verify',arguments:{task_id:'task-1',expected_revision:3,verdict:'passed',checks:[],
      review:'Inspected actual artifact: required second deliverable missing.',remaining_issues:['delivered=1, requires 2'],
      coverage:[{requirement:'Two deliverables',status:'failed'}]}},
  ]);
  try { await f.prompt(group.sessionId,main); }
  finally { ready.resolve();finished.resolve(); }
  assert.equal(observed,true,'The negative review must execute while the owned job is live');
});

test('native review retries retain one assignment and revision across cold recovery', {timeout:60000}, async t=>{
  let main,author;const submitted=Promise.withResolvers();
  const f=await fixture(t,{beforeModelResponse:async({key,done})=>{
    if(key===author&&done===2)submitted.resolve();
    if(key===main&&done===2)await submitted.promise;
  }});
  const group=await workgroup(f,['author']);
  author=f.plan([
    {name:'write',arguments:{file_path:'artifact.txt',content:'submitted artifact'}},
    {name:'team_task_submit',arguments:{task_id:'task-1',expected_revision:2,artifacts:['artifact.txt'],summary:'Ready'}},
  ]);
  const request={target:group.rootId,task_ids:['task-1'],message:'Independently inspect the submitted artifact.'};
  main=f.plan([
    {name:'team_task_create',arguments:{subject:'Artifact',description:'Write artifact.txt'}},
    {name:'subagent',arguments:{member:'author',task_id:'task-1',prompt:author,teamSize:2}},
    {name:'team_task_review',arguments:request},
    {name:'team_task_review',arguments:request},
  ]);
  try{await f.prompt(group.sessionId,main);}finally{submitted.resolve();}
  const history=(await f.native.history(group.rootId)).events;
  const calls=history.filter(e=>e.type==='tool/call'&&e.data.name==='team_task_review');
  const results=calls.map(call=>history.find(e=>e.type==='tool/result'&&e.data.message.toolCallId===call.data.callId).data.message);
  for(const result of results)assert.equal(result.isError,false,messageText(result));
  const first=JSON.parse(messageText(results[0])),second=JSON.parse(messageText(results[1]));
  assert.equal(second.reused,true,JSON.stringify({first,second,records:history.filter(e=>e.type==='team/task'||e.type==='plugin:codebuddy/team-delivery')}));
  assert.equal(second.task.id,first.task.id);assert.equal(second.task.revision,first.task.revision);
  await f.restart();
  await f.prompt(group.sessionId,f.plan([{name:'team_task_review',arguments:request}]));
  const recovered=(await f.native.history(group.rootId)).events;
  const retryCall=recovered.findLast(e=>e.type==='tool/call'&&e.data.name==='team_task_review');
  const repeated=recovered.findLast(e=>e.type==='tool/result'&&e.data.message.toolCallId===retryCall.data.callId).data.message;
  assert.equal(repeated.isError,false,messageText(repeated));
  assert.equal(JSON.parse(messageText(repeated)).reused,true);
  const state=(await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state;
  assert.equal(state.tasks.length,2,'Repeated review must not multiply auxiliary tasks');
  await writeFile(join(f.root,'artifact.txt'),'changed after submission');
  const stale=await f.native.callTool(group.rootId,'team_task_review',request,{onPermission:()=>true});
  assert.equal(stale.isError,true);assert.match(messageText(stale),/changed after submission/);
});

test('unrelated successful commands cannot accept a report without an independent task-bound verdict', {timeout:60000}, async t=>{
  const f=await fixture(t);
  const shell=process.platform==='win32'?'pwsh':'bash';
  const group=await workgroup(f,['author']);
  const author=f.plan([
    {name:'write',arguments:{file_path:'REPORT.json',content:'{"delivered":2}'}},
    {name:'team_task_submit',arguments:{task_id:'task-1',expected_revision:2,artifacts:['REPORT.json'],summary:'Ready for independent review'}},
  ]);
  await f.prompt(group.sessionId,f.plan([
    {name:'team_task_create',arguments:{subject:'Report',description:'REPORT.json must contain delivered=2.'}},
    {name:'subagent',arguments:{member:'author',task_id:'task-1',prompt:author,teamSize:2}},
  ]));
  const call=(name,args)=>f.native.callTool(group.rootId,name,args,{onPermission:()=>true});
  const last=async name=>(await f.native.history(group.rootId)).events.findLast(e=>e.type==='tool/call'&&e.data.name===name).data.callId;
  const accept=async callId=>call('team_task_accept',{task_id:'task-1',expected_revision:3,review:'Lead acceptance',checks:[{sessionId:group.rootId,callId}]});
  await f.prompt(group.sessionId,f.plan([{name:shell,arguments:{command:'node -e "console.log(123)"'}}]));
  const unrelated=await accept(await last(shell));
  assert.equal(unrelated.isError,true,'R22 reproduction: exit 0 alone must not accept a report');
  assert.match(messageText(unrelated),/team_task_verify/);
  const check={name:shell,arguments:{command:`node -e "require('node:assert/strict').equal(JSON.parse(require('node:fs').readFileSync('REPORT.json','utf8')).delivered,2)"`}};
  await f.prompt(group.sessionId,f.plan([check,verifyTask('task-1',3,'Verified delivered=2 against the original report requirement.')]));
  const positive=await last('team_task_verify');
  const receipt=(await f.native.history(group.rootId)).events.findLast(e=>e.type==='tool/result'&&e.data.message.toolCallId===positive);
  assert.equal(receipt.data.message.isError,false,messageText(receipt.data.message));
  assert.equal(receipt.data.meta.codebuddyDelivery.reviewerId,group.rootId);
  // A process ID in the same list as a valid review must still fail, but the
  // lead should be able to repair the reference without repeating the review.
  const mixed=await call('team_task_accept',{task_id:'task-1',expected_revision:3,review:'Mixed references',
    checks:[{sessionId:group.rootId,callId:positive},{sessionId:group.rootId,callId:await last(shell)}]});
  assert.equal(mixed.isError,true);
  assert.ok(messageText(mixed).includes(JSON.stringify({sessionId:group.rootId,callId:positive})));
  assert.match(messageText(mixed),/team_task_get/);
  for (const report of [
    {remaining_issues:['README still describes the implemented frontend as a placeholder'],coverage:[{requirement:'Documentation matches implementation',status:'passed'}]},
    {remaining_issues:[],coverage:[{requirement:'Required browser interaction',status:'unverified'}]},
  ]) {
    await f.prompt(group.sessionId,f.plan([{name:'team_task_verify',arguments:{task_id:'task-1',expected_revision:3,verdict:'passed',
      review:'Tests passed but delivery is incomplete.',checks:[await last(shell)],...report}}]));
    const evidenceCall=await last('team_task_verify');
    const contradictory=(await f.native.history(group.rootId)).events.findLast(e=>e.type==='tool/result'&&e.data.message.toolCallId===evidenceCall).data.message;
    assert.equal(contradictory.isError,false,messageText(contradictory));
    assert.equal(JSON.parse(messageText(contradictory)).verdict,'needs_work','Known findings must persist as rejection, not leave the previous approval valid');
    assert.equal((await accept(positive)).isError,true);
  }
  await f.prompt(group.sessionId,f.plan([{name:'team_task_verify',arguments:{task_id:'task-1',expected_revision:3,verdict:'needs_work',remaining_issues:['Coverage concern'],coverage:[{requirement:'Report coverage',status:'unverified'}],review:'Further coverage needs review before acceptance.',checks:[]}}]));
  const superseded=await accept(positive);
  assert.equal(superseded.isError,true,'An earlier passing verdict must not override the same reviewer\'s later rejection');
  assert.match(messageText(superseded),/latest verification/);
  assert.match(messageText(superseded),/needs_work/);
  assert.ok(messageText(superseded).includes(await last('team_task_verify')));
  assert.ok(!messageText(superseded).includes(positive));
  await f.prompt(group.sessionId,f.plan([check,verifyTask('task-1',3,'Rechecked the full source requirement and resolved the coverage concern.')]));
  const current=await last('team_task_verify');
  const accepted=await accept(current);
  assert.equal(accepted.isError,false,messageText(accepted));
  await f.restart();
  const state=(await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state;
  assert.equal(state.tasks[0].acceptanceCurrent,true);
  assert.equal(state.tasks[0].acceptance.version,4);
  assert.equal(state.tasks[0].acceptance.verifications[0].callId,current);
  await writeFile(join(f.root,'REPORT.json'),'{"delivered":200}');
  assert.equal((await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state.tasks[0].acceptanceCurrent,false);
});

test('another reviewer rejection survives resubmission and restart and blocks completion until explicitly rechecked', {timeout:60000}, async t=>{
  let completionPlan,group,finalReviewPlan;
  const finalReviewed=Promise.withResolvers();
  const f=await fixture(t,{beforeModelResponse:async({key,done})=>{
    if(key===finalReviewPlan && done===1)finalReviewed.resolve();
    if(key===completionPlan && done===3){
      const goal=await f.native.getGoal(group.rootId);
      Object.assign(f.plans.get(finalReviewPlan)[0].arguments,{goal_id:goal.id,expected_revision:goal.revision});
    }
    if(key===completionPlan && [1,4].includes(done)) {
      if(done===4){await finalReviewed.promise;await delay(50);}
      const goal=await f.native.getGoal(group.rootId);
      Object.assign(f.plans.get(completionPlan)[done].arguments,{goal_id:goal.id,revision:goal.revision});
    }
  }});
  group=await workgroup(f,['author','reviewer']);
  const shell=process.platform==='win32'?'pwsh':'bash';
  const call=(name,args)=>f.native.callTool(group.rootId,name,args,{onPermission:()=>true});
  const last=async(id,name)=>(await f.native.history(id)).events.findLast(e=>e.type==='tool/call'&&e.data.name===name).data.callId;
  const author=f.plan([
    {name:'write',arguments:{file_path:'README.md',content:'Frontend ready'}},
    {name:'team_task_submit',arguments:{task_id:'task-1',expected_revision:2,artifacts:['README.md'],summary:'Ready'}},
  ]);
  const rejected=f.plan([{name:'team_task_verify',arguments:{task_id:'task-1',expected_revision:3,
    verdict:'passed',review:'Documentation still needs verification.',checks:[],remaining_issues:['Frontend statement not verified'],
    coverage:[{requirement:'README matches the delivered frontend',status:'unverified'}]}}]);
  await f.prompt(group.sessionId,f.plan([
    {name:'team_task_create',arguments:{subject:'Documentation',description:'README.md must describe the implemented frontend accurately.'}},
    {name:'subagent',arguments:{member:'author',task_id:'task-1',prompt:author,teamSize:3}},
  ]));
  await f.prompt(group.sessionId,f.plan([
    {name:'subagent',arguments:{member:'reviewer',review_tasks:['task-1'],prompt:rejected,teamSize:3}},
  ]));
  const children=await f.children(group.sessionId);
  const reviewer=children.find(child=>agentMemberBinding(f.store,child.id).slotId==='reviewer');
  const rejection={sessionId:reviewer.id,callId:await last(reviewer.id,'team_task_verify')};
  const check={name:shell,arguments:{command:`node -e "require('node:assert/strict').equal(require('node:fs').readFileSync('README.md','utf8'),'Frontend ready')"`}};
  await f.prompt(group.sessionId,f.plan([check,verifyTask('task-1',3,'README checked against current frontend.') ]));
  const accept=async(revision)=>call('team_task_accept',{task_id:'task-1',expected_revision:revision,review:'Checked README',
    checks:[{sessionId:group.rootId,callId:await last(group.rootId,'team_task_verify')}]});
  const blocked=await accept(3);
  assert.equal(blocked.isError,true,messageText(blocked));
  assert.match(messageText(blocked),/Unresolved independent reviews/);
  const resubmit=f.plan([{name:'team_task_submit',arguments:{task_id:'task-1',expected_revision:3,artifacts:['README.md'],summary:'Resubmit unchanged work'}}]);
  await f.prompt(group.sessionId,f.plan([{name:'send_message',arguments:{target:'author',message:resubmit}}]));
  await f.restart();
  await f.prompt(group.sessionId,f.plan([check,verifyTask('task-1',4,'Rechecked current submission.') ]));
  assert.equal((await accept(4)).isError,true,'Resubmission and restart must not erase another member\'s outstanding review');
  await f.prompt(group.sessionId,f.plan([{name:'team_task_verify',arguments:{task_id:'task-1',expected_revision:4,verdict:'passed',
    review:'Rechecked the rejected README finding against current implementation.',
    remaining_issues:[],coverage:[{requirement:'README matches frontend',status:'passed'}],
    checks:[await last(group.rootId,shell)],resolves:[rejection]}}]));
  finalReviewPlan=f.plan([{name:'team_goal_verify',arguments:{goal_id:'pending',expected_revision:1,requirements:[],verdict:'passed',
    review:'Original documentation goal reconciled with current file and independent task acceptance.',remaining_issues:[],coverage:[{requirement:'Verified documentation delivered',status:'passed'}]}}]);
  completionPlan=f.plan([
    {name:'create_goal',arguments:{objective:'Deliver verified documentation',max_goal_rounds:1}},
    {name:'update_goal',arguments:{goal_id:'pending',revision:1,action:'complete'}},
    {name:'team_task_accept',arguments:{task_id:'task-1',expected_revision:4,review:'Rejected finding explicitly rechecked',
      checks:[{sessionId:group.rootId,callId:await last(group.rootId,'team_task_verify')}]}},
    {name:'send_message',arguments:{target:'reviewer',message:finalReviewPlan}},
    {name:'update_goal',arguments:{goal_id:'pending',revision:1,action:'complete'}},
  ]);
  await f.prompt(group.sessionId,completionPlan);
  const events=(await f.native.history(group.rootId)).events;
  const completions=events.filter(e=>e.type==='tool/call'&&e.data.name==='update_goal');
  const premature=events.find(e=>e.type==='tool/result'&&e.data.message.toolCallId===completions[0].data.callId).data.message;
  assert.equal(premature.isError,true,messageText(premature));
  assert.match(messageText(premature),/has not passed acceptance/);
  assert.equal((await f.native.getGoal(group.rootId)).phase,'complete');
  await f.restart();
  assert.equal((await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state.tasks[0].acceptanceCurrent,true);
});

test('a late independent rejection reopens accepted work and survives cold recovery until explicitly resolved', {timeout:60000}, async t=>{
  const f=await fixture(t),group=await workgroup(f,['author','reviewer']);
  const shell=process.platform==='win32'?'pwsh':'bash';
  const call=(name,args)=>f.native.callTool(group.rootId,name,args,{onPermission:()=>true});
  const last=async(id,name)=>(await f.native.history(id)).events.findLast(e=>e.type==='tool/call'&&e.data.name===name).data.callId;
  const check={name:shell,arguments:{command:'node -e "process.exit(0)"'}};
  // Native pipe creation can fail inside a restricted Windows job before
  // the CLI runs. Use private files for the two streams and verify both.
  const nodeExecutable=process.platform==='win32'?`& '${process.execPath.replaceAll("'","''")}'`:`'${process.execPath.replaceAll("'", "'\\''")}'`;
  const probe = `const fs=require('node:fs'),a=require('node:assert/strict');
    const dir=fs.mkdtempSync('.review-'),out=dir+'/out',err=dir+'/err';
    const stdout=fs.openSync(out,'wx'),stderr=fs.openSync(err,'wx');
    try {
      const r=require('node:child_process').spawnSync(process.execPath,['cli.mjs'],{stdio:['ignore',stdout,stderr]});
      a.equal(r.error,undefined);a.equal(r.status,2);a.equal(r.signal,null);
      a.equal(fs.readFileSync(out,'utf8'),'');
      const line=fs.readFileSync(err,'utf8').replace(/\\r?\\n$/,'');
      a.doesNotMatch(line,/[\\r\\n]/);a.ok(JSON.parse(line).error);
    } finally {
      fs.closeSync(stdout);fs.closeSync(stderr);fs.unlinkSync(out);fs.unlinkSync(err);fs.rmdirSync(dir);
    }`;
  const checkContract={name:shell,arguments:{command:nodeExecutable+' -e "' + probe + '"'}};
  const author=f.plan([
    {name:'write',arguments:{file_path:'cli.mjs',content:'process.stderr.write("Usage\\nsecond line\\n");process.exitCode=2;'}},
    {name:'team_task_submit',arguments:{task_id:'task-1',expected_revision:2,artifacts:['cli.mjs'],summary:'CLI ready'}},
  ]);
  await f.prompt(group.sessionId,f.plan([
    {name:'team_task_create',arguments:{subject:'CLI',description:'Every invalid input emits exactly one JSON error line and exit 2.'}},
    {name:'subagent',arguments:{member:'author',task_id:'task-1',prompt:author,teamSize:3}},
  ]));
  await f.prompt(group.sessionId,f.plan([check,verifyTask('task-1',3,'Initial incomplete review')]));
  const accept=async(revision)=>call('team_task_accept',{task_id:'task-1',expected_revision:revision,review:'Current review',checks:[{sessionId:group.rootId,callId:await last(group.rootId,'team_task_verify')}]});
  assert.equal((await accept(3)).isError,false);
  const authorId=(await f.children(group.sessionId))[0].id;
  const finding={task_id:'task-1',expected_revision:4,verdict:'needs_work',review:'Counterexample',checks:[],remaining_issues:['Invalid error format'],coverage:[{requirement:'JSON errors',status:'failed'}]};
  await f.prompt(group.sessionId,f.plan([{name:'send_message',arguments:{target:'author',message:f.plan([{name:'team_task_verify',arguments:finding}])}}]));
  const selfCall=await last(authorId,'team_task_verify');
  const self=(await f.native.history(authorId)).events.find(e=>e.type==='tool/result'&&e.data.message.toolCallId===selfCall).data.message;
  assert.equal(self.isError,true);assert.match(messageText(self),/implementation owner/);
  assert.equal((await call('team_task_verify',{...finding,expected_revision:3})).isError,true);
  assert.equal((await call('team_task_verify',{...finding,verdict:'passed',remaining_issues:[],coverage:[{requirement:'JSON errors',status:'passed'}]})).isError,true);
  assert.equal((await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state.tasks[0].status,'completed');
  const rejected=f.plan([checkContract,{name:'team_task_verify',arguments:({body})=>({task_id:'task-1',expected_revision:4,
    verdict:'needs_work',review:'Missing arguments print multiple usage lines, contrary to the original contract.',
    checks:[body.messages.flatMap(message=>message.tool_calls??[]).findLast(call=>['pwsh','bash'].includes(call.function.name)).id],remaining_issues:['Invalid input is not a single JSON error line'],
    coverage:[{requirement:'Every invalid input emits one JSON error line',status:'failed'}]})}]);
  await f.prompt(group.sessionId,f.plan([{name:'subagent',arguments:{member:'reviewer',review_tasks:['task-1'],prompt:rejected,teamSize:3}}]));
  const reviewer=(await f.children(group.sessionId)).find(child=>agentMemberBinding(f.store,child.id).slotId==='reviewer');
  const rejection={sessionId:reviewer.id,callId:await last(reviewer.id,'team_task_verify')};
  const rejectionResult=(await f.native.history(reviewer.id)).events.find(e=>e.type==='tool/result'&&e.data.message.toolCallId===rejection.callId);
  assert.equal(rejectionResult.data.message.isError,false,messageText(rejectionResult.data.message));
  assert.equal(rejectionResult.data.meta.codebuddyDelivery.verdict,'needs_work');
  let board=(await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state;
  assert.equal(board.tasks[0].status,'pending');assert.equal(board.tasks[0].revision,5);
  assert.notEqual(board.tasks[0].acceptanceCurrent,true);
  await f.restart();
  board=(await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state;
  assert.equal(board.tasks[0].status,'pending');
  const repaired=f.plan([
    {name:'read',arguments:{file_path:'cli.mjs'}},
    {name:'write',arguments:{file_path:'cli.mjs',content:'process.stderr.write(JSON.stringify({error:"Missing arguments"})+"\\n");process.exitCode=2;'}},
    {name:'team_task_submit',arguments:{task_id:'task-1',expected_revision:6,artifacts:['cli.mjs'],summary:'JSON errors repaired'}},
  ]);
  await f.prompt(group.sessionId,f.plan([{name:'subagent',arguments:{member:'author',task_id:'task-1',prompt:repaired,teamSize:3}}]));
  await f.prompt(group.sessionId,f.plan([checkContract,verifyTask('task-1',7,'Rechecked repaired CLI')]));
  const contractCall=await last(group.rootId,shell);
  const contractResult=(await f.native.history(group.rootId)).events.find(e=>e.type==='tool/result'&&e.data.message.toolCallId===contractCall).data.message;
  if(contractResult.isError || !messageText(contractResult).includes('"exit":0'))t.diagnostic(messageText(contractResult));
  const verifiedCall=await last(group.rootId,'team_task_verify');
  const verified=(await f.native.history(group.rootId)).events.find(e=>e.type==='tool/result'&&e.data.message.toolCallId===verifiedCall).data.message;
  assert.equal(verified.isError,false,messageText(verified));
  const omitted=await accept(7);
  assert.equal(omitted.isError,true,messageText(omitted));assert.match(messageText(omitted),/Unresolved independent reviews/);
  await f.prompt(group.sessionId,f.plan([{name:'team_task_verify',arguments:{task_id:'task-1',expected_revision:7,verdict:'passed',review:'Explicitly rechecked late rejection.',checks:[await last(group.rootId,shell)],remaining_issues:[],coverage:[{requirement:'Every invalid input emits one JSON error line',status:'passed'}],resolves:[rejection]}}]));
  assert.equal((await accept(7)).isError,false);
  assert.equal((await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state.tasks[0].acceptanceCurrent,true);
});

test('delivery counts come from current native evidence, deduplicate review sources and exclude unrelated inputs', {timeout:60000}, async t=>{
  const f=await fixture(t);
  const shell=process.platform==='win32'?'pwsh':'bash';
  const group=await workgroup(f,['reviewer'],{capabilities:'selected',tools:['read','write',shell],skills:[]});
  await f.store.update(s=>{s.toolPermissions={write:'always_allow',[shell]:'always_allow'};});
  await writeFile(join(f.root,'SPEC.md'),'An input specification, not a submitted deliverable.');
  await writeFile(join(f.root,'TASK.md'),'Original input must not inflate delivery counts.');
  const reviewer=f.plan([
    {name:shell,arguments:{command:process.platform==='win32'?"if ((Get-Content a.txt -Raw) -ne 'A' -or (Get-Content b.txt -Raw) -ne 'B') { throw 'wrong files' }":"test \"$(cat a.txt)\" = A && test \"$(cat b.txt)\" = B"}},
    verifyTask('task-1',3,'Both values match A and B.'),
    {name:'team_task_submit',arguments:{task_id:'task-2',expected_revision:2,artifacts:['a.txt'],summary:'Reviewed an existing artifact without another copy.'}},
  ]);
  await f.prompt(group.sessionId,f.plan([
    {name:'team_task_create',arguments:{subject:'Implementation',description:'Deliver a.txt=A and b.txt=B.'}},
    {name:'team_task_update',arguments:{task_id:'task-1',expected_revision:1,action:'claim'}},
    {name:'write',arguments:{file_path:'a.txt',content:'A'}},
    {name:'write',arguments:{file_path:'b.txt',content:'B'}},
    {name:'team_task_submit',arguments:{task_id:'task-1',expected_revision:2,artifacts:['a.txt','b.txt'],summary:'Both files submitted.'}},
    {name:'team_task_create',arguments:{subject:'Review',description:'Verify both files; reference a.txt as the review artifact.'}},
    {name:'subagent',arguments:{member:'reviewer',task_id:'task-2',prompt:reviewer,teamSize:2}},
  ]));
  const call=(name,args)=>f.native.callTool(group.rootId,name,args,{onPermission:()=>true});
  const board=async()=>{
    const result=await call('team_task_list',{});
    assert.equal(result.isError,false,messageText(result));
    return JSON.parse(messageText(result));
  };
  const submitted=await board();
  assert.deepEqual(submitted.delivery.artifactCounts,{recorded:2,current:2,independentlyAccepted:0});
  assert.ok(submitted.tasks.every(task=>task.submissionCurrent===true));
  assert.ok(submitted.tasks.every(task=>!('description' in task) && !('submission' in task)),
    'The model-facing board must not repeat full requirements or evidence for every task');
  const detail=JSON.parse(messageText(await call('team_task_get',{task_id:'task-1'})));
  assert.equal(detail.description,'Deliver a.txt=A and b.txt=B.');
  assert.equal(detail.submission.artifacts.length,2);
  const fullDetail=JSON.parse(messageText(await call('team_task_get',{task_id:'task-1',detail:'full'})));
  const writes=fullDetail.submission.receipts.filter(receipt=>receipt.kind==='write');
  assert.ok(writes.length,'Explicit full detail retains original native evidence');
  assert.deepEqual(detail.submission.successfulReceiptIndex.filter(receipt=>receipt.kind==='write').flatMap(receipt=>receipt.callIds).sort(),
    writes.map(receipt=>receipt.callId).sort(),'Default index preserves every exact write reference');
  const [child]=await f.children(group.sessionId);
  const reviewerRequests=f.requests.filter(request=>request.messages.some(message=>message.role==='user'&&messageText(message).includes(reviewer)));
  assert.ok(reviewerRequests.length,'The reviewer actually ran');
  assert.ok(reviewerRequests.every(request=>JSON.stringify(request.messages).includes('Native delivery fact summary')),
    'Review members receive host evidence without having to discover and call the task-list tool');
  const check=(await f.native.history(child.id)).events.find(e=>e.type==='tool/call'&&e.data.name==='team_task_verify');
  const accepted=await call('team_task_accept',{task_id:'task-1',expected_revision:3,review:'Both file values verified independently.',checks:[{sessionId:child.id,callId:check.data.callId}]});
  assert.equal(accepted.isError,false,messageText(accepted));
  assert.deepEqual((await board()).delivery.artifactCounts,{recorded:2,current:2,independentlyAccepted:2});
  await writeFile(join(f.root,'b.txt'),'Changed after acceptance');
  const stale=await board();
  assert.deepEqual(stale.delivery.artifactCounts,{recorded:2,current:1,independentlyAccepted:0},'Only the unchanged review submission remains current');
  assert.deepEqual(stale.delivery.tasksWithoutCurrentEvidence,['task-1']);
  await f.restart();
  const before=f.requests.length;
  await f.prompt(group.sessionId,f.plan([]));
  assert.deepEqual((await board()).delivery.artifactCounts,stale.delivery.artifactCounts);
  const context=JSON.stringify(f.requests[before].messages);
  assert.ok(context.includes('Native delivery fact summary'),'The lead receives host counts without manually recounting directory contents');
  assert.equal(await readFile(join(f.root,'SPEC.md'),'utf8'),'An input specification, not a submitted deliverable.');
});

for (const correction of [false, true]) test(`lead recovers an unowned verification script through ${correction ? 'explicit ordinary-task correction' : 'an independent review task'}`, {timeout:60000}, async t=>{
  const f=await fixture(t);
  const shell=process.platform==='win32'?'pwsh':'bash';
  const group=await workgroup(f,['worker'],{capabilities:'selected',tools:['read','write',shell],skills:[]});
  await f.store.update(s=>{s.toolPermissions={write:'always_allow',[shell]:'always_allow'};});
  const requirements='REPORT.json must report delivered=2; input specifications are not deliverables.';
  const worker=f.plan([
    {name:'write',arguments:{file_path:'REPORT.json',content:'{"delivered":4}'}},
    {name:'team_task_submit',arguments:{task_id:'task-1',expected_revision:2,artifacts:['REPORT.json'],summary:'Report submitted'}},
  ]);
  await f.prompt(group.sessionId,f.plan([
    {name:'team_task_create',arguments:{subject:'Delivery report',description:requirements}},
    {name:'subagent',arguments:{member:'worker',task_id:'task-1',prompt:worker,teamSize:2}},
  ]));
  const call=(name,args)=>f.native.callTool(group.rootId,name,args,{onPermission:()=>true});
  const script={file_path:'verify-report.cjs',content:"require('node:assert/strict').equal(JSON.parse(require('node:fs').readFileSync('REPORT.json','utf8')).delivered,2)"};
  const denied=await call('write',script);
  assert.equal(denied.isError,true);
  assert.match(messageText(denied),/team_task_review/,'An ownership rejection must expose the existing independent-review recovery route');
  await assert.rejects(readFile(join(f.root,script.file_path)),{code:'ENOENT'});
  let mistaken;
  if (correction) {
    const scoped=JSON.parse(messageText(await call('team_task_create',{subject:'Required review report',description:'Deliver required-review.md.',write_scopes:['required-review.md']})));
    const refusal=await call('team_task_review',{target:group.rootId,task_id:scoped.id,mode:'auxiliary',task_ids:['task-1'],message:'Try to omit report'});
    assert.equal(refusal.isError,true,'Declared report files cannot silently become auxiliary review');
    const created=await call('team_task_create',{subject:'Temporary independent check',description:'Use a temporary script to check the report; no report artifact is required.'});
    mistaken=JSON.parse(messageText(created));
    assert.equal(mistaken.completionMode,'artifact-acceptance','Ordinary creation must expose its real completion obligation');
    assert.equal((await call('team_task_update',{task_id:mistaken.id,expected_revision:mistaken.revision,action:'claim'})).isError,false);
    const owned=await call('team_task_review',{target:group.rootId,task_id:mistaken.id,mode:'auxiliary',task_ids:['task-1'],message:'Correct helper only'});
    assert.equal(owned.isError,true,'Conversion cannot race active ownership');
    const released=await call('team_task_update',{task_id:mistaken.id,expected_revision:mistaken.revision+1,action:'release'});
    assert.equal(released.isError,false,messageText(released));
  }
  const assigned=await call('team_task_review',{target:group.rootId,task_ids:['task-1'],
    ...(correction?{task_id:mistaken.id,mode:'auxiliary'}:{}),message:'Check the report against the source requirements with a saved script.'});
  assert.equal(assigned.isError,false,messageText(assigned));
  const review=JSON.parse(messageText(assigned)).task;
  if(!correction)assert.ok(!review.description.includes(requirements),'Do not recursively copy canonical source requirements into auxiliary tasks');
  const sourceRead=JSON.parse(messageText(await call('team_task_get',{task_id:'task-1'})));
  assert.equal(sourceRead.description,requirements,'Canonical requirements remain available at their native source');
  assert.equal(JSON.parse(messageText(assigned)).sourceEvidence[0].submissionCurrent,true);
  assert.ok(JSON.parse(messageText(assigned)).sourceEvidence[0].artifacts[0].sha256);
  assert.equal(review.completionMode,'source-acceptance');
  if(correction)assert.equal(review.id,mistaken.id,'Correction preserves the original task identity and history');
  assert.equal(JSON.parse(messageText(assigned)).messageRequired,false,'Self-review does not queue a message to the lead');
  assert.equal((await call('write',script)).isError,false,'The assigned verification task authorizes its helper without transferring implementation');
  const run=(revision)=>f.prompt(group.sessionId,f.plan([{name:shell,arguments:{command:`node ${script.file_path}`,description:'Assert the reported count matches the source contract'}},verifyTask('task-1',revision,'Assert delivered=2 against the report requirement.')]));
  await run(3);
  const history=(await f.native.history(group.rootId)).events;
  const failed=history.findLast(e=>e.type==='tool/call'&&e.data.name===shell);
  const failure=history.find(e=>e.type==='tool/result'&&e.data.message.toolCallId===failed.data.callId);
  assert.match(messageText(failure.data.message),/AssertionError/,'The verifier must execute and detect wrong data, not fail to start');
  const refused=await call('team_task_accept',{task_id:'task-1',expected_revision:3,review:'A report file exists, but its count assertion failed.',checks:[{sessionId:group.rootId,callId:failed.data.callId}]});
  assert.equal(refused.isError,true,'A real failed assertion cannot become independent acceptance');
  assert.equal((await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state.tasks.find(t=>t.id===review.id).status,'in_progress',
    'A failed source check must leave the auxiliary review unfinished');
  const waiting=JSON.parse(messageText(await call('team_task_get',{task_id:review.id})));
  assert.match(waiting.reviewSettlementPendingReason,/has not passed acceptance/,'Expose the source gate instead of suggesting another review');
  const recursive=await call('team_task_submit',{task_id:review.id,expected_revision:review.revision,artifacts:[script.file_path],summary:'Try recursive review delivery'});
  assert.equal(recursive.isError,true,'Verification helpers must not manufacture another deliverable obligation');
  const repair=f.plan([
    {name:'read',arguments:{file_path:'REPORT.json'}},
    {name:'write',arguments:{file_path:'REPORT.json',content:'{"delivered":2}'}},
    {name:'team_task_submit',arguments:{task_id:'task-1',expected_revision:3,artifacts:['REPORT.json'],summary:'Corrected count after independent check'}},
  ]);
  await f.prompt(group.sessionId,f.plan([{name:'send_message',arguments:{target:target('worker'),message:repair}}]));
  await run(4);
  const checked=(await f.native.history(group.rootId)).events.findLast(e=>e.type==='tool/call'&&e.data.name==='team_task_verify');
  const accepted=await call('team_task_accept',{task_id:'task-1',expected_revision:4,review:'The corrected current count matches the original requirement.',checks:[{sessionId:group.rootId,callId:checked.data.callId}]});
  assert.equal(accepted.isError,false,messageText(accepted));
  await f.restart();
  const state=(await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state;
  assert.equal(state.tasks.find(t=>t.id==='task-1').acceptanceCurrent,true);
  assert.equal(state.tasks.find(t=>t.id===review.id).status,'completed',
    'R23: source acceptance must settle its generated review activity without requiring a review of that review');
  assert.equal(state.tasks.find(t=>t.id===review.id).reviewSettlementCurrent,true);
  assert.equal(state.tasks.find(t=>t.id===review.id).reviewSettlementPendingReason,undefined);
  assert.equal(state.tasks.find(t=>t.id===review.id).acceptance,null,'Activity settlement is not a fabricated artifact acceptance');
  assert.equal((await f.children(group.sessionId)).length,1,'Verification reuses the lead and original author');
  const tasks=(await f.native.history(group.rootId)).events.filter(e=>e.type==='team/task');
  assert.ok(tasks.filter(e=>e.data.task.id==='task-1'&&e.data.task.ownerId).every(e=>e.data.task.ownerId!==group.rootId),'The reviewer never owns the implementation');
  await writeFile(join(f.root,'REPORT.json'),'{"delivered":200}');
  const stale=(await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state;
  assert.equal(stale.tasks.find(t=>t.id===review.id).reviewSettlementCurrent,false,'Changed sources invalidate reliance on a settled review');
  assert.equal(stale.tasks.find(t=>t.id===review.id).status,'completed','Read-only observation preserves historical native status');
});

test('workgroup file writes preserve another member output until it is read and reject stale versions', {timeout:60000}, async t=>{
  const f=await fixture(t);
  const group=await workgroup(f,['worker']);
  const file=join(f.root,'shared.css');
  const worker=f.plan([{name:'write',arguments:{file_path:file,content:'unread replacement'}}]);
  await f.prompt(group.sessionId,f.plan([
    {name:'team_task_create',arguments:{subject:'Frontend stylesheet',description:'Write the current shared stylesheet.'}},
    {name:'team_task_update',arguments:{task_id:'task-1',expected_revision:1,action:'claim'}},
    {name:'write',arguments:{file_path:file,content:'frontend implementation'}},
    {name:'team_task_create',arguments:{subject:'Check shared stylesheet',description:'Read the current stylesheet before changing it.'}},
    {name:'subagent',arguments:{member:'worker',task_id:'task-2',prompt:worker,teamSize:2}},
  ]));
  const leadHistory=(await f.native.history(group.rootId)).events;
  const leadWrite=leadHistory.find(e=>e.type==='tool/call'&&e.data.name==='write');
  const leadReceipt=leadHistory.find(e=>e.type==='tool/result'&&e.data.message.toolCallId===leadWrite?.data.callId)?.data.message;
  assert.ok(leadReceipt&&!leadReceipt.isError,JSON.stringify(leadReceipt));
  assert.equal(await readFile(file,'utf8'),'frontend implementation','An unread write must not erase the other member output');
  const [child]=await f.children(group.sessionId);
  const history=(await f.native.history(child.id)).events;
  assert.equal(history.filter(e=>e.type==='tool/result'&&e.data.message.isError).length,1);
  const recovery=f.plan([
    {name:'read',arguments:{file_path:file}},
    {name:'write',arguments:{file_path:file,content:'reviewed collaboration change'}},
  ]);
  await f.prompt(group.sessionId,f.plan([{name:'send_message',arguments:{target:target('worker'),message:recovery}}]));
  assert.equal(await readFile(file,'utf8'),'reviewed collaboration change');
  const call=(name,args)=>f.native.callTool(group.rootId,name,args,{onPermission:()=>true});
  const stale=await call('write',{file_path:file,content:'stale lead replacement'});
  assert.equal(stale.isError,true,JSON.stringify(stale));
  assert.equal(await readFile(file,'utf8'),'reviewed collaboration change');
  assert.notEqual((await call('read',{file_path:file})).isError,true);
  assert.notEqual((await call('write',{file_path:file,content:'fresh lead change'})).isError,true);
  assert.equal(await readFile(file,'utf8'),'fresh lead change');
  await f.restart();
  await f.prompt(group.sessionId,f.plan([]));
  const cold=await call('write',{file_path:file,content:'unobserved after restart'});
  assert.equal(cold.isError,true,JSON.stringify(cold));
  assert.equal(await readFile(file,'utf8'),'fresh lead change');
  const plain=join(f.root,'ordinary.txt');
  await writeFile(plain,'ordinary existing content');
  const ordinary=await f.request('session/new',{cwd:f.root,mcpServers:[]});
  await f.prompt(ordinary.sessionId,f.plan([{name:'write',arguments:{file_path:plain,content:'ordinary behavior unchanged'}}]));
  assert.equal(await readFile(plain,'utf8'),'ordinary behavior unchanged');
});

test('workgroup lead can create, inspect and accept tasks without rediscovering its workflow after each turn', {timeout:45000}, async t=>{
  const f=await fixture(t);
  const group=await workgroup(f,['worker']);
  const shell=process.platform==='win32'?'pwsh':'bash';
  const required=['create_goal','get_goal','update_goal','read','write','edit',shell,'subagent','team_task_create','team_task_list','team_task_get','team_task_update','team_task_submit','team_task_verify','team_task_accept','team_task_reassign','team_task_review','list_agents','send_message','wait_agent','inspect_agent_delivery','job_list','job_output','job_kill'];
  for(const cold of [false,true]){
    if(cold)await f.restart();
    const before=f.requests.length;
    await f.prompt(group.sessionId,f.plan([]));
    const visible=f.requests[before].tools.map(tool=>tool.function.name);
    for(const name of required)assert.ok(visible.includes(name),`${cold?'Cold':'First'} request is missing ${name}: ${visible.join(', ')}`);
    assert.deepEqual(await f.children(group.sessionId),[],'Presenting the workflow cannot dispatch work');
    assert.deepEqual((await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state.tasks,[]);
  }
  await f.restart();
  const options=f.host.sessionOptions.bind(f.host);
  f.host.sessionOptions=async(...args)=>({...await options(...args),toolFilter:{deny:['create_goal','get_goal','update_goal','team_task_accept','job_kill','write','edit',shell]},showTool:name=>name!=='team_task_reassign'});
  const before=f.requests.length;
  await f.prompt(group.sessionId,f.plan([]));
  const visible=f.requests[before].tools.map(tool=>tool.function.name);
  assert.ok(!visible.includes('team_task_accept'),'Explicit deny must override workflow presentation');
  assert.ok(!visible.includes('team_task_reassign'),'Hidden schema must stay hidden');
  assert.ok(!visible.includes('job_kill'),'Resident job controls cannot override explicit denial');
  assert.ok(visible.includes('read'));
  for(const name of ['create_goal','get_goal','update_goal','write','edit',shell])assert.ok(!visible.includes(name),'Workflow visibility cannot grant '+name);
  const call=(name,args)=>f.native.callTool(group.rootId,name,args,{onPermission:()=>true});
  const created=await call('team_task_create',{subject:'Deny boundary',description:'A live owned task must not make a denied tool invocable.'});
  assert.equal(created.isError,false,JSON.stringify(created));
  const task=JSON.parse(created.content.find(block=>block.type==='text').text);
  const claimed=await call('team_task_update',{task_id:task.id,expected_revision:task.revision,action:'claim'});
  assert.equal(claimed.isError,false,JSON.stringify(claimed));
  const denied=await f.native.callTool(group.rootId,'team_task_accept',{}, {onPermission:()=>true});
  assert.equal(denied.isError,true);
  assert.match(JSON.stringify(denied),/not found|not available|unknown tool/i,'Denied local registrations cannot execute even when the caller guesses their name');
  const writeDenied=await f.native.callTool(group.rootId,'write',{file_path:join(f.root,'forbidden.txt'),content:'not allowed'},{onPermission:()=>true});
  assert.equal(writeDenied.isError,true,'A live Team assignment cannot bypass a denied basic tool');
});

test('assigned member receives current task requirements separately from dispatch wording', {timeout:45000}, async t=>{
  let worker,goalSetup;
  const seen=[];
  const f=await fixture(t,{beforeModelResponse:async({key,body,done})=>{
    if(key===worker)seen.push(body);
    if(key===goalSetup&&done===1){
      const goal=await f.native.getGoal(group.rootId);
      await f.native.controlGoal(group.rootId,{action:'pause',goalId:goal.id,revision:goal.revision});
    }
  }});
  const group=await workgroup(f,['worker']);
  const originalObjective='ORIGINAL_GROUP_OBJECTIVE: implement SPEC.md completely, including peer coordination omitted by a delegated summary.';
  goalSetup=f.plan([{name:'create_goal',arguments:{objective:originalObjective,max_goal_rounds:1}}]);
  await f.prompt(group.sessionId,goalSetup);
  assert.equal((await f.native.getGoal(group.rootId)).objective,originalObjective);
  worker=f.plan([]);
  const requirement='SOURCE_CONTRACT_REQUIRED_FIELD: a missing field is invalid; never infer a default.';
  await f.prompt(group.sessionId,f.plan([
    {name:'team_task_create',arguments:{subject:'Preserve recorded requirements',description:requirement}},
    {name:'subagent',arguments:{member:'worker',task_id:'task-1',prompt:worker+' A missing field may default to zero.',teamSize:2}},
  ]));
  assert.ok(seen.length,'The assigned member must actually request its model');
  const initial=JSON.stringify(seen[0].messages);
  assert.ok(initial.includes(requirement),'Native task requirements must reach the member independently of the lead\'s paraphrase: '+JSON.stringify(seen[0].messages.filter(message=>messageText(message).includes('Current native Team task records'))));
  assert.ok(initial.includes('A missing field may default to zero.'),'Keep the conflicting dispatch as evidence instead of silently rewriting it');
  assert.ok(initial.includes(originalObjective),'The member must receive the original native group objective independently of the delegated task summary');
  const task=(await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state.tasks[0];
  const history=(await f.native.history(group.rootId)).events;
  const creation=history.find(e=>e.type==='tool/call'&&e.data.name==='team_task_create');
  const created=JSON.parse(messageText(history.find(e=>e.type==='tool/result'&&e.data.message.toolCallId===creation.data.callId).data.message));
  assert.equal(Object.hasOwn(created,'description'),false,'Mutation receipts must not echo the full task requirements each time');
  assert.equal(task.description,requirement,'The canonical task keeps the entire requirement');
  const get=()=>f.native.callTool(group.rootId,'team_task_get',{task_id:task.id},{onPermission:()=>true});
  assert.equal(JSON.parse(messageText(await get())).description,requirement,'The lead can explicitly reread the complete requirement');
  const updated='CURRENT_CONTRACT_REQUIRED_FIELD: reject the missing field and preserve existing output.';
  const edited=await f.native.callTool(group.rootId,'team_task_update',{
    task_id:task.id,expected_revision:task.revision,action:'edit',description:updated,
  },{onPermission:()=>true});
  assert.equal(edited.isError,false,JSON.stringify(edited));
  assert.equal(Object.hasOwn(JSON.parse(messageText(edited)),'description'),false);
  const revisedObjective='REVISED_GROUP_OBJECTIVE: retain the full referenced specification and add a persistence restart check.';
  const goal=await f.native.getGoal(group.rootId);
  await f.native.controlGoal(group.rootId,{action:'edit',goalId:goal.id,revision:goal.revision,objective:revisedObjective});
  await f.restart();
  seen.length=0;
  await f.prompt(group.sessionId,f.plan([{name:'send_message',arguments:{target:target('worker'),message:worker}}]));
  assert.ok(seen.length,'The same member must resume after cold loading');
  const current=messageText(seen[0].messages.findLast(message=>messageText(message).includes('Current native Team task records'))??{content:[]});
  assert.ok(current.includes(updated),'Cold resume must project the current native task revision');
  assert.ok(!current.includes(requirement),'The current task projection cannot retain a superseded description');
  assert.ok(current.includes(revisedObjective),'Cold resume must read the current root goal, not a saved dispatch copy');
  assert.ok(!current.includes(originalObjective),'Superseded objectives cannot remain in the current projection');
  assert.equal((await f.children(group.sessionId)).length,1);
  assert.equal(JSON.parse(messageText(await get())).description,updated,'Cold recovery must preserve full edited requirements for explicit reads');
  const latest=(await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state.tasks[0];
  const transferred=await f.native.callTool(group.rootId,'team_task_reassign',{
    task_id:latest.id,expected_revision:latest.revision,target:group.rootId,reason:'The lead takes the remaining work; the previous owner may only consult.',
  },{onPermission:()=>true});
  assert.equal(transferred.isError,false,JSON.stringify(transferred));
  assert.equal(Object.hasOwn(JSON.parse(messageText(transferred)),'description'),false);
  const currentGoal=await f.native.getGoal(group.rootId);
  await f.native.controlGoal(group.rootId,{action:'clear',goalId:currentGoal.id,revision:currentGoal.revision});
  seen.length=0;
  await f.prompt(group.sessionId,f.plan([{name:'send_message',arguments:{target:target('worker'),message:worker}}]));
  const afterTransfer=messageText(seen[0]?.messages.findLast(message=>messageText(message).includes('Current native Team task records'))??{content:[]});
  assert.ok(afterTransfer,'The resumed member still gets an explicit current assignment projection');
  assert.ok(!afterTransfer.includes(updated),'A previous owner must not receive the transferred task as its current assignment');
  assert.ok(!afterTransfer.includes(revisedObjective),'A cleared root goal cannot be resurrected from member history');
});

test('lead automatically sees native member failures separately from success claims, including cold resume', {timeout:60000}, async t=>{
  let main;
  const parentRequests=[];
  const f=await fixture(t,{beforeModelResponse:({key,body})=>{if(key===main)parentRequests.push(body);}});
  const group=await workgroup(f,['worker']);
  const shell=process.platform==='win32'?'pwsh':'bash';
  const worker=f.plan([
    {name:shell,arguments:{command:process.platform==='win32'?"Write-Output 'OBSERVED_CHECK_FAILED'; exit 7":"printf 'OBSERVED_CHECK_FAILED\\n'; exit 7"}},
    {name:'send_message',arguments:{target:'lead',message:'MEMBER_CLAIM: all checks passed.'}},
  ]);
  main=f.plan([
    {name:'team_task_create',arguments:{subject:'Check actual results',description:'A failed command must not be presented as a successful check.'}},
    {name:'subagent',arguments:{member:'worker',task_id:'task-1',prompt:worker,teamSize:2}},
  ]);
  await f.prompt(group.sessionId,main);
  const [child]=await f.children(group.sessionId);
  const receipt=(await f.native.history(child.id)).events.find(event=>event.type==='tool/call'&&event.data.name===shell);
  assert.ok(receipt,'The assigned member must execute a real command');
  const projected=()=>parentRequests.flatMap(body=>body.messages.map(messageText)).filter(text=>text.includes('Native child execution facts at this step boundary'));
  const noDuplicateProjection=()=>assert.ok(parentRequests.every(body=>!JSON.stringify(body.messages).includes('codebuddy:team-execution-observations')),
    'Reuse the existing child execution projection without adding another workgroup receipt snapshot');
  assert.ok(projected().some(text=>text.includes(receipt.data.callId)&&text.includes('"exit":7')),
    'The lead must receive the failed native exit without an explicit inspection call');
  assert.ok(parentRequests.some(body=>JSON.stringify(body.messages).includes('MEMBER_CLAIM: all checks passed.')),
    'Preserve the contradictory member claim as a claim, not a replacement for the native result');
  assert.equal((await f.native.history(group.rootId)).events.filter(event=>event.type==='tool/call'&&event.data.name==='inspect_agent_delivery').length,0);
  noDuplicateProjection();
  await f.restart();
  parentRequests.length=0;
  main=f.plan([]);
  await f.prompt(group.sessionId,main);
  assert.ok(projected().some(text=>text.includes(receipt.data.callId)&&text.includes('"exit":7')),
    'Cold resume must derive observations from persisted member journals');
  noDuplicateProjection();
  const task=(await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state.tasks[0];
  assert.equal(task.acceptance,null,'Observing a member must never accept its task');
  assert.equal(task.status,'in_progress');
});

for(const disconnectLead of [false,true]) test(`workgroup closes the native goal after implementation, review and lead report all pass independent checks${disconnectLead?' after exhausted connection retries':''}`, {timeout:120000}, async t=>{
  let main, worker, reviewer, recheck, group, reviewerId,finalReviewPlan;
  let disconnected=0;
  let revokeCompletedCommand=false;
  const submitted=Promise.withResolvers(),reviewed=Promise.withResolvers(),reportChecked=Promise.withResolvers(),finalReviewed=Promise.withResolvers();
  const shell=process.platform==='win32'?'pwsh':'bash';
  const check=(file,content)=>({name:shell,arguments:{command:process.platform==='win32'
    ? `if ((Get-Content -LiteralPath '${file}' -Raw) -ne '${content}') { throw 'Mismatch' }`
    : `test "$(cat '${file}')" = '${content}'`}});
  const submit=(task,artifact)=>({name:'team_task_submit',arguments:{task_id:task,expected_revision:2,artifacts:[artifact],summary:'Current artifact ready'}});
  const accept=(task)=>({name:'team_task_accept',arguments:{task_id:task,expected_revision:3,review:'Checked exact current file contents with an independent native command',checks:[]}});
  const receipt=async(id,index=-1)=>({sessionId:id,callId:(await f.native.history(id)).events.filter(e=>e.type==='tool/call'&&e.data.name==='team_task_verify').at(index).data.callId});
  const f=await fixture(t,{onToolStart:async call=>{
    if(revokeCompletedCommand&&call.roleMember&&call.name===shell){
      revokeCompletedCommand=false;
      await f.store.update(state=>{state.toolPermissions[shell]='never_allow';},['toolPermissions']);
    }
  },beforeModelResponse:async({key,done,response})=>{
    if(key===worker&&done===2)submitted.resolve();
    if(key===reviewer&&done===4)reviewed.resolve();
    if(key===recheck&&done===4)reportChecked.resolve();
    if(key===finalReviewPlan&&done===2)finalReviewed.resolve();
    if(key!==main)return;
    if(disconnectLead&&done===12&&disconnected<6){disconnected++;response.destroy();return;}
    if(done===6)await submitted.promise;
    if(done===8){
      await reviewed.promise;
      reviewerId=(await f.children(group.sessionId)).find(c=>agentMemberBinding(f.store,c.id).slotId==='reviewer').id;
    }
    if(done===10)f.plans.get(main)[10].arguments.checks=[await receipt(reviewerId)];
    if(done===11)f.plans.get(main)[11].arguments.checks=[await receipt(group.rootId)];
    if(done===16){await reportChecked.promise;f.plans.get(main)[16].arguments.checks=[await receipt(reviewerId)];}
    if(done===19)f.plans.get(main)[19].arguments.checks=[await receipt(group.rootId)];
    if(done===20){
      const goal=await f.native.getGoal(group.rootId);
      Object.assign(f.plans.get(finalReviewPlan)[1].arguments,{goal_id:goal.id,expected_revision:goal.revision});
    }
    if(done===21){
      await finalReviewed.promise;
      for(let attempts=0;attempts<100;attempts++){
        const state=(await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state;
        if(state.members.filter(m=>m.role!=='lead').every(m=>!['running','provisioning'].includes(m.status)))break;
        await delay(20);
      }
      const goal=await f.native.getGoal(group.rootId);
      Object.assign(f.plans.get(main)[22].arguments,{goal_id:goal.id,revision:goal.revision});
    }
  }});
  group=await workgroup(f,['worker','reviewer']);
  worker=f.plan([
    {name:'write',arguments:{file_path:'source.txt',content:'SOURCE'}},submit('task-1','source.txt'),
  ]);
  reviewer=f.plan([
    check('source.txt','SOURCE'),
    {name:'write',arguments:{file_path:'REVIEW.md',content:'SOURCE checked'}},submit('task-3','REVIEW.md'),verifyTask('task-1',3,'SOURCE has the required exact value.'),
  ]);
  recheck=f.plan([
    check('REPORT.md','Delivered and checked SOURCE'),
    {name:'write',arguments:{file_path:'report-check.txt',content:'REPORT checked'}},submit('task-4','report-check.txt'),verifyTask('task-2',3,'REPORT matches the checked source.'),
  ]);
  finalReviewPlan=f.plan([
    {name:'read',arguments:{file_path:'REPORT.md'}},
    {name:'team_goal_verify',arguments:{goal_id:'pending',expected_revision:1,requirements:[],verdict:'passed',
      review:'Final report agrees with the source, reviewer artifact and existing independent checks. No test rerun needed for unchanged files.',
      remaining_issues:[],coverage:[{requirement:'Source, independent review and accurate final report all delivered',status:'passed'}]}},
  ]);
  main=f.plan([
    {name:'create_goal',arguments:{objective:'Deliver source, independent review and verified lead report.',max_goal_rounds:2}},
    {name:'team_task_create',arguments:{subject:'Source',description:'source.txt must contain SOURCE'}},
    {name:'team_task_create',arguments:{subject:'Lead delivery',description:'Verify review and deliver REPORT.md'}},
    {name:'team_task_update',arguments:{task_id:'task-2',expected_revision:1,action:'claim'}},
    {name:'subagent',arguments:{member:'worker',task_id:'task-1',prompt:worker,teamSize:3}},
    {name:'team_task_list',arguments:{}},
    {name:'team_task_create',arguments:{subject:'Source review report',description:'Deliver REVIEW.md reporting the independently checked SOURCE value.'}},
    {name:'subagent',arguments:{member:'reviewer',task_id:'task-3',review_tasks:['task-1'],prompt:reviewer,teamSize:3}},
    check('REVIEW.md','SOURCE checked'),
    verifyTask('task-3',3,'Review reports the actual source value.'),accept('task-1'),accept('task-3'),
    {name:'write',arguments:{file_path:'REPORT.md',content:'Delivered and checked SOURCE'}},submit('task-2','REPORT.md'),
    {name:'team_task_create',arguments:{subject:'Report verification artifact',description:'Deliver report-check.txt with REPORT checked after verifying REPORT.md.'}},
    {name:'team_task_review',arguments:{target:'reviewer',task_id:'task-4',task_ids:['task-2'],message:recheck}},
    accept('task-2'),
    check('report-check.txt','REPORT checked'),
    verifyTask('task-4',3,'Report check result matches the required value.'),accept('task-4'),
    {name:'send_message',arguments:{target:'reviewer',message:finalReviewPlan}},
    {name:'team_task_list',arguments:{}},
    {name:'update_goal',arguments:{goal_id:'pending',revision:1,action:'complete'}},
  ]);
  await f.prompt(group.sessionId,main);
  assert.equal((await f.native.getGoal(group.rootId)).phase,'complete');
  const finalContexts=(await f.native.history(group.rootId)).events
    .filter(e=>e.type==='user/message'&&e.data.source?.kind==='runtime-context')
    .flatMap(e=>e.data.source.sections??[]).filter(s=>s.name==='codebuddy:assigned-team-tasks');
  const readyContext=finalContexts.find(s=>s.text.includes('"finalReview":{"current":true'));
  const initialContext=finalContexts[0];
  assert.match(initialContext.text,/Current native Team root goal.*\nnull/,
    'A fresh workgroup must expose the missing native goal instead of asking for an impossible final review');
  assert.match(initialContext.text,/create_goal/);
  assert.doesNotMatch(initialContext.text,/record team_goal_verify against the current root goal/);
  const activeContext=finalContexts.find(s=>s.text.includes('Deliver source, independent review and verified lead report.'));
  assert.ok(activeContext,'The lead must see the native objective after initialization');
  assert.doesNotMatch(activeContext.text,/No native goal is recorded/,
    'Initialization guidance must disappear once the native owner records the goal');
  assert.ok(readyContext,'A valid final review must reach the lead before native completion');
  assert.match(readyContext.text,/do not dispatch another review/);
  assert.doesNotMatch(readyContext.text,/ask one existing non-lead member via send_message/);
  if(disconnectLead){
    const history=(await f.native.history(group.rootId)).events;
    const recoveries=history.filter(e=>e.type==='plugin:codebuddy/goal-connection-recovery');
    assert.equal(disconnected,6,'Exhaust the native five-retry chain before restoring the endpoint');
    assert.equal(recoveries.length,1,'One durable recovery must add one attempt, without resetting native retries');
    assert.equal(recoveries[0].data.delayMs,30000);
    assert.equal(history.filter(e=>e.type==='llm/retry').length,5);
    assert.equal(history.filter(e=>e.type==='user/message'&&e.data.source.kind==='user').length,1);
    assert.equal(history.filter(e=>e.type==='tool/call'&&e.data.name==='write').length,1,'The lead report write must run only once');
    assert.equal(history.filter(e=>e.type==='turn/end'&&e.data.reason.kind==='error').length,0,'Recover before native turn failure cancels the team');
  }
  const state=(await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state;
  assert.equal(state.tasks.length,4);
  assert.ok(state.tasks.every(task=>task.status==='completed'&&task.acceptanceCurrent));
  assert.equal((await f.children(group.sessionId)).length,2,'Rechecking reuses the existing fixed-model reviewer');
  const completedTasks=state.tasks.map(task=>({id:task.id,revision:task.revision,status:task.status}));
  const completedRecheck=f.plan([check('REPORT.md','Delivered and checked SOURCE')]);
  await f.prompt(group.sessionId,f.plan([{name:'send_message',arguments:{target:'reviewer',message:completedRecheck}}]));
  const followupHistory=(await f.native.history(reviewerId)).events;
  const followupCall=followupHistory.findLast(e=>e.type==='tool/call'&&e.data.name===shell);
  const followupResult=followupHistory.find(e=>e.type==='tool/result'&&e.data.message.toolCallId===followupCall.data.callId);
  assert.equal(followupResult.data.message.isError,false,'A completed reviewer must be able to run an authorized follow-up check without manufacturing another task');
  assert.deepEqual((await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state.tasks.map(task=>({id:task.id,revision:task.revision,status:task.status})),completedTasks);
  for(const id of [group.rootId,...(await f.children(group.sessionId)).map(c=>c.id)]){
    const log=(await f.native.history(id)).events;
    assert.deepEqual(log.filter(e=>e.type==='tool/result'&&e.data.message.isError).map(e=>messageText(e.data.message)),[]);
    for(const call of log.filter(e=>e.type==='tool/call'&&e.data.name===shell)){
      const result=log.find(e=>e.type==='tool/result'&&e.data.message.toolCallId===call.data.callId);
      const text=messageText(result.data.message);
      const line=text.split('\n').find(line=>line.startsWith('Process receipt: '));
      assert.ok(line,'Lead and member process results must expose their actual receipt reference');
      const receipt=JSON.parse(line.slice('Process receipt: '.length));
      assert.deepEqual(receipt.reference,{sessionId:id,callId:call.data.callId});
      assert.equal(receipt.exit,0);
      assert.ok(f.requests.some(request=>request.messages.some(message=>message.role==='tool'&&messageText(message).includes(line))),
        'The exact native reference must reach the next model request, not only the saved log');
    }
  }
  await f.restart();
  assert.equal((await f.native.getGoal(group.rootId)).phase,'complete');
  if(disconnectLead)assert.equal((await f.native.history(group.rootId)).events.filter(e=>e.type==='plugin:codebuddy/goal-connection-recovery').length,1,
    'The consumed recovery reservation must survive an actual driver restart');
  const cold=(await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state;
  assert.ok(cold.tasks.every(task=>task.acceptanceCurrent));
  await f.prompt(group.sessionId,f.plan([{name:'send_message',arguments:{target:'reviewer',message:completedRecheck}}]));
  const coldHistory=(await f.native.history(reviewerId)).events;
  const coldCall=coldHistory.findLast(e=>e.type==='tool/call'&&e.data.name===shell);
  assert.equal(coldHistory.find(e=>e.type==='tool/result'&&e.data.message.toolCallId===coldCall.data.callId).data.message.isError,false,
    'Retained ownership must allow the same check after restart');
  const unownedEdit=f.plan([{name:'write',arguments:{file_path:'REPORT.md',content:'UNASSIGNED CHANGE'}}]);
  await f.prompt(group.sessionId,f.plan([{name:'send_message',arguments:{target:'reviewer',message:unownedEdit}}]));
  const editHistory=(await f.native.history(reviewerId)).events;
  const editCall=editHistory.findLast(e=>e.type==='tool/call'&&e.data.name==='write');
  const editResult=editHistory.find(e=>e.type==='tool/result'&&e.data.message.toolCallId===editCall.data.callId).data.message;
  assert.equal(editResult.isError,true);
  assert.match(messageText(editResult),/Claim an assigned ready Team task/);
  assert.equal(await readFile(join(f.root,'REPORT.md'),'utf8'),'Delivered and checked SOURCE');
  revokeCompletedCommand=true;
  await f.prompt(group.sessionId,f.plan([{name:'send_message',arguments:{target:'reviewer',message:completedRecheck}}]));
  assert.equal(revokeCompletedCommand,false,'The permission was revoked at actual member dispatch');
  const deniedHistory=(await f.native.history(reviewerId)).events;
  const deniedCall=deniedHistory.findLast(e=>e.type==='tool/call'&&e.data.name===shell);
  const deniedResult=deniedHistory.find(e=>e.type==='tool/result'&&e.data.message.toolCallId===deniedCall.data.callId).data.message;
  assert.equal(deniedResult.isError,true,'Retained task ownership must not bypass a revoked tool permission');
  assert.match(messageText(deniedResult),/permission rule changed before dispatch/);
  await f.store.update(state=>{state.toolPermissions[shell]='always_allow';},['toolPermissions']);
  const followup = async () => {
    const first = f.requests.length;
    await f.prompt(group.sessionId, f.plan([]));
    const context = messageText(f.requests[first].messages.findLast(message => messageText(message).includes('Current native Team tasks requiring lead follow-up')) ?? { content: [] });
    assert.match(context,/native goal is already complete/);
    assert.match(context,/create_goal with that follow-up objective/);
    assert.doesNotMatch(context,/record team_goal_verify against the current root goal/,
      'A completed goal must not invite a final review that the native owner rejects');
    return JSON.parse(context.split('Current native Team tasks requiring lead follow-up (JSON data):\n')[1].split('\n')[0]);
  };
  assert.deepEqual(await followup(), [], 'Cold resume must not invent follow-up for current accepted work');
  await writeFile(join(f.root, 'source.txt'), 'CHANGED SOURCE');
  await writeFile(join(f.root, 'REPORT.md'), 'CHANGED REPORT');
  await f.restart();
  const stale = await followup();
  assert.deepEqual(stale.map(task => task.id).sort(), ['task-1', 'task-2'], 'The lead must see all changed deliveries together after restart, without rediscovering them through failed actions');
  assert.ok(stale.every(task => task.status === 'completed' && task.acceptanceCurrent === false));
  assert.equal((await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state.finalReviewCurrent,false);
  assert.equal((await f.native.getGoal(group.rootId)).phase, 'complete', 'A read-only current projection must not rewrite a historical Goal');
});

test('dispatch checks readiness before activation and independent review preserves implementation ownership', {timeout:60000}, async t => {
  let main, worker, reviewer, group, reviewId;
  const submitted=Promise.withResolvers(), reviewed=Promise.withResolvers();
  const f=await fixture(t,{beforeModelResponse:async({key,done,body})=>{
    if(key===worker&&done===0){
      const state=(await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state;
      assert.equal(state.tasks.find(t=>t.id==='task-1').status,'in_progress');
    }
    if(key===worker&&done===2)submitted.resolve();
    if(key===main&&done===3){
      assert.match(messageText(body.messages.findLast(m=>m.role==='tool')),/Dependency task-1/);
      assert.equal((await f.children(group.sessionId)).length,0,'Blocked dispatch must not start a child');
    }
    if(key===main&&done===4)await submitted.promise;
    if(key===reviewer&&done===5)reviewed.resolve();
    if(key===main&&done===5){
      await reviewed.promise;
      reviewId=(await f.children(group.sessionId)).find(c=>agentMemberBinding(f.store,c.id).slotId==='reviewer').id;
      const log=(await f.native.history(reviewId)).events;
      const check=log.findLast(e=>e.type==='tool/call'&&e.data.name==='team_task_verify');
      f.plans.get(main)[5].arguments.checks=[{sessionId:reviewId,callId:check.data.callId}];
    }
    if(key===main&&done===7){
      assert.match(messageText(body.messages.findLast(m=>m.role==='tool')),/has owned implementation/);
      assert.equal((await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state.tasks.length,2);
    }
  }});
  const shell=process.platform==='win32'?'pwsh':'bash';
  group=await workgroup(f,['worker','reviewer'],{capabilities:'selected',tools:['read','write',shell],skills:[]});
  await f.store.update(s=>{s.toolPermissions={write:'always_allow',[shell]:'always_allow'};});
  worker=f.plan([
    {name:'write',arguments:{file_path:'implementation.txt',content:'independent artifact'}},
    {name:'team_task_submit',arguments:{task_id:'task-1',expected_revision:2,artifacts:['implementation.txt'],summary:'Ready'}},
  ]);
  reviewer=f.plan([
    {name:'read',arguments:{file_path:'implementation.txt'}},
    {name:shell,arguments:{description:'Check the actual submitted artifact',command:process.platform==='win32'?"if ((Get-Content -LiteralPath implementation.txt -Raw) -ne 'independent artifact') { throw 'wrong artifact' }":"test \"$(cat implementation.txt)\" = 'independent artifact'"}},
    {name:'write',arguments:{file_path:'REVIEW.md',content:'Verified the original artifact with a real command.'}},
    {name:'team_task_submit',arguments:{task_id:'task-2',expected_revision:3,artifacts:['REVIEW.md'],summary:'Review submitted'}},
    verifyTask('task-1',3,'The independent artifact matches the original task.'),
  ]);
  const recheck=f.plan([
    {name:'write',arguments:{file_path:'second-review.md',content:'Existing reviewer reused without a new model or owner transfer.'}},
    {name:'team_task_get',arguments:{task_id:'task-1'}},
  ]);
  main=f.plan([
    {name:'team_task_create',arguments:{subject:'Implementation',description:'Write implementation.txt'}},
    {name:'team_task_create',arguments:{subject:'Review',description:'Write REVIEW.md after actual checks',blocked_by:['task-1']}},
    {name:'subagent',arguments:{member:'worker',task_id:'task-2',prompt:worker,teamSize:3}},
    {name:'subagent',arguments:{member:'worker',task_id:'task-1',prompt:worker,teamSize:3}},
    {name:'subagent',arguments:{member:'reviewer',task_id:'task-2',review_tasks:['task-1'],prompt:reviewer,teamSize:3}},
    {name:'team_task_accept',arguments:{task_id:'task-1',expected_revision:3,review:'Actual independent check matches the original file',checks:[]}},
    {name:'team_task_review',arguments:{target:'worker',task_ids:['task-1'],message:'Must not self-review'}},
    {name:'team_task_review',arguments:{target:'reviewer',task_ids:['task-1'],message:recheck}},
  ]);
  await f.prompt(group.sessionId,main);
  const parentLog=(await f.native.history(group.rootId)).events;
  const dispatchCalls=parentLog.filter(e=>e.type==='tool/call'&&e.data.name==='subagent');
  for(const call of dispatchCalls.slice(1)){
    const result=parentLog.find(e=>e.type==='tool/result'&&e.data.message.toolCallId===call.data.callId)?.data.message;
    assert.ok(result,'Successful dispatch must have a native tool receipt');
    assert.notEqual(result.isError,true,messageText(result));
    assert.match(messageText(result),/started subagent/);
    assert.match(messageText(result),/Assigned native task task-[12]/);
  }
  const state=(await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state;
  const implementation=state.tasks.find(t=>t.id==='task-1'),review=state.tasks.find(t=>t.id==='task-2');
  assert.equal(implementation.status,'completed');
  assert.equal(implementation.acceptanceCurrent,true);
  const taskHistory=(await f.native.history(group.rootId)).events.filter(e=>e.type==='team/task');
  assert.ok(taskHistory.filter(e=>e.data.task.id==='task-1').every(e=>e.data.task.ownerId!==reviewId));
  assert.equal(taskHistory.findLast(e=>e.data.task.id==='task-2').data.task.ownerId,reviewId);
  assert.deepEqual(review.blockedBy,[]);
  assert.equal((await f.children(group.sessionId)).length,2);
  assert.equal(await readFile(join(f.root,'second-review.md'),'utf8'),'Existing reviewer reused without a new model or owner transfer.');
  for(const child of await f.children(group.sessionId)){
    const log=(await f.native.history(child.id)).events;
    assert.deepEqual(log.filter(e=>e.type==='tool/result'&&e.data.message.isError).map(e=>messageText(e.data.message)),[]);
  }
  await f.restart();
  const restored=(await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state;
  assert.equal(restored.tasks.find(t=>t.id==='task-1').acceptanceCurrent,true);
});

for (const cold of [false,true]) test(`dispatch reuses a saved member for ready and already-owned work (${cold?'cold':'live'})`, {timeout:60000}, async t=>{
  const f=await fixture(t);
  const group=await workgroup(f,['worker','other']);
  const first=f.plan([{name:'write',arguments:{file_path:'first.txt',content:'Original identity'}}]);
  await f.prompt(group.sessionId,f.plan([
    {name:'team_task_create',arguments:{subject:'First task',description:'Write first.txt and await follow-up verification.'}},
    {name:'subagent',arguments:{member:'worker',task_id:'task-1',prompt:first,teamSize:2}},
  ]));
  const [original]=await f.children(group.sessionId);
  const binding=agentMemberBinding(f.store,original.id);
  if(cold)await f.restart();
  const second=f.plan([{name:'write',arguments:{file_path:'second.txt',content:'Same member, new task'}}]);
  const forbidden=f.plan([{name:'write',arguments:{file_path:'extra-member.txt',content:'Must not execute'}}]);
  await f.prompt(group.sessionId,f.plan([
    {name:'team_task_create',arguments:{subject:'Second task',description:'Write second.txt with the existing member.'}},
    {name:'subagent',arguments:{member:'worker',task_id:'task-2',prompt:second,teamSize:2}},
    {name:'subagent',arguments:{member:'other',prompt:forbidden,teamSize:2}},
  ]));
  assert.equal(await readFile(join(f.root,'second.txt'),'utf8'),'Same member, new task');
  assert.deepEqual((await f.children(group.sessionId)).map(child=>child.id),[original.id]);
  await assert.rejects(readFile(join(f.root,'extra-member.txt')), {code:'ENOENT'});
  const before=(await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state.tasks.find(task=>task.id==='task-1');
  const finish=f.plan([{name:'team_task_submit',arguments:{task_id:'task-1',expected_revision:before.revision,artifacts:['first.txt'],summary:'Original work preserved and submitted.'}}]);
  await f.prompt(group.sessionId,f.plan([{name:'subagent',arguments:{member:'worker',task_id:'task-1',prompt:finish,teamSize:2}}]));
  const after=(await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state.tasks.find(task=>task.id==='task-1');
  assert.equal(after.revision,before.revision+1,'Continuing existing ownership must not add a reassignment revision');
  assert.equal(after.submission.ownerId,original.id);
  assert.deepEqual(after.independentReviewers,[{sessionId:group.rootId,name:'lead'}],
    'The actual lead can verify a member-owned task; its implementation owner is excluded');
  await f.prompt(group.sessionId,f.plan([]));
  const taskContext=f.requests.at(-1).messages.map(messageText).findLast(text=>text.includes('Current native Team tasks requiring lead follow-up'));
  assert.ok(taskContext,'The lead must see unresolved member work after continuation');
  assert.ok(taskContext.includes('"submitted":true')&&taskContext.includes(group.rootId),
    'The same native task projection exposes submission and eligible verification identities without another ledger');
  assert.deepEqual(agentMemberBinding(f.store,original.id),binding,'Continuation keeps the creation-time model and capability binding');
  const log=(await f.native.history(group.rootId)).events;
  const errors=log.filter(event=>event.type==='tool/result'&&event.data.message.isError).map(event=>messageText(event.data.message));
  assert.equal(errors.length,1,JSON.stringify(errors));
  assert.match(errors[0],/TEAM_SIZE_LIMIT/);
  assert.ok(log.some(event=>event.type==='tool/result'&&messageText(event.data.message).includes('Continued existing subagent')));
  const memberRequests=f.requests.filter(body=>body.messages.some(message=>message.role==='user'&&[first,second,finish].some(key=>messageText(message).includes(key))));
  assert.ok(memberRequests.length>=3);
  assert.ok(memberRequests.every(body=>body.model==='member-model'));
});

test('one response dispatches two tasks to one saved member within the cumulative team cap', {timeout:60000}, async t=>{
  const f=await fixture(t);
  const group=await workgroup(f,['worker']);
  // Keep provider preparation asynchronous. The budget test separately covers
  // queued admission; this integration checks real native task and member identity.
  const options=f.host.sessionOptions.bind(f.host);
  let preparations=0;
  f.host.sessionOptions=async(...args)=>{
    const current=await options(...args),source=current.agentMemberSource;
    return {...current,agentMemberSource:{...source,resolveModel:async(...input)=>{
      preparations++;await delay(100);return source.resolveModel(...input);
    }}};
  };
  await f.prompt(group.sessionId,f.plan([
    {name:'team_task_create',arguments:{subject:'First work',description:'First assignment to the same saved member.'}},
    {name:'team_task_create',arguments:{subject:'Second work',description:'Second assignment to the same saved member.'}},
    ['task-1','task-2'].map(task_id=>({name:'subagent',arguments:{
      member:'worker',task_id,prompt:f.plan([]),teamSize:2,
    }})),
  ]));
  const events=(await f.native.history(group.rootId)).events;
  const calls=events.filter(event=>event.type==='tool/call'&&event.data.name==='subagent');
  assert.ok(preparations>=2,'Both dispatches must exercise model preparation');
  assert.equal(calls.length,2);
  const results=calls.map(call=>events.find(event=>event.type==='tool/result'&&event.data.message.toolCallId===call.data.callId).data.message);
  assert.deepEqual(results.map(result=>result.isError),[false,false],JSON.stringify(results));
  const children=await f.children(group.sessionId);
  assert.equal(children.length,1,'Concurrent dispatches must not create a second participant');
  const state=(await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state;
  assert.ok(state.tasks.every(task=>task.ownerName===target('worker')&&task.status==='in_progress'),JSON.stringify(state.tasks));
  assert.ok(f.requests.filter(request=>request.model==='member-model').length>0);
});

test('dispatch to an active member preserves committed work and its native turn', {timeout:60000}, async t=>{
  let main,first;
  const ready=Promise.withResolvers(),release=Promise.withResolvers();
  t.after(()=>release.resolve());
  const f=await fixture(t,{beforeModelResponse:async({key,done})=>{
    if(key===first&&done===1){ready.resolve();await release.promise;}
    if(key===main&&done===2){await ready.promise;setTimeout(()=>release.resolve(),200);}
  }});
  const group=await workgroup(f,['worker']);
  first=f.plan([{name:'write',arguments:{file_path:'committed.txt',content:'Do not replay'}}]);
  const next=f.plan([{name:'write',arguments:{file_path:'continued.txt',content:'Native continuation'}}]);
  main=f.plan([
    {name:'team_task_create',arguments:{subject:'Live continuation',description:'Preserve the first file and write the follow-up file.'}},
    {name:'subagent',arguments:{member:'worker',task_id:'task-1',prompt:first,teamSize:2}},
    {name:'subagent',arguments:{member:'worker',task_id:'task-1',prompt:next,teamSize:2}},
  ]);
  await f.prompt(group.sessionId,main);
  const children=await f.children(group.sessionId);assert.equal(children.length,1);
  const events=(await f.native.history(children[0].id)).events;
  assert.equal(events.filter(event=>event.type==='tool/call'&&event.data.name==='write').length,2,'Previously committed writes must not be replayed');
  assert.equal(events.filter(event=>event.type==='turn/end'&&event.data.reason.kind==='aborted').length,0,'Native inbox continuation must not interrupt the member turn');
  assert.equal(await readFile(join(f.root,'committed.txt'),'utf8'),'Do not replay');
  assert.equal(await readFile(join(f.root,'continued.txt'),'utf8'),'Native continuation');
  assert.equal((await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state.tasks[0].revision,2);
});

test('existing-member dispatch cannot steal work or independently review its own implementation', {timeout:60000}, async t=>{
  const f=await fixture(t);
  const group=await workgroup(f,['worker']);
  const worker=f.plan([
    {name:'write',arguments:{file_path:'owned.txt',content:'Owned implementation'}},
    {name:'team_task_submit',arguments:{task_id:'task-1',expected_revision:2,artifacts:['owned.txt'],summary:'Ready'}},
  ]);
  await f.prompt(group.sessionId,f.plan([
    {name:'team_task_create',arguments:{subject:'Implementation',description:'Write owned.txt'}},
    {name:'subagent',arguments:{member:'worker',task_id:'task-1',prompt:worker,teamSize:2}},
    {name:'team_task_create',arguments:{subject:'Lead work',description:'The lead owns this work'}},
    {name:'team_task_update',arguments:{task_id:'task-2',expected_revision:1,action:'claim'}},
  ]));
  const before=(await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state.tasks;
  const rejected=f.plan([]),requestCount=f.requests.length;
  await f.prompt(group.sessionId,f.plan([
    {name:'subagent',arguments:{member:'worker',task_id:'task-2',prompt:rejected}},
    {name:'subagent',arguments:{member:'worker',review_tasks:['task-1'],prompt:rejected}},
  ]));
  assert.deepEqual((await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state.tasks,before);
  assert.equal(f.requests.slice(requestCount).filter(body=>body.messages.some(message=>message.role==='user'&&messageText(message).includes(rejected))).length,0,'Rejected dispatch must not start another member turn');
  const errors=(await f.native.history(group.rootId)).events.filter(event=>event.type==='tool/result'&&event.data.message.isError).map(event=>messageText(event.data.message));
  assert.equal(errors.length,2,JSON.stringify(errors));
  assert.match(errors[0],/unowned pending task/);
  assert.match(errors[1],/has owned implementation/);
});

test('a competing claim during member creation prevents its first model request', {timeout:60000}, async t=>{
  let main, contender, worker, group;
  const binding=Promise.withResolvers(), claimed=Promise.withResolvers();
  const f=await fixture(t,{beforeModelResponse:async({key,done})=>{
    if(key===contender&&done===0)await binding.promise;
    if(key===contender&&done===1)claimed.resolve();
  }});
  group=await workgroup(f,['contender','worker']);
  const update=f.store.update.bind(f.store);
  let raced=false;
  f.store.update=async(...args)=>{
    const result=await update(...args);
    if(!raced&&args[1]?.includes('agentMembers')&&Object.values(f.store.read(['agentMembers']).agentMembers??{}).some(b=>b.slotId==='worker')){
      raced=true;binding.resolve();await claimed.promise;
    }
    return result;
  };
  contender=f.plan([{name:'team_task_update',arguments:{task_id:'task-1',expected_revision:1,action:'claim'}}]);
  worker=f.plan([{name:'write',arguments:{file_path:'must-not-exist.txt',content:'invalid startup'}}]);
  main=f.plan([
    {name:'team_task_create',arguments:{subject:'Competing ownership',description:'Only its actual owner may start'}},
    {name:'subagent',arguments:{member:'contender',prompt:contender,teamSize:3}},
    {name:'subagent',arguments:{member:'worker',task_id:'task-1',prompt:worker,teamSize:3}},
  ]);
  await f.prompt(group.sessionId,main);
  assert.equal(raced,true);
  assert.equal(f.requests.filter(b=>b.messages.some(m=>m.role==='user'&&messageText(m).includes(worker))).length,0);
  await assert.rejects(readFile(join(f.root,'must-not-exist.txt')), {code:'ENOENT'});
  const log=(await f.native.history(group.rootId)).events;
  assert.ok(log.some(e=>e.type==='tool/result'&&e.data.message.isError&&/stale team task/.test(messageText(e.data.message))));
  const task=log.findLast(e=>e.type==='team/task').data.task;
  const owner=agentMemberBinding(f.store,task.ownerId);
  assert.equal(owner.slotId,'contender');
  assert.equal(log.filter(e=>e.type==='team/task').length,2,'Rejected startup cannot claim or rewrite the competing task');
  assert.ok(log.some(e=>e.type==='team/member'&&e.data.member.name===target('worker')&&e.data.member.phase==='failed'));
  await f.restart();
  const state=(await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state;
  assert.equal(state.tasks[0].ownerName,target('contender'));
});

test('review preparation preserves unrelated prerequisites and rejects changed submissions before mutation', {timeout:60000}, async t=>{
  const f=await fixture(t);
  const group=await workgroup(f,['worker']);
  const worker=f.plan([
    {name:'write',arguments:{file_path:'source.txt',content:'submitted source'}},
    {name:'team_task_submit',arguments:{task_id:'task-1',expected_revision:2,artifacts:['source.txt'],summary:'Ready'}},
  ]);
  await f.prompt(group.sessionId,f.plan([
    {name:'team_task_create',arguments:{subject:'Implementation',description:'source.txt'}},
    {name:'subagent',arguments:{member:'worker',task_id:'task-1',prompt:worker,teamSize:2}},
    {name:'team_task_create',arguments:{subject:'Other prerequisite',description:'Must remain enforced'}},
    {name:'team_task_create',arguments:{subject:'Review',description:'Review source after other prerequisite',blocked_by:['task-1','task-2']}},
  ]));
  const before=(await f.native.history(group.rootId)).events.filter(e=>e.type==='team/task');
  const attempt=()=>f.native.callTool(group.rootId,'team_task_review',{target:'lead',task_id:'task-3',task_ids:['task-1'],message:'Inspect source'});
  const blocked=await attempt();
  assert.equal(blocked.isError,true);
  assert.match(messageText(blocked),/Dependency task-2/);
  await writeFile(join(f.root,'source.txt'),'externally changed source');
  const stale=await attempt();
  assert.equal(stale.isError,true);
  assert.match(messageText(stale),/changed after submission/);
  assert.deepEqual((await f.native.history(group.rootId)).events.filter(e=>e.type==='team/task'),before);
});

test('Team wait does not hide already queued replies or wait for an inactive team', async () => {
  const { installTeamCollaboration } = await import('../harness/team-collaboration.mjs');
  const root={id:'lead',inbox:{nextTurn:[],nextStep:[]}};
  let waits=0;
  const members=[{id:'lead',status:'running'},{id:'worker',status:'running'}];
  const definitions=new Map();
  const runtime={on:()=>()=>{},agentTeams:{membership:()=>({root,role:'lead'}),waitForChange:async()=>{waits++;return{changed:true};}}};
  const scope={on(){},tools:{register:d=>definitions.set(d.name,d)},systemPrompt:{section(){},context(){}}};
  installTeamCollaboration(scope,runtime,root,{members:()=>members});
  const wait=()=>definitions.get('wait_agent').execute({timeout_ms:300000},{agent:root,signal:new AbortController().signal});
  await wait();
  assert.equal(waits,1,'A running teammate still uses the native activity wait');
  const reply={id:'already-delivered',content:[{type:'text',text:'Actual member result'}]};
  root.inbox.nextStep.push(reply);
  const pending=await wait();
  assert.equal(waits,1,'An already queued reply must be returned to the model before waiting for another event');
  assert.equal(pending.reason,'pending-inbox');
  assert.equal(root.inbox.nextStep[0],reply,'Waiting never consumes or discards an inbox item');
  root.inbox.nextStep=[];
  members[1].status='inactive';
  const idle=await wait();
  assert.equal(waits,1);
  assert.equal(idle.reason,'no-active-members');
  assert.notEqual(idle.complete,true,'Inactivity does not mean acceptance or goal completion');
});

test('consultation wait batches a live report with settlement but releases immediately on steering or abort', async () => {
  const { installTeamCollaboration } = await import('../harness/team-collaboration.mjs');
  const root = { id: 'lead', inbox: { nextTurn: [], nextStep: [] } };
  const worker = { id: 'worker', status: 'running' };
  const listeners = new Set(), definitions = new Map();
  const runtime = {
    on(name, fn) { assert.equal(name, 'session/event'); listeners.add(fn); return () => listeners.delete(fn); },
    goals: { get() {} }, agents: new Map([[worker.id, worker]]),
    agentTeams: { membership: () => ({ root, role: 'lead' }), listTasks: () => [] },
  };
  const scope = { on() {}, tools: { register: d => definitions.set(d.name, d) }, systemPrompt: { section() {}, context() {} } };
  installTeamCollaboration(scope, runtime, root, { members: () => [root, worker] });
  for (const kind of ['subagent-settled', 'user', 'abort']) {
    const report = { source: { kind: 'agent-message', senderSessionId: worker.id } };
    root.inbox.nextStep = [report];
    const controller = new AbortController();
    const waiting = definitions.get('wait_agent').execute({}, { agent: root, signal: controller.signal });
    assert.equal(await Promise.race([waiting, delay(10).then(() => null)]), null);
    if (kind === 'abort') {
      controller.abort();
      await assert.rejects(waiting, { name: 'AbortError' });
    } else {
      const notice = { source: { kind, senderSessionId: worker.id } };
      root.inbox.nextStep.push(notice);
      for (const fn of listeners) fn(root, { type: 'agent/inbox/spliced', data: { inserted: [notice] } });
      const result = await Promise.race([waiting, delay(150).then(() => null)]);
      assert.equal(result?.pending.nextStep, 2);
      assert.deepEqual(root.inbox.nextStep, [report, notice]);
    }
    assert.equal(listeners.size, 0);
  }
  // A status change can precede the native notice. A successful send receipt
  // is not the settlement and must not start an empty lead generation.
  root.inbox.nextStep = [];
  runtime.agentTeams.waitForChange = async () => ({ timedOut: false });
  const waiting = definitions.get('wait_agent').execute({}, { agent: root, signal: new AbortController().signal });
  assert.equal(await Promise.race([waiting, delay(10).then(() => null)]), null);
  const report = { source: { kind: 'agent-message', senderSessionId: worker.id } };
  root.inbox.nextStep.push(report);
  worker.log = [];
  for (const fn of listeners) {
    fn(root, { type: 'agent/inbox/spliced', data: { inserted: [report] } });
    fn(worker, { seq: 4, type: 'tool/result', data: { message: { isError: false } } });
  }
  assert.equal(await Promise.race([waiting, delay(10).then(() => null)]), null);
  const notice = { source: { kind: 'subagent-settled', senderSessionId: worker.id } };
  root.inbox.nextStep.push(notice);
  for (const fn of listeners) fn(root, { type: 'agent/inbox/spliced', data: { inserted: [notice] } });
  assert.equal((await waiting).pending.nextStep, 2);
  assert.equal(listeners.size, 0);
});

test('consultation wait returns adjacent settlements together and ignores idle observers', async t => {
  const { installTeamCollaboration } = await import('../harness/team-collaboration.mjs');
  const root = { id: 'lead', inbox: { nextTurn: [], nextStep: [] } };
  const listeners = new Set(), definitions = new Map();
  const runtime = {
    on(_, fn) { listeners.add(fn); return () => listeners.delete(fn); },
    goals: { get() {} },
    agentTeams: { membership: () => ({ root, role: 'lead' }), listTasks: () => [] },
  };
  const scope = { on() {}, tools: { register: d => definitions.set(d.name, d) }, systemPrompt: { section() {}, context() {} } };
  const members = [root, {id:'developer',status:'inactive'}, {id:'qa',status:'running'}, {id:'observer',status:'inactive'}];
  installTeamCollaboration(scope, runtime, root, { members: () => members });
  const notice = senderSessionId => ({ source: { kind:'subagent-settled', senderSessionId } });
  root.inbox.nextStep.push(notice('developer'));
  const waiting = definitions.get('wait_agent').execute({}, { agent: root, signal: new AbortController().signal });
  assert.equal(await Promise.race([waiting, delay(25).then(() => null)]), null);
  const last = notice('qa');
  root.inbox.nextStep.push(last);
  for (const fn of listeners) fn(root, {type:'agent/inbox/spliced', data:{inserted:[last]}});
  assert.equal((await Promise.race([waiting, delay(150).then(() => null)]))?.pending.nextStep, 2);
  assert.equal(listeners.size, 0);

  // A peer reply starts a new developer turn 0.7s into the grace period.
  // Its earlier settlement cannot stand for this turn.
  root.inbox.nextStep.pop();
  t.mock.timers.enable({apis:['setTimeout']});
  let returned = false;
  const resumed = definitions.get('wait_agent').execute({}, {agent:root,signal:new AbortController().signal})
    .then(value=>{returned=true;return value;});
  await new Promise(resolve=>setImmediate(resolve));
  t.mock.timers.tick(700);
  for (const fn of listeners) fn(members[1],{type:'turn/start'});
  t.mock.timers.tick(1801);
  root.inbox.nextStep.push(last);
  for (const fn of listeners) fn(root,{type:'agent/inbox/spliced',data:{inserted:[last]}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(returned,false);
  const final = notice('developer');
  root.inbox.nextStep.push(final);
  for (const fn of listeners) fn(root,{type:'agent/inbox/spliced',data:{inserted:[final]}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok(returned);
  assert.equal((await resumed).pending.nextStep,3);
  assert.equal(listeners.size,0);
});

test('Team wait yields to newly admitted input without consuming it or stopping members', async () => {
  const { installTeamCollaboration } = await import('../harness/team-collaboration.mjs');
  const root = { id: 'lead', inbox: { nextTurn: [], nextStep: [] } }, definitions = new Map();
  let listener, disposed = 0, settled = false, waitSignal;
  const nativeWait = Promise.withResolvers();
  const runtime = { on: (_name, handler) => { listener = handler; return () => { disposed++; }; },
    agentTeams: { membership: () => ({ root, role: 'lead' }), waitForChange: (_caller, _timeout, signal) => {
      waitSignal = signal;
      signal.addEventListener('abort', () => nativeWait.reject(signal.reason), { once: true });
      return nativeWait.promise;
    } } };
  const scope = { on() {}, tools: { register: d => definitions.set(d.name, d) }, systemPrompt: { section() {}, context() {} } };
  installTeamCollaboration(scope, runtime, root, { members: () => [{ id: 'lead', status: 'running' }, { id: 'reviewer', status: 'running' }] });
  const controller = new AbortController();
  const waiting = definitions.get('wait_agent').execute({ timeout_ms: 1800000 }, { agent: root, signal: controller.signal });
  waiting.then(() => { settled = true; });
  const message = { id: 'steering-input', source: { kind: 'user', rpcId: 'request-1' }, content: [{ type: 'text', text: 'Review the newly confirmed findings before accepting.' }] };
  listener({ id: 'other-session' }, { type: 'agent/inbox/spliced', data: { target: 'next-step', inserted: [message] } });
  listener(root, { type: 'agent/inbox/spliced', data: { target: 'next-step', inserted: [] } });
  await Promise.resolve(); await Promise.resolve();
  assert.equal(settled, false, 'Foreign input and removal-only events do not release this wait');
  root.inbox.nextStep.push(message);
  listener(root, { type: 'agent/inbox/spliced', data: { target: 'next-step', inserted: [message] } });
  const result = await Promise.race([waiting, delay(50).then(() => null)]);
  nativeWait.resolve({ changed: false, reason: 'test-cleanup' });
  await waiting;
  assert.equal(result?.reason, 'pending-inbox', 'New input must not wait for a teammate event or the 30-minute timeout');
  assert.deepEqual(result.pending, { nextTurn: 0, nextStep: 1 });
  assert.equal(root.inbox.nextStep[0], message, 'The native inbox retains input for the next model step');
  assert.equal(controller.signal.aborted, false, 'Only the activity wait is released, not execution');
  assert.equal(waitSignal.aborted, true);
  assert.equal(disposed, 1);
});

test('review waiting ignores foreign and passed receipts and disposes its native subscription', async () => {
  const { installTeamCollaboration }=await import('../harness/team-collaboration.mjs');
  const root={id:'lead',inbox:{nextTurn:[],nextStep:[]}}, definitions=new Map();
  let listener, disposed=0, settled=false;
  const nativeWait=Promise.withResolvers();
  const runtime={on:(_name,handler)=>{listener=handler;return()=>{disposed++;};},
    agentTeams:{membership:()=>({root,role:'lead'}),waitForChange:()=>nativeWait.promise}};
  const scope={on(){},tools:{register:d=>definitions.set(d.name,d)},systemPrompt:{section(){},context(){}}};
  installTeamCollaboration(scope,runtime,root,{members:()=>[{id:'lead',status:'running'},{id:'reviewer',status:'running'}]});
  const waiting=definitions.get('wait_agent').execute({timeout_ms:10000},{agent:root,signal:new AbortController().signal});
  waiting.then(()=>{settled=true;});
  const emit=(id,verdict,isError=false)=>{
    const result={type:'tool/result',seq:2,time:2,data:{message:{toolCallId:'review-call',isError,content:[]},
      meta:{codebuddyDelivery:{version:1,tool:'team_task_verify',kind:'task-verification',taskId:'task-1',revision:3,verdict}}}};
    listener({id,inheritedEventCount:0,log:[{type:'tool/call',seq:1,time:1,data:{callId:'review-call',name:'team_task_verify'}},result]},result);
  };
  emit('other-team','needs_work');
  emit('reviewer','passed');
  await Promise.resolve(); await Promise.resolve();
  assert.equal(settled,false,'Foreign rejections and successful reviews do not cause a negative-review wake');
  emit('reviewer','needs_work',true);
  const failed=await waiting;
  assert.equal(failed.reason,'member-execution-failed','A rejected verification call is a tool failure, not a committed review');
  assert.equal(failed.receipt.kind,'unavailable');
  assert.equal(disposed,1);
  nativeWait.resolve({timedOut:false});
});

test('saved member aliases resolve only within the current roster and reject ambiguous display names', async () => {
  const { resolveTeamMember } = await import('../harness/team-collaboration.mjs');
  const members = [{ id: 'lead-id', name: 'lead', role: 'lead' }, { id: 'one', name: 'native-one', slotId: 'backend', displayName: '开发' },
    { id: 'two', name: 'native-two', slotId: 'frontend', displayName: '开发' }];
  const team = { listMembers: () => members };
  assert.equal(resolveTeamMember(team, null, 'backend').id, 'one');
  assert.equal(resolveTeamMember(team, null, 'two').id, 'two');
  assert.throws(() => resolveTeamMember(team, null, '开发'), error => {
    assert.match(error.message, /ambiguous/);
    assert.match(error.message, /"id":"one"/);
    assert.match(error.message, /"id":"two"/);
    assert.doesNotMatch(error.message, /lead-id/);
    return true;
  });
  assert.throws(() => resolveTeamMember(team, null, 'outside'), error => {
    assert.match(error.message, /missing from the current roster/);
    assert.match(error.message, /lead-id/);
    assert.match(error.message, /No message was sent and no member was created/);
    return true;
  });
  assert.throws(() => resolveTeamMember(team, { id: 'lead-id' }, 'outside'), error => {
    assert.match(error.message, /subagent\(member,prompt\)/);
    assert.doesNotMatch(error.message, /send the relevant context to the existing lead/i);
    return true;
  });
  assert.equal(members.length, 3, 'Resolving an absent saved contact must not silently join or replace a member');
});

test('desktop new-conversation choice starts an explicit workgroup and rejects invalid collaboration choices', async t => {
  const f = await fixture(t);
  const role = await f.saveRole({ capabilities: 'inherit', skills: [], tools: [] });
  const ref = { id: role.id, revision: role.revision };
  const { teams: [team] } = await f.request('_codebuddy/teams/save-batch', { operationId: randomUUID(), teams: [{
    id: randomUUID(), revision: 0, name: 'Desktop workgroup', avatar: '🔬', main: { id: 'main', role: ref },
    members: [{ id: 'worker', role: ref }],
  }] });
  const create = choice => f.request('session/new', { cwd: f.root, mcpServers: [], _meta: { customAgentChoice: choice } });
  const choice = { kind: 'team', id: team.id, revision: team.revision, collaboration: 'workgroup' };
  const { sessionId } = await create(choice);
  const current = await f.request('_codebuddy/agents/current', { sessionId });
  assert.equal(current.selection.configuration.collaboration, 'workgroup');
  await assert.rejects(create({ ...choice, collaboration: 'unknown' }));
  await assert.rejects(create({ ...choice, slotId: 'worker' }));
  await assert.rejects(create({ kind: 'agent', id: role.id, revision: role.revision, collaboration: 'workgroup' }));
});

async function workgroup(f, slots, roleOptions = {}) {
  await f.store.update(s => { s.toolPermissions = { write: 'always_allow', pwsh: 'always_allow', bash: 'always_allow' }; }, ['toolPermissions']);
  const role = await f.saveRole({ capabilities: 'inherit', skills: [], tools: [], ...roleOptions });
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  const ref = { id: role.id, revision: role.revision };
  const { teams: [team] } = await f.request('_codebuddy/teams/save-batch', { operationId: randomUUID(), teams: [{
    id: randomUUID(), revision: 0, name: 'Workgroup acceptance', avatar: '🔬', main: { id: 'main', role: ref },
    members: slots.map(id => ({ id, role: ref })),
  }] });
  await f.request('_codebuddy/teams/select', { sessionId, id: team.id, revision: team.revision, expectedRevision: 0, collaboration: 'workgroup' });
  return { sessionId, rootId: f.host.driver.nativeSessionId(sessionId) };
}

for (const redirect of [false, true]) test(`selected shell roles can inspect their live server and retain native controls for their own jobs (${redirect ? 'redirected' : 'captured'})`, { timeout: 60000 }, async t => {
  let main, jobId, verificationText;
  const f = await fixture(t, { beforeModelResponse: async ({ key, done, body }) => {
    if (key !== main) return;
    if (done === 3) {
      const discovered = messageText(body.messages.findLast(m => m.role === 'tool'));
      for (const name of ['job_list', 'job_output', 'job_kill']) assert.ok(discovered.includes(name), discovered);
      assert.ok(!/"missingNames":\["/.test(discovered), discovered);
    }
    if (done === 4) {
      jobId = messageText(body.messages.findLast(m => m.role === 'tool')).match(/started background job (\S+)/)?.[1];
      assert.ok(jobId);
      f.plans.get(main)[4].arguments.job_id = jobId;
      f.plans.get(main)[7].arguments.job_id = jobId;
      f.plans.get(main)[8].arguments.job_id = jobId;
    }
    if (done === 5) {
      if (redirect) t.diagnostic(JSON.stringify({ redirectedJobObservation: messageText(body.messages.findLast(m => m.role === 'tool')) }));
      if (!redirect) {
        const ready=messageText(body.messages.findLast(m => m.role === 'tool')).match(/OWNED_READY (\d+)/);
        assert.ok(ready,'The native job stream must expose the actual service address');
        f.plans.get(main)[5].arguments.command+=' '+ready[1];
      }
      const outsider = await f.native.createSession({ cwd: f.root,
        provider: { id: 'fixture', baseUrl: 'http://127.0.0.1:1/v1', apiKey: 'fixture' }, model: 'fixture', options: {} });
      const denied = await f.native.callTool(outsider.sessionId, 'job_kill', { job_id: jobId }, { onPermission: () => false });
      assert.equal(denied.isError, true, JSON.stringify(denied));
    }
    if (done === 6) {
      verificationText=messageText(body.messages.findLast(m => m.role === 'tool'));
      if(redirect)t.diagnostic(JSON.stringify({
        beforeStopStdout:await readFile(join(f.root,'owned-stdout.log'),'utf8'),
        beforeStopStderr:await readFile(join(f.root,'owned-stderr.log'),'utf8'),
        verification:verificationText,
      }));
    }
    if (done === 7) {
      assert.match(messageText(body.messages.findLast(m => m.role === 'tool')), /running/);
    }
  } });
  const shell = process.platform === 'win32' ? 'pwsh' : 'bash';
  const group = await workgroup(f, [], { capabilities: 'selected', tools: [shell] });
  await writeFile(join(f.root,'owned-server.mjs'),`import {createServer} from 'node:http';
import {writeFileSync} from 'node:fs';
const server=createServer((_req,res)=>res.end('owned-response'));
server.listen(0,'127.0.0.1',()=>{writeFileSync('owned-port.txt',String(server.address().port));console.log('OWNED_READY '+server.address().port);});`);
  await writeFile(join(f.root,'check-owned-server.mjs'),`import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const port=process.argv[2]??readFileSync('owned-port.txt','utf8');
const response=await fetch('http://127.0.0.1:'+port,{signal:AbortSignal.timeout(10000)});
assert.equal(await response.text(),'owned-response');console.log('LIVE_SERVER_CHECKED');`);
  const nodeCommand=process.platform==='win32'?`& '${process.execPath.replaceAll("'","''")}'`:`'${process.execPath.replaceAll("'","'\\''")}'`;
  main = f.plan([
    { name: 'team_task_create', arguments: { subject: 'Owned process', description: 'Start, check and stop only the task-owned HTTP server.' } },
    { name: 'team_task_update', arguments: { task_id: 'task-1', expected_revision: 1, action: 'claim' } },
    { name: 'search_mcp_tools', arguments: { names: ['job_list', 'job_output', 'job_kill'] } },
    { name: shell, arguments: { command: `${nodeCommand} owned-server.mjs${redirect ? ' 1>owned-stdout.log 2>owned-stderr.log' : ''}`, run_in_background: true } },
    { name: 'job_output', arguments: { job_id: 'filled-from-native-receipt', wait: true, timeout_ms: 10000 } },
    { name: shell, arguments: { command: `${nodeCommand} check-owned-server.mjs` } },
    { name: 'job_list', arguments: {} },
    { name: 'job_kill', arguments: { job_id: 'filled-from-native-receipt' } },
    { name: 'job_output', arguments: { job_id: 'filled-from-native-receipt', wait: true, timeout_ms: 10000 } },
  ]);
  await f.prompt(group.sessionId, main);
  assert.match(verificationText, /LIVE_SERVER_CHECKED/);
  const history = await f.native.history(group.rootId);
  const errors = history.events.filter(e => e.type === 'tool/result' && e.data.message.isError);
  assert.deepEqual(errors.map(e => messageText(e.data.message)), []);
  const last = history.events.findLast(e => e.type === 'tool/result');
  assert.match(messageText(last.data.message), /status: killed/);
});

test('lead must take ownership before editing a submitted member artifact', { timeout: 60000 }, async t => {
  let main, worker, relay, second;
  const submitted = Promise.withResolvers();
  const relayed = Promise.withResolvers();
  const f = await fixture(t, { beforeModelResponse: async ({key, done, body}) => {
    if (key === worker && done === 3) submitted.resolve();
    if (key === main && done === 2) await submitted.promise;
    if (key === main && done === 3) {
      assert.match(messageText(body.messages.findLast(m => m.role === 'tool')), /Claim an assigned ready Team task/);
      assert.equal(await readFile(join(f.root, 'member-artifact.txt'), 'utf8'), 'original submission');
    }
    if (key === relay && done === 1) relayed.resolve();
    if (key === second && done === 1) await relayed.promise;
    if (key === second && done === 4) {
      const log=(await f.native.history(group.rootId)).events;
      const callId=log.findLast(e=>e.type==='tool/call'&&e.data.name===shell).data.callId;
      f.plans.get(second)[4].arguments.checks=[{sessionId:group.rootId,callId}];
    }
  } });
  const group = await workgroup(f, ['worker']);
  worker = f.plan([
    { name: 'team_task_update', arguments: {task_id:'task-1', expected_revision:1, action:'claim'} },
    { name: 'write', arguments: {file_path:'member-artifact.txt', content:'original submission'} },
    { name: 'team_task_submit', arguments: {task_id:'task-1', expected_revision:2, artifacts:['member-artifact.txt'], summary:'Ready for review'} },
  ]);
  main = f.plan([
    { name: 'team_task_create', arguments: {subject:'Member work', description:'Deliver member-artifact.txt'} },
    { name: 'subagent', arguments: {member:'worker', prompt:worker, teamSize:2} },
    { name: 'write', arguments: {file_path:'member-artifact.txt', content:'unowned edit must not happen'} },
    { name: 'team_task_reassign', arguments: {task_id:'task-1', expected_revision:3, target:'lead', reason:'Take over the submitted artifact for a verified repair'} },
    { name: 'read', arguments: {file_path:'member-artifact.txt'} },
    { name: 'write', arguments: {file_path:'member-artifact.txt', content:'owned repair'} },
    { name: 'team_task_submit', arguments: {task_id:'task-1', expected_revision:4, artifacts:['member-artifact.txt'], summary:'Repair submitted'} },
  ]);
  await f.prompt(group.sessionId, main);
  assert.equal(await readFile(join(f.root, 'member-artifact.txt'), 'utf8'), 'owned repair');
  const state = (await f.request('_codebuddy/teams/status', {sessionId:group.sessionId})).state;
  assert.equal(state.tasks[0].ownerName, 'lead');
  assert.equal(state.tasks[0].submission.ownerId, group.rootId);
  const transfer=await f.native.callTool(group.rootId,'team_task_reassign',{task_id:'task-1',expected_revision:5,target:target('worker'),reason:'Relay the same repaired artifacts'});
  assert.equal(transfer.isError,false,JSON.stringify(transfer));
  const shell=process.platform==='win32'?'pwsh':'bash';
  relay=f.plan([{name:'team_task_submit',arguments:{task_id:'task-1',expected_revision:6,artifacts:['member-artifact.txt'],summary:'Resubmitted unchanged repair'}}]);
  second=f.plan([
    {name:'send_message',arguments:{target:target('worker'),message:relay}},
    {name:'team_task_create',arguments:{subject:'Verification',description:'Verify the repaired artifact'}},
    {name:'team_task_update',arguments:{task_id:'task-2',expected_revision:1,action:'claim'}},
    {name:shell,arguments:{command:process.platform==='win32'
    ? "if ((Get-Content -LiteralPath 'member-artifact.txt' -Raw) -ne 'owned repair') { throw 'Wrong artifact' }; Write-Output VERIFIED"
    : "test \"$(cat member-artifact.txt)\" = 'owned repair'",description:'Check the actual repaired file'}},
    {name:'team_task_accept',arguments:{task_id:'task-1',expected_revision:7,
      review:'The original repair author checked it after another member resubmitted.',checks:[]}},
  ]);
  await f.prompt(group.sessionId,second);
  const log=(await f.native.history(group.rootId)).events;
  const rejected=log.findLast(e=>e.type==='tool/result').data.message;
  assert.equal(rejected.isError,true,'Changing the submitter must not make an earlier owner independent');
  assert.match(messageText(rejected),/independent/i);
});

for (const persistent of [false, true]) test(`workgroup provider regeneration is bounded and preserves completed effects (${persistent ? 'exhausted' : 'recovered'})`, { timeout: 30000 }, async t => {
  let main, failures = 0;
  const f = await fixture(t, { beforeModelResponse: ({ key, done, response }) => {
    if (key === main && done === 3 && (persistent || failures === 0)) {
      failures++;
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      response.end('data: ' + JSON.stringify({ error: { code: 'fixture_generation_error', message: 'Fixture model generation failed' } }) + '\n\n');
    }
  } });
  const group = await workgroup(f, ['worker']);
  main = f.plan([
    { name: 'team_task_create', arguments: { subject: 'Checkpoint', description: 'Write checkpoint.txt once.' } },
    { name: 'team_task_update', arguments: { task_id: 'task-1', expected_revision: 1, action: 'claim' } },
    { name: 'write', arguments: { file_path: 'checkpoint.txt', content: 'existing effect' } },
  ]);
  if (persistent) await assert.rejects(f.prompt(group.sessionId, main), /Fixture model generation failed/);
  else await f.prompt(group.sessionId, main);
  const history = await f.native.history(group.rootId);
  assert.equal(failures, persistent ? 2 : 1);
  assert.equal(history.events.filter(event => event.type === 'llm/retry').length, 1);
  assert.equal(history.events.filter(event => event.type === 'tool/call' && event.data.name === 'write').length, 1);
  assert.equal(await readFile(join(f.root, 'checkpoint.txt'), 'utf8'), 'existing effect');
  assert.equal(history.events.findLast(event => event.type === 'turn/end').data.reason.kind, persistent ? 'error' : 'completed');
});

test('a blocked lead receives a native tool failure and coordinates owner cleanup without bypassing the live server lease', {timeout:45000}, async t=>{
  let main,worker,jobId,blocked;
  const ready=Promise.withResolvers(),release=Promise.withResolvers(),settled=Promise.withResolvers();
  t.after(()=>{ready.resolve();release.resolve();settled.resolve();});
  const f=await fixture(t,{beforeModelResponse:async({key,done,body})=>{
    if(key===worker&&done===1){
      jobId=messageText(body.messages.findLast(message=>message.role==='tool')).match(/started background job (\S+)/)?.[1];
      assert.ok(jobId);f.plans.get(worker)[1].arguments.job_id=jobId;
        f.plans.get(worker)[2].arguments.job_id=jobId;
      ready.resolve();await release.promise;
    }
    // Cancellation is only a request. Observe terminal status before the lead retries.
    if(key===worker&&done===3){
      assert.match(messageText(body.messages.findLast(m=>m.role==='tool')), /\[status: killed[,\]]/);
      settled.resolve();
    }
    if(key===main&&done===2)await ready.promise;
    if(key===main&&done===3)blocked=body.messages.findLast(message=>message.role==='tool');
    if(key===main&&done===4){release.resolve();await settled.promise;}
  }});
  const group=await workgroup(f,['worker']);
  await writeFile(join(f.root,'held-server.mjs'),"console.log('READY');setInterval(()=>{},1000);");
  const shell=process.platform==='win32'?'pwsh':'bash';
  worker=f.plan([
    {name:shell,arguments:{command:process.platform==='win32'?`& '${process.execPath.replaceAll("'","''")}' held-server.mjs`:`'${process.execPath}' held-server.mjs`,run_in_background:true}},
    {name:'job_kill',arguments:{job_id:'pending'}},
    {name:'job_output',arguments:{job_id:'pending',wait:true,timeout_ms:10000}},
    {name:'write',arguments:{file_path:'after-release.txt',content:'Member completed after actual job settlement'}},
  ]);
  main=f.plan([
    {name:'team_task_create',arguments:{subject:'Queued member work',description:'Write after-release.txt'}},
    {name:'subagent',arguments:{member:'worker',task_id:'task-1',prompt:worker,teamSize:2}},
    {name:shell,arguments:{command:'node -e "console.log(123)"'}},
    {name:'send_message',arguments:{target:'worker',message:'Please inspect and stop your temporary preview server, then continue your assigned work.'}},
    {name:shell,arguments:{command:'node -e "console.log(456)"'}},
  ]);
  await f.prompt(group.sessionId,main);
  assert.match(messageText(blocked),/Workspace operation did not start/);
  assert.ok(messageText(blocked).includes(jobId));
  assert.equal(await readFile(join(f.root,'after-release.txt'),'utf8'),'Member completed after actual job settlement');
  const events=(await f.native.history(group.rootId)).events;
  const commands=events.filter(event=>event.type==='tool/call'&&event.data.name===shell);
  const results=commands.map(call=>events.find(event=>event.type==='tool/result'&&event.data.message.toolCallId===call.data.callId));
  assert.equal(results[0].data.message.isError,true);
  assert.equal(results[0].data.meta?.codebuddyDelivery?.kind,undefined,'The blocked command never became an execution receipt');
  assert.equal(results[1].data.meta?.codebuddyDelivery?.exit,0,messageText(results[1].data.message));
  assert.equal(events.filter(event=>event.type==='tool/call'&&event.data.name==='job_kill').length,0,'The lead must not acquire another member job controls');
  const child=(await f.children(group.sessionId))[0];
  const history=await f.native.history(child.id);
  assert.equal(history.events.filter(event=>event.type==='tool/call'&&event.data.name==='job_kill').length,1);
});

test('Team coordination releases an owned job output wait without releasing its live workspace lease', {timeout:45000}, async t=>{
  let main,worker,jobId,blocked;
  const waiting=Promise.withResolvers(),settled=Promise.withResolvers();
  t.after(()=>{waiting.resolve();settled.resolve();});
  const f=await fixture(t,{
    onToolStart:call=>{if(call.name==='job_output')waiting.resolve();},
    beforeModelResponse:async({key,done,body})=>{
      if(key===worker&&done===1){
        jobId=messageText(body.messages.findLast(m=>m.role==='tool')).match(/started background job (\S+)/)?.[1];
        assert.ok(jobId);
        f.plans.get(worker)[1].arguments.job_id=jobId;
        f.plans.get(worker)[2].arguments.job_id=jobId;
        f.plans.get(worker)[3].arguments.job_id=jobId;
      }
      if(key===worker&&done===2){
        assert.match(messageText(body.messages.findLast(m=>m.role==='tool')),/running/,'Coordination must not report completion or kill the producer');
        assert.ok(body.messages.some(m=>m.role==='user'&&messageText(m).includes('COORDINATE_OWNED_JOB')),'Native inbox is consumed by the next model step');
      }
      // Cancellation is only a request. Observe terminal status before the lead retries.
      if(key===worker&&done===4){
        assert.match(messageText(body.messages.findLast(m=>m.role==='tool')), /\[status: killed[,\]]/);
        settled.resolve();
      }
      if(key===main&&done===2){await waiting.promise;await delay(50);}
      if(key===main&&done===3)blocked=body.messages.findLast(m=>m.role==='tool');
      if(key===main&&done===4)await settled.promise;
    },
  });
  const group=await workgroup(f,['worker']);
  await writeFile(join(f.root,'producer.mjs'),"console.log('READY');setInterval(()=>{},1000);");
  const shell=process.platform==='win32'?'pwsh':'bash';
  worker=f.plan([
    {name:shell,arguments:{command:process.platform==='win32'?`& '${process.execPath.replaceAll("'","''")}' producer.mjs`:`'${process.execPath}' producer.mjs`,run_in_background:true}},
    {name:'job_output',arguments:{job_id:'pending',wait:true,timeout_ms:600000}},
    {name:'job_kill',arguments:{job_id:'pending'}},
    {name:'job_output',arguments:{job_id:'pending',wait:true,timeout_ms:10000}},
    {name:'write',arguments:{file_path:'coordinated.txt',content:'Owner explicitly stopped its producer.'}},
  ]);
  main=f.plan([
    {name:'team_task_create',arguments:{subject:'Owned producer',description:'Write coordinated.txt after own producer settles.'}},
    {name:'subagent',arguments:{member:'worker',task_id:'task-1',prompt:worker,teamSize:2}},
    {name:shell,arguments:{command:'node -e "console.log(123)"'}},
    {name:'send_message',arguments:{target:'worker',message:'COORDINATE_OWNED_JOB: inspect and stop your own temporary producer before continuing.'}},
    {name:shell,arguments:{command:'node -e "console.log(456)"'}},
  ]);
  await f.prompt(group.sessionId,main);
  assert.match(messageText(blocked),/Workspace operation did not start/);
  assert.equal(await readFile(join(f.root,'coordinated.txt'),'utf8'),'Owner explicitly stopped its producer.');
  const child=(await f.children(group.sessionId))[0];
  const history=await f.native.history(child.id);
  assert.equal(history.events.filter(e=>e.type==='tool/call'&&e.data.name==='job_kill').length,1);
  const lead=await f.native.history(group.rootId);
  assert.equal(lead.events.filter(e=>e.data.meta?.codebuddyDelivery?.tool===shell && e.data.meta.codebuddyDelivery.exit===0).length,1);
  assert.equal(history.events.filter(e=>e.type==='tool/call'&&e.data.name===shell).length,1,'The producer was not restarted on wait release');
});

test('native Team waiting wakes on member work without reserving workspace mutation access', { timeout: 30000 }, async t => {
  let main, worker;
  const release = Promise.withResolvers();
  t.after(() => release.resolve());
  const f = await fixture(t, { beforeModelResponse: async ({ key, done }) => {
    if (key === worker && done === 0) await release.promise;
    if (key === main && done === 2) setTimeout(() => release.resolve(), 100);
  } });
  const group = await workgroup(f, ['worker']);
  worker = f.plan([
    { name: 'team_task_update', arguments: { task_id: 'task-1', expected_revision: 1, action: 'claim' } },
    { name: 'write', arguments: { file_path: 'wait-result.txt', content: 'member progressed' } },
  ]);
  main = f.plan([
    { name: 'team_task_create', arguments: { subject: 'Work during wait', description: 'Write wait-result.txt' } },
    { name: 'subagent', arguments: { member: 'worker', prompt: worker, teamSize: 2 } },
    { name: 'wait_agent', arguments: { timeout_ms: 120000 } },
  ]);
  await f.prompt(group.sessionId, main);
  assert.equal(await readFile(join(f.root, 'wait-result.txt'), 'utf8'), 'member progressed');
  const history = await f.native.history(group.rootId);
  const waitCall = history.events.find(event => event.type === 'tool/call' && event.data.name === 'wait_agent');
  const result = history.events.find(event => event.type === 'tool/result' && event.data.message.toolCallId === waitCall.data.callId);
  assert.equal(result.data.message.isError, false);
  assert.match(messageText(result.data.message), /"timedOut":false/);
});

test('native Team wait delivers steering before the active teammate settles', { timeout: 30000 }, async t => {
  let main, worker, wake, sawInput = false;
  const waiting = Promise.withResolvers(), observed = Promise.withResolvers();
  t.after(() => { waiting.resolve(); observed.resolve(); });
  const f = await fixture(t, {
    onToolStart: call => { if (call.name === 'wait_agent') setTimeout(() => waiting.resolve(), 50); },
    beforeModelResponse: async ({ key, done, body }) => {
      if (key === worker && done === 0) await observed.promise;
      if (key === main && done === 3) {
        wake = messageText(body.messages.findLast(message => message.role === 'tool'));
        sawInput = body.messages.some(message => message.role === 'user' && messageText(message).includes('CHECK_NEW_FINDING_BEFORE_ACCEPTANCE'));
        observed.resolve();
      }
    },
  });
  const group = await workgroup(f, ['worker']);
  worker = f.plan([{ name: 'write', arguments: { file_path: 'preserved-member.txt', content: 'member continued' } }]);
  main = f.plan([
    { name: 'team_task_create', arguments: { subject: 'Continue member work', description: 'Write preserved-member.txt' } },
    { name: 'subagent', arguments: { member: 'worker', task_id: 'task-1', prompt: worker, teamSize: 2 } },
    { name: 'wait_agent', arguments: { timeout_ms: 1800000 } },
  ]);
  const running = f.prompt(group.sessionId, main);
  await waiting.promise;
  const active = f.host.active.get(group.sessionId);
  await f.request('_goose/unstable/session/steer', { sessionId: group.sessionId,
    expectedRunId: active?.run?.runId ?? active?.desktopControlToken,
    prompt: [{ type: 'text', text: 'CHECK_NEW_FINDING_BEFORE_ACCEPTANCE' }],
    _meta: { 'codebuddy/input-mode': 'steer', 'codeagentpro/source-message-id': 'team-wait-steering' } });
  await running;
  assert.equal(JSON.parse(wake).reason, 'pending-inbox');
  assert.equal(sawInput, true, 'The next real native model request includes admitted input');
  assert.equal(await readFile(join(f.root, 'preserved-member.txt'), 'utf8'), 'member continued');
  const events = (await f.native.history(group.rootId)).events;
  assert.equal(events.filter(event => event.type === 'tool/call' && event.data.name === 'subagent').length, 1, 'Input does not replay dispatch');
  assert.equal(events.filter(event => event.type === 'user/message' && messageText(event.data).includes('CHECK_NEW_FINDING_BEFORE_ACCEPTANCE')).length, 1);
});

test('a committed negative review wakes the lead before its reviewer finishes without replaying work', {timeout:30000}, async t=>{
  let main, reviewer, wake;
  const waiting=Promise.withResolvers(), observed=Promise.withResolvers();
  t.after(()=>{waiting.resolve();observed.resolve();});
  const f=await fixture(t,{
    onToolStart:call=>{if(call.name==='wait_agent')setTimeout(()=>waiting.resolve(),50);},
    beforeModelResponse:async({key,done,body})=>{
      if(key===reviewer&&done===0)await waiting.promise;
      if(key===reviewer&&done===1)await observed.promise;
      if(key===main&&done===6){
        wake=messageText(body.messages.findLast(message=>message.role==='tool'));
        observed.resolve();
      }
    },
  });
  const group=await workgroup(f,['reviewer']);
  reviewer=f.plan([{name:'team_task_verify',arguments:{task_id:'task-1',expected_revision:3,
    verdict:'needs_work',review:'The delivered README advertises service startup as a test command.',checks:[],
    remaining_issues:['Documented test command does not execute tests.'],
    coverage:[{requirement:'README provides an actual test command',status:'failed'}]}}]);
  main=f.plan([
    {name:'team_task_create',arguments:{subject:'Usable test instructions',description:'README must give a real test command.'}},
    {name:'team_task_update',arguments:{task_id:'task-1',expected_revision:1,action:'claim'}},
    {name:'write',arguments:{file_path:'README.md',content:'Run tests: node server.mjs'}},
    {name:'team_task_submit',arguments:{task_id:'task-1',expected_revision:2,artifacts:['README.md'],summary:'Ready for review'}},
    {name:'subagent',arguments:{member:'reviewer',review_tasks:['task-1'],prompt:reviewer,teamSize:2}},
    {name:'wait_agent',arguments:{timeout_ms:10000}},
  ]);
  await f.prompt(group.sessionId,main);
  const result=JSON.parse(wake), [child]=await f.children(group.sessionId);
  const history=(await f.native.history(child.id)).events;
  const verified=history.find(e=>e.type==='tool/result'&&e.data.meta?.codebuddyDelivery?.kind==='task-verification');
  assert.ok(verified,'The native reviewer actually committed its verdict');
  assert.equal(verified.data.meta.codebuddyDelivery.verdict,'needs_work');
  assert.equal(result.reason,'member-review-needs-work');
  assert.equal(result.sessionId,child.id);
  assert.equal(result.receipt.taskId,'task-1');
  assert.equal(result.receipt.revision,3);
  assert.equal(result.receipt.verdict,'needs_work');
  assert.equal(result.receipt.callId,verified.data.message.toolCallId);
  assert.equal(result.receipt.artifacts,undefined,'Wake notifications reference evidence without copying full manifests');
  assert.equal(result.receipt.coverage,undefined);
  const parent=(await f.native.history(group.rootId)).events;
  const returned=parent.find(e=>e.type==='tool/result'&&e.data.message.toolCallId===parent.findLast(e=>e.type==='tool/call'&&e.data.name==='wait_agent').data.callId);
  assert.ok(returned.time<=history.find(e=>e.type==='turn/end').time,'The lead wakes before the blocked reviewer is released');
  assert.equal(history.filter(e=>e.type==='tool/call'&&e.data.name==='team_task_verify').length,1);
  assert.equal(parent.filter(e=>e.type==='tool/call'&&e.data.name==='write').length,1);
  assert.equal(parent.findLast(e=>e.type==='team/task'&&e.data.task.id==='task-1').data.task.status,'in_progress');
});

test('a committed member command failure wakes the waiting lead before that member finishes', {timeout:30000}, async t=>{
  let main, worker, wake;
  const waiting=Promise.withResolvers(), observed=Promise.withResolvers();
  t.after(()=>{waiting.resolve();observed.resolve();});
  const f=await fixture(t,{
    onToolStart:call=>{if(call.name==='wait_agent')setTimeout(()=>waiting.resolve(),50);},
    beforeModelResponse:async({key,done,body})=>{
      if(key===worker&&done===0)await waiting.promise;
      if(key===worker&&done===1)await observed.promise;
      if(key===main&&done===3){
        wake=messageText(body.messages.findLast(message=>message.role==='tool'));
        observed.resolve();
      }
    },
  });
  const group=await workgroup(f,['worker']);
  worker=f.plan([{name:process.platform==='win32'?'pwsh':'bash',arguments:{command:"echo 'browser assertion: error banner missing'\nexit 7"}}]);
  main=f.plan([
    {name:'team_task_create',arguments:{subject:'Recover a failed check',description:'Return the actual failure while the member is still active.'}},
    {name:'subagent',arguments:{member:'worker',task_id:'task-1',prompt:worker,teamSize:2}},
    {name:'wait_agent',arguments:{timeout_ms:10000}},
  ]);
  await f.prompt(group.sessionId,main);
  const result=JSON.parse(wake);
  assert.equal(result.reason,'member-execution-failed');
  assert.match(result.detail,/one failed tool call, not a terminated member/);
  assert.equal(result.receipt.exit,7);
  assert.match(result.receipt.errorOutput,/browser assertion: error banner missing/);
  const [child]=await f.children(group.sessionId);
  assert.equal(result.sessionId,child.id);
  const parentHistory=await f.native.history(group.rootId),childHistory=await f.native.history(child.id);
  const returned=parentHistory.events.find(event=>event.type==='tool/result'&&messageText(event.data.message).includes('member-execution-failed'));
  const ended=childHistory.events.find(event=>event.type==='turn/end');
  assert.ok(returned.time<=ended.time,'The lead gets the failure before the blocked child is released');
  assert.equal(childHistory.events.filter(event=>event.type==='tool/call'&&event.data.name=== (process.platform==='win32'?'pwsh':'bash')).length,1,'Observing failure must not replay the command');
});

test('Team wait keeps a provider rate-limit retry inside the member turn and preserves its history', {timeout:30000}, async t=>{
  let worker, main, rejected=false, wake;
  const waiting=Promise.withResolvers();
  t.after(()=>waiting.resolve());
  const f=await fixture(t,{
    onToolStart:call=>{if(call.name==='wait_agent')setTimeout(()=>waiting.resolve(),50);},
    beforeModelResponse:async({key,done,body,response})=>{
      if(key===worker&&!rejected){
        await waiting.promise;
        rejected=true;
        response.writeHead(429,{'content-type':'application/json'});
        response.end(JSON.stringify({error:{code:'1305',message:'Model busy'}}));
      }
      if(key===main&&done===2) wake=JSON.parse(messageText(body.messages.findLast(m=>m.role==='tool')));
    },
  });
  const group=await workgroup(f,['worker']);
  worker=f.plan([]);
  main=f.plan([
    {name:'subagent',arguments:{member:'worker',prompt:worker}},
    {name:'wait_agent',arguments:{timeout_ms:10000}},
  ]);
  await f.prompt(group.sessionId,main);
  const children=await f.children(group.sessionId);
  assert.equal(children.length,1);
  const history=await f.native.history(children[0].id);
  assert.ok(history.events.some(e=>e.type==='llm/retry'&&e.data.failure.code==='RATE_LIMIT'));
  assert.equal(history.events.findLast(e=>e.type==='turn/end').data.reason.kind,'completed');
  assert.ok(wake?.changed);
  assert.notEqual(wake.reason,'member-generation-failed');
});

for (const failureCode of ['TOOL_CALL_REPETITION','OUTPUT_LIMIT_REACHED']) test(`member generation failure wakes its lead before recovery finishes and remains inspectable (${failureCode})`, {timeout:30000}, async t=>{
  let main, worker, wake, rejected=false, leadContext;
  const waiting=Promise.withResolvers(), observed=Promise.withResolvers();
  t.after(()=>{waiting.resolve();observed.resolve();});
  const f=await fixture(t,{
    onToolStart:call=>{if(call.name==='wait_agent')setTimeout(()=>waiting.resolve(),50);},
    beforeModelResponse:async({key,done,body,response})=>{
      if(key===worker&&done===0){
        await waiting.promise;
        if(!rejected){
          rejected=true;
          response.writeHead(200,{'content-type':'text/event-stream'});
          for(let i=0;i<(failureCode==='TOOL_CALL_REPETITION'?8:1);i++)response.write('data: '+JSON.stringify({id:'generation-failure',choices:[{index:0,
            delta:{tool_calls:[{index:i,id:`discarded-${i}`,type:'function',function:{name:'write',
              arguments:JSON.stringify({file_path:'discarded-generation.txt',content:'must never execute'})}}]},finish_reason:null}]})+'\n\n');
          response.end('data: '+JSON.stringify({id:'generation-failure',choices:[{index:0,delta:{},
            finish_reason:failureCode==='TOOL_CALL_REPETITION'?'tool_calls':'length'}],
            usage:{prompt_tokens:10,completion_tokens:body.max_completion_tokens??body.max_tokens}})+'\n\ndata: [DONE]\n\n');
          return;
        }
        await observed.promise;
      }
      if(key===main&&done===3){
        wake=messageText(body.messages.findLast(message=>message.role==='tool'));
        leadContext=JSON.stringify(body.messages);
        observed.resolve();
      }
    },
  });
  const group=await workgroup(f,['worker']);
  worker=f.plan([{name:'write',arguments:{file_path:'generation-recovered.txt',content:'one successful effect'}}]);
  main=f.plan([
    {name:'team_task_create',arguments:{subject:'Recover generation',description:'Write generation-recovered.txt once after native retry.'}},
    {name:'subagent',arguments:{member:'worker',task_id:'task-1',prompt:worker,teamSize:2}},
    {name:'wait_agent',arguments:{timeout_ms:10000}},
  ]);
  await f.prompt(group.sessionId,main);
  const result=JSON.parse(wake);
  assert.equal(result.reason,'member-generation-failed');
  assert.equal(result.failure.code,failureCode);
  assert.equal(result.receipt,undefined,'A failed proposal is not an execution receipt');
  assert.match(leadContext,/generationFailures/,'Existing child context also exposes failures missed while the lead was busy');
  const [child]=await f.children(group.sessionId);
  assert.equal(result.sessionId,child.id);
  const history=await f.native.history(child.id);
  const parentHistory=await f.native.history(group.rootId);
  const returned=parentHistory.events.find(e=>e.type==='tool/result'&&messageText(e.data.message).includes('member-generation-failed'));
  assert.ok(returned.time<=history.events.find(e=>e.type==='turn/end').time,'The lead observes the failure before the member finishes');
  assert.equal(history.events.filter(e=>e.type==='tool/call'&&e.data.name==='write').length,1);
  await assert.rejects(readFile(join(f.root,'discarded-generation.txt')), {code:'ENOENT'});
  assert.equal(await readFile(join(f.root,'generation-recovered.txt'),'utf8'),'one successful effect');
  const inspect=async()=>{
    const reply=await f.native.callTool(group.rootId,'inspect_agent_delivery',{childId:child.id});
    assert.equal(reply.isError,false,JSON.stringify(reply));
    return JSON.parse(reply.content.find(c=>c.type==='text').text);
  };
  const evidence=await inspect();
  assert.equal(evidence.reason,'completed','A recovered generation must not become a terminal task failure');
  assert.equal(evidence.generationFailures.total,1);
  assert.equal(evidence.generationFailures.attempts[0].seq,result.failure.seq);
  if(failureCode==='TOOL_CALL_REPETITION')assert.equal(evidence.generationFailures.attempts[0].retry.retry,1);
  else assert.equal(evidence.generationFailures.attempts[0].retry,undefined,'Output recovery cannot borrow network retry counters');
  await f.restart();
  await f.request('session/load',{sessionId:group.sessionId,cwd:f.root,mcpServers:[]});
  assert.deepEqual((await inspect()).generationFailures,evidence.generationFailures,'Cold inspection uses the same native facts');
  const foreign=await workgroup(f,[]);
  const denied=await f.native.callTool(foreign.rootId,'inspect_agent_delivery',{childId:child.id});
  assert.equal(denied.isError,true,'Another Team cannot inspect these generation failures');
});

test('inspecting an active member returns pending evidence without an invalid JSON tool error', { timeout: 30000 }, async t => {
  let main, worker, rootId;
  const continueMember = Promise.withResolvers();
  t.after(() => continueMember.resolve());
  const f = await fixture(t, { beforeModelResponse: async ({ key, done }) => {
    if (key === worker) await continueMember.promise;
    if (key === main && done === 1) {
      const children = await f.native.listSubagentChildren(rootId);
      f.plans.get(main)[1].arguments.childId = children[0].id;
    }
    if (key === main && done === 2) continueMember.resolve();
  } });
  const group = await workgroup(f, ['worker']); rootId = group.rootId;
  worker = f.plan([]);
  main = f.plan([
    { name: 'subagent', arguments: { member: 'worker', prompt: worker, teamSize: 2 } },
    { name: 'inspect_agent_delivery', arguments: { childId: 'assigned-at-runtime' } },
  ]);
  await f.prompt(group.sessionId, main);
  const history = await f.native.history(rootId);
  assert.deepEqual(history.events.filter(event => event.type === 'tool/result' && event.data.message.isError), []);
  assert.ok(history.events.some(event => event.type === 'tool/result' && /"boundary":"turn\/start","reason":null/.test(messageText(event.data.message))));
});

for (const status of [401, 408]) test(`failed member is settled and another fixed-model member takes over the same task (${status})`, { timeout: 60000 }, async t => {
  let main, failed, replacement, rootId, checkedCall;
  let failures = 0;
  const failure = Promise.withResolvers(), submitted = Promise.withResolvers();
  const f = await fixture(t, { beforeModelResponse: async ({ body, key, done, response }) => {
    if (key === failed && done === 4) {
      failures++;
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: { message: 'Fixture member provider unavailable', type: status === 401 ? 'authentication_error' : 'timeout' } }));
      failure.resolve();
    }
    if (key === main && done === 3) {
      await failure.promise;
      const children = await f.native.listSubagentChildren(rootId);
      const old = children.find(child => agentMemberBinding(f.store, child.id).slotId === 'first');
      const deadline = Date.now() + 10000;
      while (!(await f.native.history(old.id)).events.some(event => event.type === 'turn/end')) {
        if (Date.now() > deadline) throw new Error('The real native member failure did not settle');
        await delay(20);
      }
    }
    if (key === main && done === 4) {
      const children = await f.native.listSubagentChildren(rootId);
      f.plans.get(main)[4].arguments.target = children.find(child => agentMemberBinding(f.store, child.id).slotId === 'second').id;
    }
    if (key === replacement && done === 4) submitted.resolve();
    if (key === main && done === 5) await submitted.promise;
    if (key === main && done === 9) {
      checkedCall = body.messages.findLast(m => m.role === 'tool').tool_call_id;
      f.plans.get(main)[9].arguments.checks = [{ sessionId: rootId, callId: checkedCall }];
    }
  } });
  const group = await workgroup(f, ['first', 'second']);
  rootId = group.rootId;
  const output = join(f.root, 'takeover.txt');
  failed = f.plan([
    { name: 'team_task_update', arguments: { task_id: 'task-1', expected_revision: 1, action: 'claim' } },
    { name: 'write', arguments: { file_path: output, content: 'PARTIAL' } },
    { name: process.platform === 'win32' ? 'pwsh' : 'bash', arguments: { command: 'exit 7' } },
    { name: process.platform === 'win32' ? 'pwsh' : 'bash', arguments: { command: "echo 'Accepted input: 201; read-back: 404'" } },
  ]);
  replacement = f.plan([
    { name: 'team_task_get', arguments: { task_id: 'task-1' } },
    { name: 'read', arguments: { file_path: output } },
    { name: 'write', arguments: { file_path: output, content: 'RECOVERED' } },
    { name: 'team_task_submit', arguments: { task_id: 'task-1', expected_revision: 3, artifacts: [output], summary: 'Finished the original task after predecessor failed.' } },
  ]);
  const late = f.plan([
    { name: 'write', arguments: { file_path: output, content: 'STALE OWNER' } },
    { name: process.platform === 'win32' ? 'pwsh' : 'bash', arguments: { command: 'exit 0' } },
  ]);
  main = f.plan([
    { name: 'team_task_create', arguments: { subject: 'Recover actual work', description: 'takeover.txt must contain RECOVERED; verify its actual contents.' } },
    { name: 'subagent', arguments: { member: 'first', prompt: failed, teamSize: 3 } },
    { name: 'subagent', arguments: { member: 'second', prompt: f.plan([]), teamSize: 3 } },
    { name: 'team_task_reassign', arguments: { task_id: 'task-1', expected_revision: 2, target: target('second'), reason: 'Original verification exited 7; preserve partial file and finish it.' } },
    { name: 'send_message', arguments: { target: target('second'), message: replacement } },
    { name: 'team_task_create', arguments: { subject: 'Lead verification', description: 'Independently verify the recovered artifact.' } },
    { name: 'team_task_update', arguments: { task_id: 'task-2', expected_revision: 1, action: 'claim' } },
    { name: process.platform === 'win32' ? 'pwsh' : 'bash', arguments: { command: process.platform === 'win32'
      ? `if ([IO.File]::ReadAllText('${output.replaceAll("'", "''")}') -ne 'RECOVERED') { throw 'Recovery incomplete' }`
      : `test "$(cat '${output}')" = RECOVERED` } },
    verifyTask('task-1',4,'Recovered file contains RECOVERED.'),
    { name: 'team_task_accept', arguments: { task_id: 'task-1', expected_revision: 4, review: 'Recovery verified independently.', checks: [] } },
    { name: 'send_message', arguments: { target: target('first'), message: late } },
  ]);
  await f.prompt(group.sessionId, main);
  assert.equal(await readFile(output, 'utf8'), 'RECOVERED');
  const history = await f.native.history(rootId);
  const task = history.events.filter(e => e.type === 'team/task').at(-1).data.task;
  assert.equal(task.status, 'completed');
  assert.equal(task.revision, 5);
  assert.equal(history.events.filter(e => e.type === 'plugin:codebuddy/team-delivery' && e.data.kind === 'handoff').length, 1);
  const handoff = history.events.find(e => e.type === 'plugin:codebuddy/team-delivery' && e.data.kind === 'handoff').data;
  assert.equal(handoff.previousEvidence.boundary, 'turn/end');
  assert.notEqual(handoff.previousEvidence.reason, 'completed');
  assert.ok(handoff.previousEvidence.receipts.some(receipt => receipt.kind === 'write' && receipt.path === output));
  assert.deepEqual(history.events.filter(e => e.type === 'tool/result' && e.data.message.isError), []);
  const children = await f.children(group.sessionId);
  const original = children.find(child => agentMemberBinding(f.store, child.id).slotId === 'first');
  const firstHistory = await f.native.history(original.id);
  assert.equal(failures, status === 408 ? 2 : 1);
  assert.ok(firstHistory.events.some(e => e.type === 'turn/end' && e.data.reason.kind !== 'completed'));
  const failedTurn = firstHistory.events.find(e => e.type === 'turn/end' && e.data.reason.kind === 'error');
  assert.equal(handoff.previousEvidence.terminalError?.code, failedTurn.data.reason.error.code);
  assert.equal(handoff.previousEvidence.terminalError?.message, failedTurn.data.reason.error.message);
  assert.equal(handoff.previousEvidence.terminalError?.messageTruncated, false);
  assert.ok(handoff.previousEvidence.receipts.some(receipt => receipt.kind === 'process' && receipt.exit === 7), 'Native turn failure and actual command failure remain distinct evidence');
  const probe = handoff.previousEvidence.receipts.find(receipt => receipt.kind === 'process' && receipt.exit === 0);
  assert.match(probe.outputExcerpt, /Accepted input: 201; read-back: 404/);
  const reassignment = history.events.find(e => e.type === 'tool/call' && e.data.name === 'team_task_reassign');
  const reassignmentResult = history.events.find(e => e.type === 'tool/result' && e.data.message.toolCallId === reassignment.data.callId);
  assert.match(messageText(reassignmentResult.data.message), /Accepted input: 201; read-back: 404/, 'Lead sees the observations without an additional inspection call');
  const successor = children.find(child => agentMemberBinding(f.store, child.id).slotId === 'second');
  const successorHistory = await f.native.history(successor.id);
  const taskRead = successorHistory.events.find(e => e.type === 'tool/call' && e.data.name === 'team_task_get');
  const taskReadResult = successorHistory.events.find(e => e.type === 'tool/result' && e.data.message.toolCallId === taskRead.data.callId);
  assert.match(messageText(taskReadResult.data.message), /Accepted input: 201; read-back: 404/, 'Replacement receives the same recorded native output');
  assert.ok(firstHistory.events.some(e => e.type === 'tool/result' && e.data.message.isError && /Claim an assigned ready/.test(messageText(e.data.message))));
  const transferredCommand=firstHistory.events.findLast(e=>e.type==='tool/call'&&['pwsh','bash'].includes(e.data.name));
  const transferredResult=firstHistory.events.find(e=>e.type==='tool/result'&&e.data.message.toolCallId===transferredCommand.data.callId).data.message;
  assert.equal(transferredResult.isError,true,'A transferred task must not retain its previous owner command eligibility');
  assert.match(messageText(transferredResult),/Claim an assigned ready/);
  assert.ok(f.requests.every(body => body.model === 'member-model'));
  const state = (await f.request('_codebuddy/teams/status', { sessionId: group.sessionId })).state;
  assert.equal(state.tasks[0].revision, 5);
  assert.deepEqual(state.tasks[0].handoff, {
    revision: 3, previousOwner: original.id, target: target('second'), reason: handoff.reason,
  }, 'The progress panel must still show the committed transfer after submission and acceptance');
  assert.equal(state.tasks[0].acceptanceCurrent, true);
  assert.equal(state.members.length, 3);
  assert.ok(state.messages.some(message => message.text.includes(replacement)));
});

test('native Team routes peer work through saved members without changing their model or identity', { timeout: 60000 }, async t => {
  const f = await fixture(t);
  await f.store.update(s => { s.toolPermissions = { write: 'always_allow' }; }, ['toolPermissions']);
  const lead = await f.saveRole({ name: 'Lead', capabilities: 'inherit', skills: [], tools: [],
    inference: { model: { providerId: 'fixture', modelId: 'parent-model' } } });
  const member = await f.saveRole({ name: 'Specialist', capabilities: 'inherit', skills: [], tools: [] });
  const { sessionId } = await f.request('session/new', { cwd: f.root, mcpServers: [] });
  const { teams: [team] } = await f.request('_codebuddy/teams/save-batch', { operationId: randomUUID(), teams: [{
    id: randomUUID(), revision: 0, name: 'Peer collaboration', avatar: '🔬',
    main: { id: 'main', role: { id: lead.id, revision: lead.revision } },
    members: ['producer', 'consumer'].map(id => ({ id, role: { id: member.id, revision: member.revision }, overrides: { name: id } })),
  }] });
  await f.request('_codebuddy/teams/select', { sessionId, id: team.id, revision: team.revision, expectedRevision: 0, collaboration: 'workgroup' });
  const output = join(f.root, 'peer-result.txt');
  const work = f.plan([
    { name: 'team_task_update', arguments: { task_id: 'task-1', expected_revision: 1, action: 'claim' } },
    { name: 'write', arguments: { file_path: output, content: 'peer accepted, work actually executed' } },
  ]);
  const producer = f.plan([{ name: 'send_message', arguments: { target: 'consumer', message: work } }]);
  const main = f.plan([
    { name: 'team_task_create', arguments: { subject: 'Peer contract', description: 'Consumer writes peer-result.txt after a producer message.' } },
    { name: 'subagent', arguments: { member: 'consumer', prompt: f.plan([]), teamSize: 3 } },
    { name: 'subagent', arguments: { member: 'producer', prompt: producer, teamSize: 3 } },
    { name: 'list_agents', arguments: {} },
    { name: 'team_task_list', arguments: {} },
  ]);
  await f.prompt(sessionId, main);
  const children = await f.children(sessionId);
  const history = await f.native.history(f.host.driver.nativeSessionId(sessionId));
  const errors = history.events.filter(e => e.type === 'tool/result' && e.data.message.isError);
  assert.deepEqual(errors.map(e => e.data.message), []);
  assert.equal(children.length, 2);
  for (const child of children) {
    const binding = agentMemberBinding(f.store, child.id);
    assert.ok(['producer', 'consumer'].includes(binding.slotId));
    assert.equal(binding.profile.name, binding.slotId);
    const childHistory = await f.native.history(child.id);
    const marker = binding.slotId === 'producer' ? producer : work;
    const requests = f.requests.filter(body => body.messages.some(message => message.role === 'user' && messageText(message).includes(marker)));
    assert.ok(requests.length);
    assert.ok(requests.every(request => request.model === 'member-model'));
    assert.equal(binding.parentSessionId, f.host.driver.nativeSessionId(sessionId));
    assert.deepEqual(childHistory.events.filter(e => e.type === 'tool/result' && e.data.message.isError).map(e => messageText(e.data.message)), []);
  }
  assert.equal(await readFile(output, 'utf8'), 'peer accepted, work actually executed');
  assert.equal(history.events.filter(e => e.type === 'team/member' && e.data.member.phase === 'active').length, 2);
  assert.equal(history.events.filter(e => e.type === 'team/task').length, 2);
  assert.equal(history.events.filter(e => e.type === 'user/message' && e.data.source.kind === 'user').length, 1);
  const taskResult = history.events.filter(e => e.type === 'tool/result').find(e => messageText(e.data.message).includes('Peer contract'));
  assert.ok(taskResult);
  await f.restart();
  const state = (await f.request('_codebuddy/teams/status', { sessionId })).state;
  assert.equal(state.tasks.length, 1);
  assert.equal(state.members.filter(member => member.role === 'teammate' && member.model === 'member-model').length, 2);
  const peers = state.members.filter(member => member.role === 'teammate');
  assert.deepEqual(peers.map(member => member.slotId).sort(), ['consumer', 'producer']);
  const inbox = history.events.flatMap(event => event.type === 'user/message' ? [event.data] :
    event.type === 'agent/inbox/spliced' ? event.data.inserted ?? [] : []);
  assert.ok(inbox.some(input => input.source?.kind === 'subagent-settled'));
  for (const peer of peers) {
    const received = kind => inbox.some(input => input.source?.kind === kind && input.source.senderSessionId === peer.id);
    assert.equal(Boolean(peer.leadReceivedEndNotice), received('subagent-settled'));
    assert.equal(Boolean(peer.leadReceivedMessage), received('agent-message'));
  }
  const consumer = children.find(child => agentMemberBinding(f.store, child.id).slotId === 'consumer');
  const producerChild = children.find(child => agentMemberBinding(f.store, child.id).slotId === 'producer');
  const rootId = f.host.driver.nativeSessionId(sessionId);
  const inspected = await f.native.callTool(rootId, 'inspect_agent_delivery', { childId: consumer.id }, { onPermission: () => true });
  assert.equal(inspected.isError, false, messageText(inspected));
  const communication = JSON.parse(messageText(inspected)).communication;
  assert.equal(communication.bySender.find(sender => sender.senderSessionId === producerChild.id).count, 1);
  assert.equal(communication.received, 1, 'Initial native dispatch is not a peer message');
  const prior = f.requests.length;
  await f.prompt(sessionId, f.plan([]));
  const context = f.requests.slice(prior).flatMap(body => body.messages.map(messageText))
    .find(text => text.includes('Native child execution facts at this step boundary'));
  assert.ok(context.includes(JSON.stringify(communication)), 'Lead receives original recipient evidence automatically after cold recovery');
});

test('lead accepts submitted artifacts only with explicit independent verification receipts', { timeout: 60000 }, async t => {
  const f=await fixture(t);
  const group=await workgroup(f,['worker']);
  const shell=process.platform==='win32'?'pwsh':'bash';
  const last=async(id,name)=>(await f.native.history(id)).events.findLast(e=>e.type==='tool/call'&&e.data.name===name).data.callId;
  const call=(id,name,args)=>f.native.callTool(id,name,args,{onPermission:()=>true});
  await f.prompt(group.sessionId,f.plan([
    {name:'team_task_create',arguments:{subject:'Verified file',description:'submitted.txt must contain VERIFIED exactly.'}},
    {name:shell,arguments:{command:'node -e "console.log(123)"'}},
  ]));
  const staleCall=await last(group.rootId,shell);
  const worker=f.plan([
    {name:'write',arguments:{file_path:'submitted.txt',content:'VERIFIED'}},
    {name:shell,arguments:{command:'node -e "console.log(456)"'}},
    {name:'team_task_submit',arguments:{task_id:'task-1',expected_revision:2,artifacts:['submitted.txt'],summary:'Ready'}},
  ]);
  await f.prompt(group.sessionId,f.plan([{name:'subagent',arguments:{member:'worker',task_id:'task-1',prompt:worker,teamSize:2}}]));
  const [child]=await f.children(group.sessionId);
  const ownerCall=await last(child.id,shell);
  const verification=checks=>({task_id:'task-1',expected_revision:3,verdict:'passed',remaining_issues:[],coverage:[{requirement:'Current task requirements',status:'passed'}],review:'Verify actual file contents.',checks});
  const invented=await call(group.rootId,'team_task_verify',verification(['invented']));
  assert.equal(invented.isError,true);
  assert.match(messageText(invented),/successful native process receipt/);
  const stale=await call(group.rootId,'team_task_verify',verification([staleCall]));
  assert.equal(stale.isError,true);
  assert.match(messageText(stale),/predates.*artifacts/);
  const selfReview=f.plan([{name:'team_task_verify',arguments:verification([ownerCall])}]);
  await f.prompt(group.sessionId,f.plan([{name:'send_message',arguments:{target:'worker',message:selfReview}}]));
  const ownerHistory=(await f.native.history(child.id)).events;
  const ownerVerification=ownerHistory.findLast(e=>e.type==='tool/call'&&e.data.name==='team_task_verify');
  const owner=ownerHistory.find(e=>e.type==='tool/result'&&e.data.message.toolCallId===ownerVerification.data.callId).data.message;
  assert.equal(owner.isError,true);
  assert.match(messageText(owner),/implementation owner/);
  const foreign=await call(group.rootId,'team_task_verify',verification([ownerCall]));
  assert.equal(foreign.isError,true,'A reviewer cannot claim another member process as its own');
  const accept=checks=>({task_id:'task-1',expected_revision:3,review:'Lead checked review coverage.',...(checks?{checks}:{})});
  assert.equal((await call(group.rootId,'team_task_accept',accept())).isError,true);
  const wrongIdentity=await call(group.rootId,'team_task_accept',accept([{sessionId:'lead',callId:'invented'}]));
  assert.equal(wrongIdentity.isError,true);
  assert.match(messageText(wrongIdentity),/exact session ID/);
  await f.prompt(group.sessionId,f.plan([
    {name:shell,arguments:{command:`node -e "require('node:assert/strict').equal(require('node:fs').readFileSync('submitted.txt','utf8'),'VERIFIED')"`}},
    verifyTask('task-1',3,'Actual file contents equal VERIFIED exactly.'),
  ]));
  const checkedCall=await last(group.rootId,shell),verifiedCall=await last(group.rootId,'team_task_verify');
  const accepted=await call(group.rootId,'team_task_accept',accept([{sessionId:group.rootId,callId:verifiedCall}]));
  assert.equal(accepted.isError,false,messageText(accepted));
  const history=(await f.native.history(group.rootId)).events;
  const acceptance=history.filter(e=>e.type==='plugin:codebuddy/team-delivery'&&e.data.kind==='acceptance');
  assert.equal(acceptance.length,1);
  assert.equal(acceptance[0].data.checks[0].callId,checkedCall);
  assert.equal(acceptance[0].data.checks[0].exit,0);
  assert.equal(acceptance[0].data.verifications[0].callId,verifiedCall);
  await f.restart();
  const restored=(await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state;
  assert.equal(restored.tasks[0].status,'completed');
  assert.equal(restored.tasks[0].acceptanceCurrent,true);
  assert.equal(restored.tasks[0].acceptance.checks[0].callId,checkedCall);
});

test('resubmitting unchanged files cannot reuse verification from before revised task requirements', {timeout:60000}, async t=>{
  let main,worker,recheck,group,workerId,oldCheck,newCheck;
  const checked=Promise.withResolvers(),rechecked=Promise.withResolvers();
  const f=await fixture(t,{beforeModelResponse:async({key,done,body})=>{
    if(key===worker&&done===2){oldCheck=body.messages.findLast(m=>m.role==='tool').tool_call_id;checked.resolve();}
    if(key===recheck&&done===2){newCheck=body.messages.findLast(m=>m.role==='tool').tool_call_id;rechecked.resolve();}
    if(key!==main)return;
    if(done===6){await checked.promise;workerId=(await f.children(group.sessionId))[0].id;}
    if(done===8)f.plans.get(main)[8].arguments.checks=[{sessionId:workerId,callId:oldCheck}];
    if(done===11){await rechecked.promise;f.plans.get(main)[11].arguments.checks=[{sessionId:workerId,callId:newCheck}];}
  }});
  group=await workgroup(f,['worker']);
  const shell=process.platform==='win32'?'pwsh':'bash';
  const check={name:shell,arguments:{command:process.platform==='win32'
    ? "if ((Get-Content -Raw accepted.txt) -ne 'CHECKED') { throw 'Mismatch' }"
    : 'test "$(cat accepted.txt)" = CHECKED'}};
  worker=f.plan([check,verifyTask('task-1',3,'CHECKED matches the first requirement.')]);recheck=f.plan([check,verifyTask('task-1',5,'Seven ASCII characters and no newline verified.')]);
  const submit=revision=>({name:'team_task_submit',arguments:{task_id:'task-1',expected_revision:revision,artifacts:['accepted.txt'],summary:'Current files submitted'}});
  const accept=()=>({name:'team_task_accept',arguments:{task_id:'task-1',expected_revision:5,checks:[],review:'Independent check of current requirements'}});
  main=f.plan([
    {name:'team_task_create',arguments:{subject:'Source',description:'Deliver accepted.txt containing CHECKED'}},
    {name:'team_task_update',arguments:{task_id:'task-1',expected_revision:1,action:'claim'}},
    {name:'write',arguments:{file_path:'accepted.txt',content:'CHECKED'}},submit(2),
    {name:'team_task_create',arguments:{subject:'Verification',description:'Independently verify the current Source requirements'}},
    {name:'subagent',arguments:{member:'worker',task_id:'task-2',prompt:worker,teamSize:2}},
    {name:'team_task_update',arguments:{task_id:'task-1',expected_revision:3,action:'edit',description:'Deliver exactly the seven ASCII characters CHECKED without a trailing newline'}},
    submit(4),accept(),
    {name:'send_message',arguments:{target:'worker',message:recheck}},
    {name:'team_task_list',arguments:{}},accept(),
  ]);
  await f.prompt(group.sessionId,main);
  const events=(await f.native.history(group.rootId)).events;
  const calls=events.filter(e=>e.type==='tool/call'&&e.data.name==='team_task_accept');
  const results=calls.map(call=>events.find(e=>e.type==='tool/result'&&e.data.message.toolCallId===call.data.callId).data.message);
  assert.equal(results[0].isError,true,'Resubmitting identical artifacts must not revive a check of older requirements');
  assert.match(messageText(results[0]),/exact task revision/i);
  assert.notEqual(results[1].isError,true,messageText(results[1]));
  assert.equal(await readFile(join(f.root,'accepted.txt'),'utf8'),'CHECKED');
  await f.restart();
  const state=(await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state;
  assert.equal(state.tasks[0].acceptanceCurrent,true);
  assert.equal(state.tasks[0].acceptance.verifications[0].callId,newCheck);
});

test('reopened prerequisite can be repaired, resubmitted and accepted while its owner also holds blocked downstream work', { timeout: 60000 }, async t => {
  let main, worker, renew, rootId, checkId, checks;
  const checked = Promise.withResolvers(), renewed = Promise.withResolvers();
  t.after(() => checked.resolve());
  const f = await fixture(t, { beforeModelResponse: async ({ body, key, done }) => {
    if (key === worker && done === 3) {
      checkId = body.messages.findLast(message => message.role === 'tool').tool_call_id;
      checked.resolve();
    }
    if (key === main && done === 6) {
      await checked.promise;
      const [child] = await f.native.listSubagentChildren(rootId);
      checks = [{ sessionId: child.id, callId: checkId }];
      f.plans.get(main)[6].arguments.checks = checks;

    }
    if (key === renew && done === 1) { checkId=body.messages.findLast(m=>m.role==='tool').tool_call_id; renewed.resolve(); }
    if (key === main && done === 8) {
      assert.match(messageText(body.messages.findLast(message => message.role === 'tool')), /action="reopen"/);
      assert.equal(await readFile(output, 'utf8'), 'CHECKED', 'A rejected late edit cannot alter accepted work');
    }
    if (key === main && done === 16) { await renewed.promise; f.plans.get(main)[16].arguments.checks=[{sessionId:checks[0].sessionId,callId:checkId}]; }
  } });
  const group = await workgroup(f, ['worker']); rootId = group.rootId;
  const output = join(f.root, 'accepted.txt');
  worker = f.plan([
    { name: 'team_task_update', arguments: { task_id: 'task-2', expected_revision: 1, action: 'claim' } },
    { name: process.platform === 'win32' ? 'pwsh' : 'bash', arguments: { command: process.platform === 'win32'
      ? `if ([IO.File]::ReadAllText('${output.replaceAll("'", "''")}') -ne 'CHECKED') { throw 'Mismatch' }`
      : `test "$(cat '${output}')" = CHECKED` } },
    verifyTask('task-1',3,'CHECKED exact file contents verified.'),
  ]);
  renew=f.plan([verifyTask('task-1',7,'Unchanged source and requirements rechecked for the new submission.')]);
  main = f.plan([
    { name: 'team_task_create', arguments: { subject: 'Source', description: 'accepted.txt must contain CHECKED.' } },
    { name: 'team_task_update', arguments: { task_id: 'task-1', expected_revision: 1, action: 'claim' } },
    { name: 'write', arguments: { file_path: output, content: 'CHECKED' } },
    { name: 'team_task_submit', arguments: { task_id: 'task-1', expected_revision: 2, artifacts: [output], summary: 'Verify source.' } },
    { name: 'team_task_create', arguments: { subject: 'Independent review', description: 'Check source contents.' } },
    { name: 'subagent', arguments: { member: 'worker', prompt: worker, teamSize: 2 } },
    { name: 'team_task_accept', arguments: { task_id: 'task-1', expected_revision: 3, review: 'Source verified.', checks: [] } },
    { name: 'write', arguments: { file_path: output, content: 'UNOWNED late edit must be rejected' } },
    { name: 'team_task_create', arguments: { subject: 'Downstream', description: 'Deliver only after source acceptance.', blocked_by: ['task-1'] } },
    { name: 'team_task_update', arguments: { task_id: 'task-3', expected_revision: 1, action: 'claim' } },
    { name: 'team_task_update', arguments: { task_id: 'task-1', expected_revision: 4, action: 'reopen' } },
    { name: 'team_task_update', arguments: { task_id: 'task-1', expected_revision: 5, action: 'claim' } },
    { name: 'write', arguments: { file_path: 'repair-notes.txt', content: 'Local repair remains possible.' } },
    { name: 'team_task_submit', arguments: { task_id: 'task-1', expected_revision: 6, artifacts: [output], summary: 'Resubmit unchanged source.' } },
    { name: 'team_task_submit', arguments: { task_id: 'task-3', expected_revision: 2, artifacts: [output], summary: 'Must wait for source acceptance.' } },
    {name:'send_message',arguments:{target:'worker',message:renew}},
    { name: 'team_task_accept', arguments: { task_id: 'task-1', expected_revision: 7, review: 'Unchanged source and requirements retain valid independent checks.', checks: [] } },
    { name: 'team_task_submit', arguments: { task_id: 'task-3', expected_revision: 2, artifacts: [output], summary: 'Prerequisite has now passed.' } },
  ]);
  await f.prompt(group.sessionId, main);
  const history = await f.native.history(rootId);
  const errors = history.events.filter(event => event.type === 'tool/result' && event.data.message.isError).map(event => messageText(event.data.message));
  assert.equal(errors.length, 2, JSON.stringify(errors));
  assert.match(errors[0], /Claim an assigned ready Team task/);
  assert.match(errors[1], /Dependency task-1 has not passed acceptance/);
  const tasks = (await f.request('_codebuddy/teams/status', { sessionId: group.sessionId })).state.tasks;
  assert.equal(tasks.find(task => task.id === 'task-1').acceptanceCurrent, true);
  assert.equal(tasks.find(task => task.id === 'task-3').revision, 3);
  assert.equal(tasks.find(task => task.id === 'task-3').status, 'in_progress');
  assert.equal(await readFile(join(f.root, 'repair-notes.txt'), 'utf8'), 'Local repair remains possible.');
});

test('an assigned member can continue recovery after a prerequisite changes, but cannot submit or start new dependent work', {timeout:60000}, async t=>{
  let main, reviewer, group, checkId, recovery;
  const checked=Promise.withResolvers();t.after(()=>checked.resolve());
  const recovered=Promise.withResolvers();t.after(()=>recovered.resolve());
  const shell=process.platform==='win32'?'pwsh':'bash';
  const f=await fixture(t,{beforeModelResponse:async({key,done,body})=>{
    if(key===reviewer&&done===2){checkId=body.messages.findLast(m=>m.role==='tool').tool_call_id;checked.resolve();}
    if(key===recovery&&done===3)recovered.resolve();
    if(key===main&&done===6){
      await checked.promise;
      const [child]=await f.children(group.sessionId);
      f.plans.get(main)[6].arguments.checks=[{sessionId:child.id,callId:checkId}];
    }
  }});
  group=await workgroup(f,['worker']);
  reviewer=f.plan([{name:shell,arguments:{command:process.platform==='win32'
    ? "if ([IO.File]::ReadAllText('source.txt') -ne 'SOURCE') { throw 'Mismatch' }"
    : "test \"$(cat source.txt)\" = SOURCE"}},verifyTask('task-1',3,'SOURCE exact contents verified.')]);
  main=f.plan([
    {name:'team_task_create',arguments:{subject:'Source',description:'source.txt contains SOURCE'}},
    {name:'team_task_update',arguments:{task_id:'task-1',expected_revision:1,action:'claim'}},
    {name:'write',arguments:{file_path:'source.txt',content:'SOURCE'}},
    {name:'team_task_submit',arguments:{task_id:'task-1',expected_revision:2,artifacts:['source.txt'],summary:'Verify source'}},
    {name:'team_task_create',arguments:{subject:'Review',description:'Independently verify source.txt'}},
    {name:'subagent',arguments:{member:'worker',task_id:'task-2',prompt:reviewer,teamSize:2}},
    {name:'team_task_accept',arguments:{task_id:'task-1',expected_revision:3,review:'Source independently checked',checks:[]}},
    {name:'team_task_create',arguments:{subject:'Downstream',description:'Deliver downstream after current source acceptance',blocked_by:['task-1']}},
    {name:'subagent',arguments:{member:'worker',task_id:'task-3',prompt:f.plan([])}},
  ]);
  await f.prompt(group.sessionId,main);
  const [child]=await f.children(group.sessionId);
  const call=(id,name,args)=>f.native.callTool(id,name,args,{onPermission:()=>true});
  const reopened=await call(group.rootId,'team_task_update',{task_id:'task-1',expected_revision:4,action:'reopen'});
  assert.notEqual(reopened.isError,true,messageText(reopened));
  recovery=f.plan([
    {name:'write',arguments:{file_path:'downstream.txt',content:'Preserved local progress'}},
    {name:shell,arguments:{command:process.platform==='win32'
      ? "if ([IO.File]::ReadAllText('downstream.txt') -ne 'Preserved local progress') { throw 'Mismatch' }; Write-Output 'RECOVERY_CHECKED'"
      : "test \"$(cat downstream.txt)\" = 'Preserved local progress' && echo RECOVERY_CHECKED"}},
    {name:'team_task_submit',arguments:{task_id:'task-3',expected_revision:2,artifacts:['downstream.txt'],summary:'Cannot yet submit'}},
  ]);
  await f.prompt(group.sessionId,f.plan([{name:'send_message',arguments:{target:target('worker'),message:recovery}}]));
  await recovered.promise;
  const history=(await f.native.history(child.id)).events;
  const results=history.filter(e=>e.type==='tool/result').slice(-3).map(e=>e.data.message);
  assert.notEqual(results[0].isError,true,messageText(results[0]));
  assert.match(messageText(results[1]),/RECOVERY_CHECKED/);
  assert.equal(results[2].isError,true);assert.match(messageText(results[2]),/Dependency task-1/);
  await f.prompt(group.sessionId,f.plan([
    {name:'team_task_create',arguments:{subject:'New dependent',description:'Cannot start while source lacks acceptance',blocked_by:['task-1']}},
    {name:'subagent',arguments:{member:'worker',task_id:'task-4',prompt:f.plan([])}},
  ]));
  const state=(await f.request('_codebuddy/teams/status',{sessionId:group.sessionId})).state;
  assert.equal(state.tasks.find(t=>t.id==='task-3').status,'in_progress');
  assert.equal(state.tasks.find(t=>t.id==='task-3').submission,null);
  assert.equal(state.tasks.find(t=>t.id==='task-4').status,'pending');
  assert.equal(await readFile(join(f.root,'downstream.txt'),'utf8'),'Preserved local progress');
});

for (const change of ['artifacts', 'requirements']) test(`changed accepted ${change} block dependent work and native goal completion`, { timeout: 60000 }, async t => {
  let main, worker, rootId, checkId;
  const checked = Promise.withResolvers();
  const f = await fixture(t, { beforeModelResponse: async ({ body, key, done }) => {
    if (key === worker && done === 3) {
      checkId = body.messages.findLast(m => m.role === 'tool').tool_call_id;
      checked.resolve();
    }
    if (key !== main) return;
    if (done === 7) {
      await checked.promise;
      const children = await f.native.listSubagentChildren(rootId);
      f.plans.get(main)[7].arguments.checks = [{sessionId:children[0].id, callId:checkId}];
    }
    if (done === 8 || done === 9) {
      const context = messageText(body.messages.findLast(message => messageText(message).includes('Current native Team tasks requiring lead follow-up')) ?? { content: [] });
      const tasks = JSON.parse(context.split('Current native Team tasks requiring lead follow-up (JSON data):\n')[1].split('\n')[0]);
      const source = tasks.find(task => task.id === 'task-1');
      if (done === 8) assert.equal(source, undefined, 'A current accepted task needs no lead follow-up');
      else {
        assert.ok(source, 'Changed accepted work must reach the lead before a dependent dispatch or goal completion fails');
        assert.equal(source.status, 'completed', 'The projection must preserve native task status');
        assert.equal(source.acceptanceCurrent, false);
      }
    }
    if (done === 8 && change === 'artifacts') await writeFile(join(f.root, 'accepted.txt'), 'CHANGED AFTER ACCEPTANCE');
    if (done === 9 && change === 'requirements') {
      const result = JSON.parse(messageText(body.messages.findLast(m => m.role === 'tool')));
      assert.equal(result.status, 'completed', 'The native status is preserved, not rewritten by its consumer');
      assert.equal(result.revision, 5);
      assert.equal(result.acceptance, null, 'The update receipt must expose the absence of acceptance for changed requirements');
      assert.equal(result.submission, null);
    }
    if (done === 11) {
      const goal = await f.native.getGoal(rootId);
      Object.assign(f.plans.get(main)[11].arguments, { goal_id: goal.id, revision: goal.revision });
    }
  } });
  const group = await workgroup(f, ['worker']);
  rootId = group.rootId;
  const output = join(f.root, 'accepted.txt');
  worker = f.plan([
    { name: 'team_task_update', arguments: { task_id: 'task-2', expected_revision: 1, action: 'claim' } },
    { name: process.platform === 'win32' ? 'pwsh' : 'bash', arguments: { command: process.platform === 'win32'
      ? `if ([IO.File]::ReadAllText('${output.replaceAll("'", "''")}') -ne 'CHECKED') { throw 'Mismatch' }`
      : `test "$(cat '${output}')" = CHECKED` } },
    verifyTask('task-1',3,'CHECKED exact file contents independently verified.'),
  ]);
  main = f.plan([
    { name: 'create_goal', arguments: { objective: 'Deliver and verify accepted.txt and its dependent work.', max_goal_rounds: 1 } },
    { name: 'team_task_create', arguments: { subject: 'Source', description: 'accepted.txt must contain CHECKED.' } },
    { name: 'team_task_update', arguments: { task_id: 'task-1', expected_revision: 1, action: 'claim' } },
    { name: 'write', arguments: { file_path: output, content: 'CHECKED' } },
    { name: 'team_task_submit', arguments: { task_id: 'task-1', expected_revision: 2, artifacts: [output], summary: 'Ready for independent verification.' } },
    { name: 'team_task_create', arguments: { subject: 'Independent review', description: 'Check the lead-owned artifact contents.' } },
    { name: 'subagent', arguments: { member:'worker', prompt:worker, teamSize:2 } },
    { name: 'team_task_accept', arguments: { task_id: 'task-1', expected_revision: 3, review: 'Verified original version.', checks: [] } },
    change === 'artifacts' ? { name: 'read', arguments: { file_path: output } }
      : { name: 'team_task_update', arguments: { task_id:'task-1', expected_revision:4, action:'edit', description:'accepted.txt must contain REVISED, independently checked.' } },
    { name: 'team_task_create', arguments: { subject: 'Dependent', description: 'Use the accepted Source.', blocked_by: ['task-1'] } },
    { name: 'team_task_update', arguments: { task_id: 'task-3', expected_revision: 1, action: 'claim' } },
    { name: 'update_goal', arguments: { goal_id: 'pending', revision: 1, action: 'complete' } },
  ]);
  // The fixture only narrates after its rejected completion attempt. The
  // no-action guard must exhaust recovery without accepting the goal.
  await assert.rejects(f.prompt(group.sessionId, main), { code: 'GOAL_ROUND_NO_ACTION' });
  const history = await f.native.history(rootId);
  const errors = history.events.filter(e => e.type === 'tool/result' && e.data.message.isError).map(e => messageText(e.data.message));
  assert.ok(errors.some(error => (change === 'artifacts' ? /Dependency task-1 changed after acceptance/ : /Dependency task-1 has not passed acceptance/).test(error)), JSON.stringify(errors));
  assert.ok(errors.some(error => (change === 'artifacts' ? /Task task-1 changed after acceptance/ : /Task task-1 has not passed acceptance/).test(error)), JSON.stringify(errors));
  assert.notEqual((await f.native.getGoal(rootId)).phase, 'complete');
  assert.equal(history.events.filter(e => e.type === 'team/task' && e.data.task.id === 'task-3').at(-1).data.task.status, 'pending');
  const state = (await f.request('_codebuddy/teams/status', { sessionId: group.sessionId })).state;
  if (change === 'artifacts') assert.equal(state.tasks[0].acceptanceCurrent, false);
  else {
    assert.equal(state.tasks[0].acceptance, null);
    assert.equal(await readFile(output, 'utf8'), 'CHECKED', 'The requirement update does not change artifacts');
    const accepted = history.events.findLast(e => e.type === 'team/task' && e.data.task.id === 'task-1' && e.data.task.revision === 4);
    assert.equal(accepted.data.task.status, 'completed', 'Prior accepted history remains available');
    const current = history.events.findLast(e => e.type === 'team/task' && e.data.task.id === 'task-1');
    assert.equal(current.data.task.ownerId, accepted.data.task.ownerId);
  }
});

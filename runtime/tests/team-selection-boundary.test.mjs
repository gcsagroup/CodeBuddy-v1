import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fixture } from './fixtures/agent-member-harness.mjs';
import { agentInputConfiguration, sessionAgentConfiguration } from '../agent-profiles.mjs';
const { teamExecutionActivity } = await import('../harness/delivery-evidence.mjs');

test('completed workgroup removal keeps the conversation and history, including after restart', {timeout:60000}, async t => {
  const f = await fixture(t), role = await f.saveRole({capabilities:'inherit',skills:[],tools:[]});
  const {teams} = await f.request('_codebuddy/teams/save-batch', {operationId:randomUUID(),teams:[{
    id:randomUUID(),revision:0,name:'Removable team',avatar:'🔬',main:{id:'main',role:{id:role.id,revision:role.revision}},members:[],
  }]});
  const {sessionId} = await f.request('session/new', {cwd:f.root,mcpServers:[],_meta:{customAgentChoice:{
    kind:'team',id:teams[0].id,revision:teams[0].revision,collaboration:'workgroup',
  }}});
  await f.prompt(sessionId,f.plan([]));
  const before = structuredClone(f.store.readSession(sessionId));
  const board = await f.host.driver.teamState(sessionId);
  assert.equal(board.members.length, 1);
  assert.deepEqual(board.members[0].usage, { tokens: 0, missing: 1 }, 'fixture sends no usage receipt');
  const {selection} = await f.request('_codebuddy/agents/current',{sessionId});
  await f.request('_codebuddy/agents/select',{sessionId,id:null,expectedRevision:selection.revision});
  const removed = f.store.readSession(sessionId);
  assert.equal(sessionAgentConfiguration(removed).kind,'agent');
  assert.equal(sessionAgentConfiguration(removed).profile,null);
  assert.deepEqual(removed.updates,before.updates);
  assert.deepEqual(removed.agentInputs,before.agentInputs);
  for (const id of Object.keys(before.agentInputs)) assert.deepEqual(agentInputConfiguration(removed,id),agentInputConfiguration(before,id));
  await f.prompt(sessionId,f.plan([]));
  const request = f.requests.at(-1);
  assert.ok(!request.tools?.some(tool=>tool.function.name.startsWith('team_task_')));
  assert.ok(!request.messages.some(message=>JSON.stringify(message.content).includes('This conversation is a workgroup.')));
  assert.deepEqual((await f.host.driver.teamState(sessionId)).tasks,board.tasks);
  await f.restart();
  assert.equal(sessionAgentConfiguration(f.store.readSession(sessionId)).profile,null);
  await f.prompt(sessionId,f.plan([]));
  assert.ok(!f.requests.at(-1).tools?.some(tool=>tool.function.name.startsWith('team_task_')));
  for (const id of Object.keys(before.agentInputs)) assert.deepEqual(agentInputConfiguration(f.store.readSession(sessionId),id),agentInputConfiguration(before,id));
});

test('native workgroup can be reselected after a real turn and another team starts separately without rewriting history', {timeout:60000}, async t => {
  const f=await fixture(t), role=await f.saveRole({capabilities:'inherit',skills:[],tools:[]});
  const ref={id:role.id,revision:role.revision};
  const {teams}=await f.request('_codebuddy/teams/save-batch',{operationId:randomUUID(),teams:[1,2].map(i=>({
    id:randomUUID(),revision:0,name:`Boundary team ${i}`,avatar:'🔬',main:{id:'main',role:ref},members:[],
  }))});
  const choice=team=>({kind:'team',id:team.id,revision:team.revision,collaboration:'workgroup'});
  const create=team=>f.request('session/new',{cwd:f.root,mcpServers:[],_meta:{customAgentChoice:choice(team)}});
  const {sessionId}=await create(teams[0]);
  await f.prompt(sessionId,f.plan([]));
  const before=f.store.readSession(sessionId);
  const {selection}=await f.request('_codebuddy/agents/current',{sessionId});
  await f.request('_codebuddy/teams/select',{sessionId,...choice(teams[0]),expectedRevision:selection.revision});
  const current=await f.request('_codebuddy/agents/current',{sessionId});
  assert.equal(current.selection.configuration.collaboration,'workgroup');
  await assert.rejects(f.request('_codebuddy/teams/select',{sessionId,...choice(teams[1]),expectedRevision:current.selection.revision}),e=>{
    assert.equal(e.data.reason,'team_task_boundary'); assert.equal(e.data.canStartNewTask,true); return true;
  });
  const next=await create(teams[1]);
  assert.notEqual(next.sessionId,sessionId);
  await f.prompt(next.sessionId,f.plan([]));
  assert.deepEqual(f.store.readSession(sessionId).agentInputs,before.agentInputs);
  assert.deepEqual(f.store.readSession(sessionId).updates,before.updates);
  assert.equal((await f.request('_codebuddy/agents/current',{sessionId:next.sessionId})).selection.configuration.team.id,teams[1].id);
  await f.restart();
  assert.equal((await f.request('_codebuddy/agents/current',{sessionId})).selection.configuration.team.id,teams[0].id);
});

test('repeat display separates observed writes and owner changes without disclosing commands', () => {
  const check = { kind: 'process', tool: 'pwsh', memberId: 'qa', cwd: '/project', command: 'private command', exit: 0 };
  const result = teamExecutionActivity([
    { ...check, time: 4, startedAt: 3, memberId: 'lead' },
    { ...check, time: 1, startedAt: 0, exit: 1 },
    { kind: 'write', time: 2 },
    { ...check, cwd: '/other', time: 5, startedAt: 4 },
    { ...check, commandTruncated: true, time: 6, startedAt: 5 },
  ]);
  assert.deepEqual(result, { repeatCount: 1, recent: [
    { memberId: 'lead', time: 4, previousExit: 1, writeObserved: true, memberChanged: true },
  ] });
});

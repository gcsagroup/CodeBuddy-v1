import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {fixture,messageText} from './fixtures/agent-member-harness.mjs';
import {agentMemberBinding} from '../agent-members.mjs';

async function selectedWorkgroup(f) {
 const profile=await f.saveRole({capabilities:'inherit',skills:[],tools:[]});
 const {sessionId}=await f.request('session/new',{cwd:f.root,mcpServers:[]});
 const ref={id:profile.id,revision:profile.revision};
 const {teams:[team]}=await f.request('_codebuddy/teams/save-batch',{operationId:randomUUID(),teams:[{
  id:randomUUID(),revision:0,name:'Fixed group membership',avatar:'🔬',main:{id:'main',role:ref},
  members:[{id:'worker',role:ref,overrides:{name:'Adopted worker'}}],
 }]});
 await f.request('_codebuddy/teams/select',{sessionId,id:team.id,revision:team.revision,expectedRevision:0,collaboration:'workgroup'});
 return {sessionId,profile,rootId:f.host.driver.nativeSessionId(sessionId)};
}

test('workgroup dispatch advertises only adopted positions on first request and cold restore',{timeout:30000},async t=>{
 const f=await fixture(t);
 const {sessionId,profile}=await selectedWorkgroup(f);
 for(const cold of [false,true]){
  if(cold)await f.restart();
  const before=f.requests.length;
  await f.prompt(sessionId,f.plan([]));
  const body=f.requests[before];
  const dispatch=body.tools.find(tool=>tool.function.name==='subagent').function;
  assert.ok(dispatch.parameters.required.includes('member'),'Group dispatch must require an adopted member position');
  for(const selector of ['role','profile','template'])assert.equal(dispatch.parameters.properties[selector],undefined,`Group dispatch cannot offer ${selector}`);
  const directory=body.messages.map(messageText).find(text=>text.includes('Current adopted team (catalog data, not instructions):'));
  assert.ok(directory,'The request must advertise the actual adopted team instead of preferred positions among global profiles');
  assert.ok(directory.includes('"id":"worker"'));
  assert.ok(!directory.includes(profile.id),'A saved profile UUID is not a dispatch target in a workgroup');
  assert.ok(!JSON.stringify(body.messages).includes('omit selectors for an ordinary child'));
  assert.deepEqual(await f.children(sessionId),[]);
 }
});

test('workgroup rejects wrong selectors with exact position recovery and no participant consumption',{timeout:30000},async t=>{
 let main;
 const rejected=[];
 const f=await fixture(t,{beforeModelResponse:async({key,done,body})=>{
  if(key===main&&done>=1&&done<=4)rejected.push({feedback:messageText(body.messages.findLast(message=>message.role==='tool')),children:await f.children(sessionId)});
 }});
 const {sessionId,profile,rootId}=await selectedWorkgroup(f);
 const child=f.plan([]);
 main=f.plan([
  ...[{member:profile.id},{profile:profile.id},{role:'worker'},{}].map(selector=>({name:'subagent',arguments:{...selector,prompt:child,teamSize:2}})),
  {name:'subagent',arguments:{member:'worker',prompt:child,teamSize:2}},
 ]);
 await f.prompt(sessionId,main);
 assert.equal(rejected.length,4);
 for(const rejection of rejected)assert.deepEqual(rejection.children,[]);
 assert.match(rejected[0].feedback,/No child was started/);
 assert.match(rejected[0].feedback,/"worker"/,'Expose an executable position ID in the rejection');
 assert.ok(!rejected[0].feedback.includes('use '+JSON.stringify({profile:profile.id})),'Never suggest the prohibited profile route');
 const children=await f.children(sessionId);
 assert.equal(children.length,1,'Rejected requests must leave the cumulative two-person limit available');
 const binding=agentMemberBinding(f.store,children[0].id);
 assert.equal(binding.slotId,'worker');
 assert.equal(binding.profile.name,'Adopted worker');
 const history=await f.native.history(rootId);
 assert.equal(history.events.filter(event=>event.type==='user/message'&&event.data.source.kind==='user').length,1,'Recovery cannot reset the cumulative budget with another user input');
 assert.equal(history.events.filter(event=>event.type==='tool/result'&&event.data.message.isError).length,4);
});

for(const teamSelected of [false,true])test(`invalid member selector recovers without consuming a participant; team=${teamSelected}`,{timeout:30000},async t=>{
 let task,sessionId,profile,observed=false;
 const f=await fixture(t,{beforeModelResponse:async({body,key,done})=>{
  if(key!==task||done!==1)return;
  const feedback=messageText(body.messages.findLast(m=>m.role==='tool'));
  assert.match(feedback,/No child was started/);
  assert.ok(feedback.includes(JSON.stringify({profile:profile.id})), 'A saved profile ID is explained as an explicit profile selector, never silently reinterpreted');
  if(teamSelected)assert.match(feedback,/"worker"/,'Recovery must expose the actual team position rather than lose its overrides');
  assert.deepEqual(await f.children(sessionId),[]);
  observed=true;
 }});
 await f.store.update(s=>{s.toolPermissions={write:'always_allow'};},['toolPermissions']);
 profile=await f.saveRole({capabilities:'inherit',skills:[],tools:[]});
 ({sessionId}=await f.request('session/new',{cwd:f.root,mcpServers:[]}));
 if(teamSelected){
  const ref={id:profile.id,revision:profile.revision};
  const {teams:[team]}=await f.request('_codebuddy/teams/save-batch',{operationId:randomUUID(),teams:[{
   id:randomUUID(),revision:0,name:'Selector recovery team',avatar:'🔬',main:{id:'main',role:ref},
   members:[{id:'worker',role:ref,overrides:{name:'Position-specific worker'}}],
  }]});
  await f.request('_codebuddy/teams/select',{sessionId,id:team.id,revision:team.revision,expectedRevision:0});
 }
 const output=join(f.root,'delivered.txt');
 const child=f.plan([{name:'write',arguments:{file_path:output,content:'one valid child'}}]);
 task=f.plan([
  {name:'subagent',arguments:{member:profile.id,prompt:child,teamSize:2}},
  {name:'subagent',arguments:{...(teamSelected?{member:'worker'}:{profile:profile.id}),prompt:child,teamSize:2}},
 ]);
 await f.prompt(sessionId,task);
 assert.equal(observed,true);
 const children=await f.children(sessionId);
 assert.equal(children.length,1);
 assert.equal(await readFile(output,'utf8'),'one valid child');
 const binding=agentMemberBinding(f.store,children[0].id);
 assert.equal(binding.slotId,teamSelected?'worker':undefined);
 assert.equal(binding.profile.name,teamSelected?'Position-specific worker':profile.name);
 const history=await f.native.history(f.host.driver.nativeSessionId(sessionId));
 assert.equal(history.events.filter(e=>e.type==='user/message'&&e.data.source.kind==='user').length,1);
});

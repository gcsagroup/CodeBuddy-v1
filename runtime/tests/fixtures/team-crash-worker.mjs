import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {fixture} from './agent-member-harness.mjs';

const stage=process.argv[2];
if (!['assigned','submission','acceptance','takeover','rejected-takeover','rejected-active-owner','review-created','review-settled'].includes(stage) || !process.send) throw Error('Use the owned crash test worker');
let main,worker,workerAgain,rootId,sessionId,checkId;
const submitted=Promise.withResolvers();
const working=Promise.withResolvers();
const f=await fixture({after(){}},{beforeModelResponse:async({key,done,body})=>{
 if(stage==='assigned'&&key===worker&&done===0){
  const state=(await f.request('_codebuddy/teams/status',{sessionId})).state;
  process.send({kind:'checkpoint',stage,root:f.root,sessionId,rootId,state});
  await new Promise(()=>{});
 }
 if(key===worker && done===3) submitted.resolve();
 if(key===workerAgain && done===1) {working.resolve();await new Promise(()=>{});}
 if(key!==main) return;
 if(done===2) await submitted.promise;
 if(stage==='rejected-active-owner' && done===9) await working.promise;
 if(done===(stage==='takeover'?5:6)) {
  checkId=body.messages.findLast(m=>m.role==='tool').tool_call_id;
  if(stage!=='takeover') f.plans.get(main)[6].arguments.checks=[{sessionId:rootId,callId:checkId}];
 }
 if(done===(stage==='submission'?2:stage==='review-created'?3:stage==='rejected-takeover'?9:stage==='rejected-active-owner'?10:stage==='takeover'?6:7)) {
  const state=(await f.request('_codebuddy/teams/status',{sessionId})).state;
  process.send({kind:'checkpoint',stage,root:f.root,sessionId,rootId,state});
  await new Promise(()=>{});
 }
}});
process.send({kind:'created',root:f.root});
await f.store.update(s=>{s.toolPermissions={write:'always_allow',pwsh:'always_allow',bash:'always_allow'};},['toolPermissions']);
const role=await f.saveRole({capabilities:'inherit',skills:[],tools:[]});
({sessionId}=await f.request('session/new',{cwd:f.root,mcpServers:[]}));
rootId=f.host.driver.nativeSessionId(sessionId);
const ref={id:role.id,revision:role.revision};
const {teams:[team]}=await f.request('_codebuddy/teams/save-batch',{operationId:randomUUID(),teams:[{
 id:randomUUID(),revision:0,name:'Crash boundary',avatar:'🔬',main:{id:'main',role:ref},members:[{id:'worker',role:ref}]}]});
await f.request('_codebuddy/teams/select',{sessionId,id:team.id,revision:team.revision,expectedRevision:0,collaboration:'workgroup'});
worker=f.plan(stage==='assigned'?[{name:'write',arguments:{file_path:'artifact.txt',content:'WRITE ONCE'}}]:[
 {name:'team_task_update',arguments:{task_id:'task-1',expected_revision:1,action:'claim'}},
 {name:'write',arguments:{file_path:'artifact.txt',content:'WRITE ONCE'}},
 {name:'team_task_submit',arguments:{task_id:'task-1',expected_revision:2,artifacts:['artifact.txt'],summary:'Ready for check'}},
]);
const output=join(f.root,'artifact.txt');
workerAgain=f.plan([{name:'team_task_update',arguments:{task_id:'task-3',expected_revision:1,action:'claim'}}]);
main=f.plan(stage==='assigned'?[
 {name:'team_task_create',arguments:{subject:'Assigned before execution',description:'artifact.txt must be written once'}},
 {name:'subagent',arguments:{member:'worker',task_id:'task-1',prompt:worker,teamSize:2}},
]:[
 {name:'team_task_create',arguments:{subject:'Artifact',description:'artifact.txt must equal WRITE ONCE'}},
 {name:'subagent',arguments:{member:'worker',prompt:worker,teamSize:2}},
 ...(stage.startsWith('review-')?[
 {name:'team_task_review',arguments:{target:'lead',task_ids:['task-1'],message:'Check the exact artifact content independently.'}},
 {name:'team_task_get',arguments:{task_id:'task-2'}},
 ]:[
 {name:'team_task_create',arguments:{subject:'Verification',description:'Check actual artifact content'}},
 {name:'team_task_update',arguments:{task_id:'task-2',expected_revision:1,action:'claim'}},
 ]),
 {name:process.platform==='win32'?'pwsh':'bash',arguments:{command:process.platform==='win32'
  ?`if ([IO.File]::ReadAllText('${output.replaceAll("'","''")}') -ne 'WRITE ONCE') { throw 'Mismatch' }`
  :`test "$(cat '${output}')" = 'WRITE ONCE'`}},
 ...(stage==='takeover'?[]:[{name:'team_task_verify',arguments:({body})=>({task_id:'task-1',expected_revision:3,verdict:'passed',review:'Actual artifact equals WRITE ONCE.',checks:[body.messages.findLast(m=>m.role==='tool').tool_call_id],remaining_issues:[],coverage:[{requirement:'artifact.txt must equal WRITE ONCE',status:'passed'}]})}]),
 stage==='takeover'
  ?{name:'team_task_reassign',arguments:{task_id:'task-1',expected_revision:3,target:'lead',reason:'Continue existing artifact without replay'}}
  :{name:'team_task_accept',arguments:{task_id:'task-1',expected_revision:3,review:'Actual file checked independently',checks:[]}},
 ...(stage==='rejected-takeover'?[
  {name:'team_task_reassign',arguments:{task_id:'task-1',expected_revision:4,target:'lead',reason:'Must reject takeover of a completed task'}},
  {name:'team_task_update',arguments:{task_id:'task-1',expected_revision:4,action:'reopen'}},
 ]:[]),
 ...(stage==='rejected-active-owner'?[
  {name:'team_task_create',arguments:{subject:'Unrelated ongoing work',description:'Keep working independently of the completed artifact'}},
  {name:'send_message',arguments:{target:'worker',message:workerAgain}},
  {name:'team_task_reassign',arguments:{task_id:'task-1',expected_revision:4,target:'lead',reason:'This invalid completed-task request must not stop unrelated work'}},
 ]:[]),
]);
await f.prompt(sessionId,main);
throw Error('Crash checkpoint did not stop the worker');

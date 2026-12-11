import test from 'node:test';
import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {readFile,realpath,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {openStore} from '../store.mjs';
import {Compat} from '../compat.mjs';
import {createHarnessDriver} from '../harness/index.mjs';
import {createConversationDriver} from '../conversation-driver.mjs';

for(const stage of ['assigned','submission','acceptance','takeover','rejected-takeover','rejected-active-owner','review-created','review-settled']) test(`hard exit after ${stage} preserves evidence without replay`,{timeout:60000},async t=>{
 const child=fork(fileURLToPath(new URL('./fixtures/team-crash-worker.mjs',import.meta.url)),[stage],
  {windowsHide:true,stdio:['ignore','ignore','pipe','ipc'],execArgv:[]});
 let root,host,stderr='';
 child.stderr.on('data',chunk=>{stderr=(stderr+chunk).slice(-12000);});
 const closed=once(child,'close');
 t.after(async()=>{
  if(child.exitCode===null && child.signalCode===null) child.kill('SIGKILL');
  await closed;
  await host?.close();
  if(root){assert.equal(dirname(root),await realpath(tmpdir()));assert.ok(basename(root).startsWith('codebuddy-role-member-'));await rm(root,{recursive:true,force:true});}
 });
 const checkpoint=await new Promise((resolve,reject)=>{
  child.on('message',message=>{if(message.kind==='created')root=message.root;if(message.kind==='checkpoint')resolve(message);});
  child.once('error',reject);
  child.once('exit',code=>reject(Error(`Worker exited before checkpoint (${code}): ${stderr}`)));
 });
 const before=checkpoint.state.tasks.find(task=>task.id==='task-1');
 if(stage==='assigned'){assert.equal(before.status,'in_progress');assert.equal(before.revision,2);assert.equal(before.submission,null);}
 if(stage==='submission') assert.ok(before.submission);
 if(stage==='acceptance') assert.equal(before.acceptanceCurrent,true);
 if(stage.startsWith('review-')) {
  const activity=checkpoint.state.tasks.find(task=>task.id==='task-2');
  assert.deepEqual(activity.reviewActivity.sources,[{taskId:'task-1'}]);
  assert.equal(activity.status,stage==='review-created'?'in_progress':'completed');
  assert.equal(activity.reviewSettlementCurrent,stage==='review-settled');
 }
 if(stage==='takeover') assert.ok(before.handoff);
 if(stage==='rejected-takeover') {
  assert.equal(before.status,'pending');
  assert.equal(before.revision,5);
  assert.equal(before.handoff,null,'Rejected takeover must not attach a handoff to the later reopen revision');
 }
 if(stage==='rejected-active-owner') {
  assert.equal(before.acceptanceCurrent,true);
  assert.equal(checkpoint.state.members.find(member=>member.role==='teammate').status,'running',
    'A rejected takeover of old work must not stop the member doing unrelated work');
 }
 child.kill('SIGKILL'); await closed;
 const store=await openStore(join(root,'host'));
 const native=await createHarnessDriver({dataDir:join(root,'native'),cwd:root});
 host=new Compat(store,createConversationDriver(native,store));
 await host.initialize();
 const connection={sessionIds:new Set(),notify(){},async ask(){throw Error('Cold inspection must not execute');}};
 const {state}=await host.request('_codebuddy/teams/status',{sessionId:checkpoint.sessionId},connection);
 const restored=state.tasks.find(task=>task.id==='task-1');
 assert.deepEqual(restored,before);
 if(stage.startsWith('review-')) assert.deepEqual(state.tasks.find(task=>task.id==='task-2'),checkpoint.state.tasks.find(task=>task.id==='task-2'),
  'Activity classification and settlement must survive actual process termination without rewriting history');
 if(stage==='assigned')await assert.rejects(readFile(join(root,'artifact.txt')),{code:'ENOENT'});
 else assert.equal(await readFile(join(root,'artifact.txt'),'utf8'),'WRITE ONCE');
 const members=state.members.filter(member=>member.role==='teammate');
 assert.equal(members.length,1);
 const history=await native.history(members[0].id);
 assert.equal(history.events.filter(e=>e.type==='tool/call'&&e.data.name==='write').length,stage==='assigned'?0:1);
 if(stage==='assigned'){
  // Cold status is observation only. Loading the root lets the native roster
  // reconcile its interrupted provisioning without executing the saved work.
  await native.listTools(checkpoint.rootId);
  let reconciled;
  for(let attempt=0;attempt<100;attempt++){
   reconciled=(await host.request('_codebuddy/teams/status',{sessionId:checkpoint.sessionId},connection)).state;
   if(!reconciled.members.some(member=>member.status==='provisioning'))break;
   await delay(20);
  }
  assert.equal(reconciled.members.filter(member=>['active','running','busy','provisioning'].includes(member.status)).length,0);
  assert.deepEqual(reconciled.tasks.find(task=>task.id==='task-1'),before);
  await assert.rejects(readFile(join(root,'artifact.txt')),{code:'ENOENT'});
 }else assert.equal(state.members.filter(member=>['active','running','busy','provisioning'].includes(member.status)).length,0);
 const rootHistory=await native.history(checkpoint.rootId);
 assert.equal(rootHistory.events.filter(e=>e.type==='plugin:codebuddy/team-delivery'&&e.data.kind===
  (stage.startsWith('rejected')||stage==='takeover'?'handoff':stage==='review-created'?'review-activity':stage==='review-settled'?'review-settlement':stage)).length,stage==='assigned'||stage.startsWith('rejected')?0:1);
});

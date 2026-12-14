import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {createHarnessDriver} from '../harness/index.mjs';

async function fixture(t,{coordination=false}={}){
 const root=await mkdtemp(join(tmpdir(),'codebuddy-goal-wait-'));
 const childGate=Promise.withResolvers(),parentIdle=Promise.withResolvers(),parentAcknowledged=Promise.withResolvers();
 const controller=new AbortController();
 let driver,sessionId,pending,closing,parentCalls=0,childCalls=0,released=false,reportWritten=false,completed=false,acknowledged=false;
 const server=createServer(async(req,res)=>{
  let raw='';for await(const part of req)raw+=part;
  const request=JSON.parse(raw);
  const users=request.messages.filter(m=>m.role==='user').map(m=>JSON.stringify(m.content)).join('\n');
  const child=users.includes('WAIT_CHILD')&&!users.includes('WAIT_PARENT');
  const emit=(delta,reason)=>{res.writeHead(200,{'content-type':'text/event-stream'});res.end(
   'data: '+JSON.stringify({id:'wait-fixture',choices:[{index:0,delta,finish_reason:null}]})+'\n\n'+
   'data: '+JSON.stringify({id:'wait-fixture',choices:[{index:0,delta:{},finish_reason:reason}]})+'\n\ndata: [DONE]\n\n');};
  const call=(name,args,id='call-'+parentCalls+'-'+childCalls)=>emit({tool_calls:[{index:0,id,type:'function',function:{name,arguments:JSON.stringify(args)}}]},'tool_calls');
  if(child){
   childCalls++;
   if(coordination&&childCalls===1){call('send_message',{agent_id:sessionId,message:'NEED_PARENT_REPLY: write ack.txt while I work.'});return;}
   await childGate.promise;
   if(res.destroyed)return;
   if(childCalls===(coordination?2:1))call('write',{file_path:'member.txt',content:'confirmed member output'});
   else emit({content:'Member output delivered.'},'stop');
   return;
  }
  parentCalls++;
  if(parentCalls===1)call('subagent',{description:'worker',prompt:'WAIT_CHILD: write member.txt once.'});
  else if(coordination&&!acknowledged&&users.includes('NEED_PARENT_REPLY')){acknowledged=true;call('write',{file_path:'ack.txt',content:'Parent helped before child settled.'},'parent-ack');}
  else if(!released)emit({content:'Waiting for the running member.'},'stop');
  else if(!users.includes('<goal_round>'))emit({content:'Member settled; report still needs delivery.'},'stop');
  else if(!reportWritten){reportWritten=true;call('write',{file_path:'REPORT.md',content:'Both artifacts delivered after member completion.'});}
  else if(!completed){completed=true;const goal=await driver.getGoal(sessionId);call('update_goal',{goal_id:goal.id,revision:goal.revision,action:'complete'});}
  else emit({content:'Goal completed with both outputs.'},'stop');
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{
  released=true;childGate.resolve();controller.abort();
  if(closing)await closing;
  else {await pending?.catch(()=>{});await driver?.close();}
  server.closeAllConnections();await new Promise(r=>server.close(r));
  assert.ok(resolve(root).startsWith(resolve(tmpdir())+sep));await rm(root,{recursive:true,force:true});
 });
 driver=await createHarnessDriver({dataDir:join(root,'state'),cwd:root});
 ({sessionId}=await driver.createSession({cwd:root,provider:{id:'fixture',baseUrl:`http://127.0.0.1:${server.address().port}/v1`},model:'fixture'}));
 pending=driver.prompt(sessionId,'WAIT_PARENT: delegate, then finish the report in the next goal round.',{
  createGoal:{objective:'Deliver member.txt and REPORT.md without a human continuation.',maxGoalRounds:1},
  signal:controller.signal,onPermission:()=>true,onEvent(event){
   if(event.type==='harness_event'&&event.sessionId===sessionId&&event.event.type==='turn/end')parentIdle.resolve();
   if(event.type==='tool_result'&&event.sessionId===sessionId&&
    event.id==='parent-ack'&&!event.isError)parentAcknowledged.resolve();
  }
 });
 pending.catch(()=>{});
 await parentIdle.promise;
 return {root,driver,sessionId,pending,controller,parentAcknowledged:parentAcknowledged.promise,get parentCalls(){return parentCalls;},release(){released=true;childGate.resolve();},close(){return closing=driver.close();}};
}

test('running members consume no goal rounds; the remaining round completes delivery automatically',{timeout:20000},async t=>{
 const f=await fixture(t);
 // Let the idle/flush scheduling path run while the actual model request for
 // the child remains gated. The old driver spends its only round here.
 await delay(180);
 const waiting=await f.driver.getGoal(f.sessionId);
 assert.equal(waiting.roundsStarted,0,'Waiting for child work must not consume continuation capacity');
 assert.equal(waiting.phase,'active');
 assert.equal(f.parentCalls,2,'No redundant parent model call while its child is still working');
 f.release();await f.pending;
 const goal=await f.driver.getGoal(f.sessionId),history=await f.driver.history(f.sessionId);
 assert.equal(goal.phase,'complete');assert.equal(goal.roundsStarted,1);
 assert.equal(await readFile(join(f.root,'member.txt'),'utf8'),'confirmed member output');
 assert.match(await readFile(join(f.root,'REPORT.md'),'utf8'),/Both artifacts/);
 assert.equal(history.events.filter(e=>e.type==='user/message'&&e.data.source.kind==='user').length,1);
 assert.equal(history.events.filter(e=>e.type==='user/message'&&e.data.source.kind==='goal'&&e.data.source.round>0).length,1);
});

test('pausing during member work prevents a stale goal round after settlement',{timeout:20000},async t=>{
 const f=await fixture(t),goal=await f.driver.getGoal(f.sessionId);
 await f.driver.controlGoal(f.sessionId,{action:'pause',goalId:goal.id,revision:goal.revision});
 f.release();await f.pending;
 const paused=await f.driver.getGoal(f.sessionId);
 assert.equal(paused.phase,'paused');assert.equal(paused.roundsStarted,0);
 await assert.rejects(readFile(join(f.root,'REPORT.md')),{code:'ENOENT'});
});

test('cancelling while waiting for a member drains the request without scheduling a round',{timeout:20000},async t=>{
 const f=await fixture(t);f.controller.abort();
 const result=await f.pending;
 assert.equal(result.stopReason,'cancelled');
 const goal=await f.driver.getGoal(f.sessionId);
 assert.equal(goal.activation,'disarmed');assert.equal(goal.roundsStarted,0);
 assert.equal(f.parentCalls,2);
});

test('goal edits during child execution are checkpointed before the remaining round',{timeout:20000},async t=>{
 const f=await fixture(t),goal=await f.driver.getGoal(f.sessionId);
 await f.driver.controlGoal(f.sessionId,{action:'edit',goalId:goal.id,revision:goal.revision,objective:'Deliver both artifacts and verify the updated objective.'});
 f.release();await f.pending;
 const finished=await f.driver.getGoal(f.sessionId);
 assert.equal(finished.phase,'complete');assert.equal(finished.roundsStarted,1);
 assert.equal(finished.objective,'Deliver both artifacts and verify the updated objective.');
});

test('host shutdown releases the goal wait while a child request is still pending',{timeout:20000},async t=>{
 const f=await fixture(t);
 await f.close();
 assert.equal(f.parentCalls,2);
});

test('a child coordination message can wake its parent while automatic goal rounds wait',{timeout:20000},async t=>{
 const f=await fixture(t,{coordination:true});
 await f.parentAcknowledged;
 assert.equal(await readFile(join(f.root,'ack.txt'),'utf8'),'Parent helped before child settled.');
 await assert.rejects(readFile(join(f.root,'member.txt')),{code:'ENOENT'});
 assert.equal((await f.driver.getGoal(f.sessionId)).roundsStarted,0);
 f.release();await f.pending;
 assert.equal((await f.driver.getGoal(f.sessionId)).phase,'complete');
});

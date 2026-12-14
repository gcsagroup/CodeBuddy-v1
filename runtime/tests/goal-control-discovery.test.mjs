import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname,basename} from 'node:path';
import {createHarnessDriver} from '../harness/index.mjs';

for(const denied of [false,true])test(`native goal controls survive tool discovery and continuation (denied=${denied})`,{timeout:30000},async t=>{
 const root=await mkdtemp(join(tmpdir(),'codebuddy-goal-controls-'));
 const requests=[];let driver,sessionId,read=false,finished=false;
 const server=createServer(async(req,res)=>{
  let raw='';for await(const chunk of req)raw+=chunk;
  const body=JSON.parse(raw);requests.push(body);
  const names=body.tools?.map(t=>t.function.name)??[];
  let delta={content:'Delivery finished.'},reason='stop';
  // First yield exercises the native goal continuation and per-turn discovery
  // reset. Only call a tool that was actually offered to this model request.
  if(requests.length>1&&names.includes('update_goal')&&!finished){
   const goal=await driver.getGoal(sessionId);
   const name=read?'update_goal':'get_goal';
   if(names.includes(name)){
    const args=read?{goal_id:goal.id,revision:goal.revision,action:'complete'}:{};
    finished=read;read=true;
    delta={tool_calls:[{index:0,id:'call-'+requests.length,type:'function',function:{name,arguments:JSON.stringify(args)}}]};reason='tool_calls';
   }
  }
  res.writeHead(200,{'content-type':'text/event-stream'});
  res.end('data: '+JSON.stringify({id:'fixture',choices:[{index:0,delta,finish_reason:null}]})+'\n\n'+
   'data: '+JSON.stringify({id:'fixture',choices:[{index:0,delta:{},finish_reason:reason}]})+'\n\ndata: [DONE]\n\n');
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{await driver?.close();server.closeAllConnections();await new Promise(r=>server.close(r));
  assert.equal(dirname(root),tmpdir());assert.ok(basename(root).startsWith('codebuddy-goal-controls-'));await rm(root,{recursive:true,force:true});});
 driver=await createHarnessDriver({dataDir:join(root,'state'),cwd:root});
 ({sessionId}=await driver.createSession({cwd:root,provider:{id:'fixture',baseUrl:`http://127.0.0.1:${server.address().port}/v1`},model:'fixture',
  options:denied?{toolFilter:{deny:['update_goal']}}:{}}));
 await driver.prompt(sessionId,'Deliver the fixture and finish the existing goal.',{
  createGoal:{objective:'Finish the fixture delivery.',maxGoalRounds:1},onPermission:()=>false});
 assert.ok(requests.length>=2,'Exercise a real native continuation');
 for(const request of requests){
  const names=request.tools?.map(t=>t.function.name)??[];
  assert.ok(names.includes('get_goal'),'A goal exists: reading its authoritative state must be visible');
  assert.equal(names.includes('update_goal'),!denied,'Lifecycle visibility must still respect explicit denial');
 }
 const goal=await driver.getGoal(sessionId);
 assert.equal(goal.phase==='complete',!denied);
 if(!denied)assert.equal(goal.roundsStarted,1,'The continuation must settle rather than burn the remaining round budget');
});

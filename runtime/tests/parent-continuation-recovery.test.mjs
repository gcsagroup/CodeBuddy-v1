import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve, sep} from 'node:path';
import {createHarnessDriver} from '../harness/index.mjs';

test('parent settlement continuation recovers a reasoning-only stop without repeating child writes', {timeout:30000}, async t=>{
  const root=await mkdtemp(join(tmpdir(),'codebuddy-parent-recovery-'));
  const parentYielded=Promise.withResolvers();
  let parentCalls=0,childCalls=0,resumed=0,driver;
  const lifecycle=[];
  const shell = process.platform === 'win32' ? 'pwsh' : 'bash';
  const command = (process.platform === 'win32' ? "Write-Output 'known failure'\nexit 7" : "printf 'known failure\\n'\nexit 7") + '\n# ' + 'long diagnostic '.repeat(30);
  const server=createServer(async(req,res)=>{
    let raw='';for await(const part of req)raw+=part;
    const request=JSON.parse(raw);
    const child=request.messages.some(m=>m.role==='user'&&JSON.stringify(m.content).includes('RECOVERY_CHILD')) &&
      !request.messages.some(m=>m.role==='user'&&JSON.stringify(m.content).includes('RECOVERY_PARENT'));
    const emit=(delta,reason)=>{
      res.writeHead(200,{'content-type':'text/event-stream'});
      res.end('data: '+JSON.stringify({id:'fixture',choices:[{index:0,delta,finish_reason:null}]})+
        '\n\ndata: '+JSON.stringify({id:'fixture',choices:[{index:0,delta:{},finish_reason:reason}]})+'\n\ndata: [DONE]\n\n');
    };
    const call=(name,args,id)=>emit({tool_calls:[{index:0,id,type:'function',function:{name,arguments:JSON.stringify(args)}}]},'tool_calls');
    if(child){
      childCalls++;
      await parentYielded.promise;
      if(childCalls===1)call('write',{file_path:'member.txt',content:'child effect exactly once'},'member-write');
      else if(childCalls===2)call(shell,{command},'member-check');
      else emit({content:'Child artifact written.'},'stop');
      return;
    }
    parentCalls++;
    if(parentCalls===1)call('subagent',{description:'writer',prompt:'RECOVERY_CHILD: Write member.txt once.'},'spawn');
    else if(parentCalls===2) {emit({content:'Waiting for the child.'},'stop');}
    else {
      resumed++;
      if(resumed===1)emit({reasoning:'Now inspect the artifact.]<]minimax[>[<tool_call><invoke name="write">not an actual tool call</invoke></tool_call>'},'stop');
      else if(resumed===2)call('write',{file_path:'REPORT.md',content:'Verified continuation recovered.'},'parent-report');
      else emit({content:'Both artifacts delivered.'},'stop');
    }
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  t.after(async()=>{
    parentYielded.resolve();await driver?.close();server.closeAllConnections();await new Promise(r=>server.close(r));
    assert.ok(resolve(root).startsWith(resolve(tmpdir())+sep));await rm(root,{recursive:true,force:true});
  });
  driver=await createHarnessDriver({dataDir:join(root,'state'),cwd:root});
  const {sessionId}=await driver.createSession({cwd:root,provider:{id:'fixture',baseUrl:`http://127.0.0.1:${server.address().port}/v1`,
    retryPolicy:{mode:'normal',maxRetries:2,backoff:{initialDelayMs:1,maxDelayMs:1,jitterRatio:0}}},model:'fixture'});
  await driver.prompt(sessionId,'RECOVERY_PARENT: Delegate a child, then write REPORT.md after its notification.',{
    onPermission:()=>true,onEvent(event){
      if(['subagent_start','subagent_end'].includes(event.type))lifecycle.push(event);
      if(event.type==='harness_event'&&event.event.type==='turn/end')parentYielded.resolve();
    }
  });
  const history=await driver.history(sessionId);
  assert.equal(await readFile(join(root,'member.txt'),'utf8'),'child effect exactly once');
  assert.equal(await readFile(join(root,'REPORT.md'),'utf8'),'Verified continuation recovered.');
  assert.deepEqual(history.events.filter(e=>e.type==='llm/retry').map(e=>e.data.failure.code),['EMPTY_RESPONSE']);
  assert.ok(history.events.filter(e=>e.type==='turn/start').length>=2,'The response must be a new native notification turn');
  assert.equal(history.events.filter(e=>e.type==='tool/call'&&e.data.name==='subagent').length,1);
  assert.equal(history.events.filter(e=>e.type==='tool/call'&&e.data.name==='write').length,1);
  const [member]=await driver.listSubagentChildren(sessionId),h=await driver.history(member.id);
  assert.equal(h.events.filter(e=>e.type==='tool/call'&&e.data.name==='write').length,1);
  const contexts=history.events.filter(e=>e.type==='user/message'&&e.data.source?.kind==='runtime-context')
    .flatMap(e=>e.data.source.sections??[]).filter(s=>s.name==='codebuddy:subagent-turns');
  const compact=contexts.map(s=>s.text).find(s=>s.includes('member-check'));
  assert.ok(compact,'The parent must still see the committed child receipt');
  const snapshot=JSON.parse(compact.slice(compact.indexOf('{')));
  const receipt=snapshot.children.flatMap(c=>c.delivery?.receipts??[]).find(r=>r.callId==='member-check');
  assert.equal(receipt.kind,'process');
  assert.equal(receipt.command.length,120);
  assert.equal(receipt.commandTruncated,true);
  assert.equal(receipt.exit,7,'Projection must preserve failures');
  assert.match(receipt.errorOutput,/known failure/);
  const original=h.events.find(e=>e.type==='tool/result'&&e.data.message.toolCallId==='member-check');
  assert.equal(original.data.meta.codebuddyDelivery.command,command,'Native proof stays complete');
  assert.deepEqual(lifecycle.map(e=>e.type),['subagent_start','subagent_end']);
  assert.equal(lifecycle[0].runId,lifecycle[1].runId,'Forward the native activation pair across child disposal');
  assert.equal(lifecycle[1].stopReason,'completed');
});

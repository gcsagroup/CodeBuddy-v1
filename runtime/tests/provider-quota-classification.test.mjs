import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {createHarnessDriver} from '../harness/index.mjs';
import {workStatusUpdates} from '../work-status.mjs';
import {replyToNoActionReview} from '../harness/test/review-fixture.mjs';

const quota={message:'token plan entitlement exhausted',type:'quota_exceeded_error',code:'8'};
const scenarios=[
  {name:'observed flat SenseNova quota response',body:quota,status:429,code:'QUOTA',retries:0},
  {name:'nested structured quota independent of message wording',body:{error:{...quota,message:'PRIVATE_PROVIDER_DETAIL'}},status:429,code:'QUOTA',retries:0},
  {name:'ordinary request throttling still retries',body:{error:{type:'rate_limit_error',code:'8',message:'Request rate exceeded'}},status:429,code:'RATE_LIMIT',retries:1},
  {name:'quota type mentioned only in message is not structured evidence',body:{error:{type:'unknown',code:'8',message:'quota_exceeded_error'}},status:429,code:'RATE_LIMIT',retries:1},
  {name:'authentication status retains precedence',body:quota,status:401,code:'AUTH',retries:0},
];

for(const scenario of scenarios)test(scenario.name,{timeout:30000},async t=>{
  const root=await mkdtemp(path.join(tmpdir(),'codebuddy-provider-quota-'));
  const requests=[];
  let online=false,effects=0;
  const server=createServer(async(req,res)=>{
    let raw='';for await(const chunk of req)raw+=chunk;
    const body=JSON.parse(raw);
    if(replyToNoActionReview(body,res))return;
    requests.push(body);
    if(requests.length===1){
      res.writeHead(200,{'content-type':'text/event-stream'});
      res.end('data: '+JSON.stringify({id:'fixture',choices:[{index:0,delta:{tool_calls:[{index:0,id:'checkpoint',type:'function',function:{name:'fixture_effect',arguments:'{}'}}]},finish_reason:'tool_calls'}]})+'\n\ndata: [DONE]\n\n');
    }else if(online){
      res.writeHead(200,{'content-type':'text/event-stream'});
      res.end('data: '+JSON.stringify({id:'continued',choices:[{index:0,delta:{content:'Existing checkpoint retained.'},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n');
    }else res.writeHead(scenario.status,{'content-type':'application/json'}).end(JSON.stringify(scenario.body));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const driver=await createHarnessDriver({dataDir:path.join(root,'state'),cwd:root});
  t.after(async()=>{
    await driver.close();
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    await rm(root,{recursive:true,force:true});
  });
  const sessionId=randomUUID();
  await driver.createSession({sessionId,cwd:root,model:'quota-fixture',provider:{id:'quota-fixture',baseUrl:`http://127.0.0.1:${server.address().port}/v1`,apiKey:'ISOLATED_TEST_KEY',retryPolicy:{mode:'normal',maxRetries:1,backoff:{initialDelayMs:5,maxDelayMs:5,jitterRatio:0}}}});
  await driver.configureSession(sessionId,{tools:[{name:'fixture_effect',description:'Write one isolated checkpoint',inputSchema:{type:'object',properties:{}},async execute(){effects++;await writeFile(path.join(root,'checkpoint.txt'),'completed');return{written:true};}}]});
  const project=workStatusUpdates({sessionId}),statuses=[];
  await assert.rejects(driver.prompt(sessionId,'Write the checkpoint then continue.',{onPermission:()=>true,onEvent:event=>statuses.push(...project(event))}),error=>error.code===scenario.code);
  const history=await driver.history(sessionId);
  assert.equal(history.events.filter(event=>event.type==='llm/retry').length,scenario.retries);
  assert.equal(requests.length,2+scenario.retries);
  assert.equal(history.events.at(-1).data.reason.kind,'error');
  assert.equal(history.events.at(-1).data.reason.error.code,scenario.code);
  assert.match(statuses.at(-1).status.message,scenario.code==='QUOTA'?/额度不足/:scenario.code==='RATE_LIMIT'?/请求受限/:/认证|密钥|登录/);
  assert.doesNotMatch(statuses.at(-1).status.message,/PRIVATE_PROVIDER_DETAIL|ISOLATED_TEST_KEY/);
  assert.equal(await readFile(path.join(root,'checkpoint.txt'),'utf8'),'completed');
  online=true;
  assert.equal((await driver.prompt(sessionId,'Continue without repeating the checkpoint.')).stopReason,'end_turn');
  assert.equal(effects,1);
  assert.ok(requests.at(-1).messages.some(message=>message.role==='tool'&&message.tool_call_id==='checkpoint'));
  assert.ok(requests.every(request=>request.model==='quota-fixture'),'Recovery must not switch model');
});

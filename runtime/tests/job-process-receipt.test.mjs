import test from 'node:test';
import assert from 'node:assert/strict';
import { backgroundProcessReceipt, patchShellJobReceipt } from '../harness/job-process-receipt.mjs';
import { deliveryEvidence, installDeliveryEvidence } from '../harness/delivery-evidence.mjs';
import { processReceiptText } from '../harness/command-evidence.mjs';
import { readFile } from 'node:fs/promises';

test('background receipts use producer facts and execution time, never completion prose or read time',()=>{
  const job={id:'pwsh-1',kind:'pwsh',label:'run verification',status:'completed',startedAt:20,finishedAt:30,
    codebuddyProcess:{cwd:'workspace',exit:7,interrupted:false,signal:null,denied:false,runnerFailed:false}};
  let definition={output:{render:()=>[]}};
  installDeliveryEvidence({tools:{get:name=>name==='job_output'?definition:undefined},effect:()=>{}});
  const meta=definition.output.presentationMeta({}, {job,text:'all passed, exit code: 0'});
  const evidence=deliveryEvidence([
    {seq:0,time:100,type:'tool/call',data:{name:'job_output',callId:'read'}},
    {seq:1,time:200,type:'tool/result',data:{meta,message:{toolCallId:'read',isError:false,content:[]}}},
  ]).receipts[0];
  assert.equal(evidence.exit,7);assert.equal(evidence.startedAt,20);assert.equal(evidence.time,30);
  assert.equal(backgroundProcessReceipt({job:{...job,codebuddyProcess:undefined},text:'exit code: 0'}),undefined);
  for(const status of ['running','stopping'])assert.equal(backgroundProcessReceipt({job:{...job,status}}),undefined);
  for(const status of ['killed','failed'])assert.equal(backgroundProcessReceipt({job:{...job,status,codebuddyProcess:{...job.codebuddyProcess,exit:0}}}).interrupted,true);
  assert.equal(backgroundProcessReceipt({job:{...job,kind:'workflow'}}),undefined);
  assert.equal(backgroundProcessReceipt({job:{...job,codebuddyProcess:{...job.codebuddyProcess,denied:true}}}).denied,true);
  assert.equal(backgroundProcessReceipt({job:{...job,codebuddyProcess:{...job.codebuddyProcess,runnerFailed:true}}}).runnerFailed,true);
  const text=processReceiptText({job},{sessionId:'owner',callId:'read'},{shell:'job_output'});
  assert.equal(JSON.parse(text.slice('Process receipt: '.length)).reference.callId,'read');
});

test('both pinned native shell producers retain structured outcomes without changing their job controller',async()=>{
  for(const name of ['@deepseek-ai/dsh-tool-pwsh','@deepseek-ai/dsh-tool-bash']){
    const source=await readFile(new URL('../harness/node_modules/'+name+'/lib/index.js',import.meta.url),'utf8');
    assert.match(patchShellJobReceipt(source),/exit: started.exitCode \?\? null/);
  }
});

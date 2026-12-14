import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {createHarnessDriver} from '../harness/index.mjs';
// The production entry must finish installing SDK hooks before this helper
// links dsh-llm. Static sibling imports can load it during entry initialization.
const {deliveryEvidence} = await import('../harness/delivery-evidence.mjs');

test('two invalid child drafts stop at native blocked boundary without write or a third child model call', {timeout:30000}, async t=>{
 const root=await mkdtemp(join(tmpdir(),'codebuddy-summary-budget-'));let calls=0,driver;
 const server=createServer(async(req,res)=>{
  let raw='';for await(const chunk of req)raw+=chunk;
  const request=JSON.parse(raw);
  const parent=JSON.stringify(request.messages).includes('BUDGET_PARENT');
  if(!parent)calls++;
  const tool=parent ? !request.messages.some(m=>m.role==='tool') : calls<=2;
  const delta=tool?{tool_calls:[{index:0,id:parent?'spawn':'draft'+calls,type:'function',function:{name:parent?'subagent':'inspect_agent_delivery',arguments:JSON.stringify(parent?{description:'draft',prompt:'BUDGET_CHILD: Validate a short draft before writing.'}:{summary:'too long',maxChars:2})}}]}:{content:'Child delivery remains incomplete.'};
  res.writeHead(200,{'content-type':'text/event-stream'});
  res.end('data: '+JSON.stringify({id:'fixture',choices:[{index:0,delta,finish_reason:null}]})+'\n\ndata: '+JSON.stringify({id:'fixture',choices:[{index:0,delta:{},finish_reason:tool?'tool_calls':'stop'}]})+'\n\ndata: [DONE]\n\n');
 });await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{await driver?.close();server.closeAllConnections();await new Promise(r=>server.close(r));assert.ok(resolve(root).startsWith(resolve(tmpdir())+ '\\') || resolve(root).startsWith(resolve(tmpdir())+'/'));await rm(root,{recursive:true,force:true});});
 driver=await createHarnessDriver({dataDir:join(root,'state'),cwd:root});
 const {sessionId}=await driver.createSession({cwd:root,provider:{id:'fixture',baseUrl:`http://127.0.0.1:${server.address().port}/v1`},model:'fixture'});
 await driver.prompt(sessionId,'BUDGET_PARENT: Delegate to one child and wait for its result.',{onPermission:()=>true});
 const [child]=await driver.listSubagentChildren(sessionId);let history;
 for(let i=0;i<200;i++){history=await driver.history(child.id);if(history.events.some(e=>e.type==='turn/end'))break;await delay(20);}
 assert.equal(history.events.findLast(e=>e.type==='turn/end')?.data.reason.kind,'blocked',JSON.stringify(history.events.filter(e=>e.type==='tool/result').map(e=>e.data)));
 const checks=history.events.filter(e=>e.type==='tool/result'&&e.data.meta?.codebuddySummaryCheck);
 assert.equal(checks.length,2);
 assert.equal(checks[1].data.meta.codebuddySummaryCheck.correctionBudgetExhausted,true);
 assert.equal(history.events.filter(e=>e.type==='tool/call').length,2);
 const evidence=deliveryEvidence(history.events);
 assert.equal(evidence.receipts.at(-1).kind,'summary-validation');
 assert.equal(evidence.receipts.at(-1).correctionBudgetExhausted,true);
 assert.equal(evidence.receipts.at(-1).maxChars,2);
});

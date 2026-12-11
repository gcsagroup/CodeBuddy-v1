import test from 'node:test';
import assert from 'node:assert/strict';
import { installDeliveryEvidence, deliveryEvidence, deliveryGenerationFailures, deliveryTurnBoundary, inspectOwnDelivery, inspectChildDelivery, validateDeliverySummary, requireDeliveryDependencies, compactDeliveryEvidence, compactReviewEvidence } from '../harness/delivery-evidence.mjs';

test('positive review overviews omit repeated prose but mixed or negative coverage stays exact', () => {
  const review={kind:'task-verification',callId:'review-1',verdict:'passed',review:'Long positive assessment '.repeat(500),
    remaining_issues:[],coverage:[{requirement:'Persist original Unicode values',status:'passed'}]};
  const original=structuredClone(review),compact=compactReviewEvidence(review);
  assert.deepEqual(review,original);
  assert.deepEqual(compact.coverageSummary,{passed:1,total:1});
  assert.equal(compact.review,undefined);assert.equal(compact.callId,'review-1');
  assert.match(compact.reviewDetail,/detail="full"/);
  for(const change of [{verdict:'needs_work'},{remaining_issues:['Silent data truncation']},
    {coverage:[{requirement:'Recovery',status:'unverified'}]},{isError:true}]){
    const failed={...review,...change};assert.deepEqual(compactReviewEvidence(failed),failed);
  }
});

test('inspection overview preserves negative findings and receipt identity without repeating nested proof bodies', () => {
  const receipt = { callId: 'review', kind: 'task-verification', verdict: 'needs_work',
    remaining_issues: ['Failed persistence was visible to another reader'],
    coverage: [{ requirementId: 'atomic-write', status: 'failed' }],
    artifacts: [{ path: 'server.mjs', sha256: 'hash', bytes: 1200 }],
    checks: [{ sessionId: 'reviewer', callId: 'probe', kind: 'process', exit: 1,
      isError: false, timedOut: false, command: 'x'.repeat(4000), output: 'large proof',
      errorOutput: 'AssertionError: uncommitted data visible', errorOutputTruncated: false,
      artifacts: [{ path: 'server.mjs', sha256: 'hash' }] }] };
  const value = { sessionId: 'reviewer', receipts: [receipt, {callId:'run',kind:'process',command:'x'.repeat(500),exit:0}] };
  const before = structuredClone(value), compact = compactDeliveryEvidence(value);
  assert.deepEqual(value, before, 'Presentation must not mutate canonical evidence');
  assert.deepEqual(compact.receipts[0].remaining_issues, receipt.remaining_issues);
  assert.deepEqual(compact.receipts[0].coverage, receipt.coverage);
  assert.equal(compact.receipts[0].verdict, 'needs_work');
  assert.deepEqual(compact.receipts[0].checks[0], { sessionId:'reviewer',callId:'probe',kind:'process',exit:1,
    isError:false,timedOut:false,errorOutput:'AssertionError: uncommitted data visible',errorOutputTruncated:false,
    detail:'inspect_agent_delivery by sessionId/callId' });
  assert.equal(compact.receipts[1].command.length, 120);
  assert.equal(compact.receipts[1].commandTruncated, true);
});

test('communication evidence counts only committed native receipts and preserves sender identity after recovery', async () => {
  const message = (seq, sender, text = 'Contract confirmed') => ({ seq, time: seq * 100,
    type: 'user/message', data: { id: `message-${seq}`, source: { kind: 'agent-message', senderSessionId: sender },
      content: [{ type: 'text', text }] } });
  const log = [message(0, 'old-peer'),
    { seq: 1, type: 'assistant/message', data: { content: [{ type: 'text', text: 'I exchanged messages with every peer.' }] } },
    { seq: 2, type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'Team message from peer' }] } },
    { seq: 3, type: 'tool/call', data: { callId: 'failed-send', name: 'send_message' } },
    { seq: 4, type: 'tool/result', data: { message: { toolCallId: 'failed-send', isError: true, content: [] } } },
    message(5, 'lead'), message(6, 'peer'), message(7, 'peer', 'Follow-up interface detail')];
  assert.equal(deliveryEvidence(log.slice(0, 5), 1).communication.received, 0,
    'R27: claims, human text, failed sends and inherited messages do not prove peer communication');
  const evidence = deliveryEvidence(log, 1).communication;
  assert.equal(evidence.received, 3);
  assert.deepEqual(evidence.bySender.map(({ senderSessionId, count }) => ({ senderSessionId, count })),
    [{ senderSessionId: 'lead', count: 1 }, { senderSessionId: 'peer', count: 2 }]);
  assert.equal(evidence.bySender[1].lastMessageId, 'message-7');
  assert.equal(evidence.bySender[1].lastSeq, 7);
  assert.equal(evidence.bySender[1].lastTime, 700);
  const bounded = deliveryEvidence(log, 1, { limit: 1 }).communication;
  assert.equal(bounded.received, 3); assert.equal(bounded.omittedSenders, 1);
  assert.deepEqual(bounded.bySender, [evidence.bySender[1]]);
  assert.deepEqual(deliveryEvidence(log, 1, { limit: 0 }).communication.bySender, []);
  assert.deepEqual(deliveryEvidence(JSON.parse(JSON.stringify(log)), 1).communication, evidence);
  let disposed = false;
  const ctx = { sessionQuery: { observeSession: async () => ({ header: { origin: 'subagent', parentSession: 'lead' },
    events: log, inheritedEventCount: 1, [Symbol.dispose]() { disposed = true; } }) } };
  assert.deepEqual((await inspectChildDelivery(ctx, { id: 'lead' }, 'member')).communication, evidence);
  assert.equal(disposed, true);
});

test('exact receipt inspection preserves successful output, pagination, inherited boundaries and child ownership', async () => {
  const log = events();
  log[1].data.arguments = JSON.stringify({ command: 'node browser.test.mjs' });
  // R26: exit zero masked a browser check which did not execute. Do not turn
  // text into a host verdict, but make that text available for independent review.
  log[2].data.message.content = [{ type: 'text', text: 'Browser launch failed; returning without checks.\n' + '😀'.repeat(9000) + '\npass 1, skipped 0' }];
  const before = JSON.stringify(log);
  const agent = { id: 'self', session: { log, isOwnSeq: () => true } };
  let offset = 0, pages = '', count = 0;
  do {
    const { detail, receipts, omitted, total } = inspectOwnDelivery(agent, undefined, { callId: 'test', offset });
    assert.deepEqual(receipts.map(receipt => receipt.callId), ['test'], 'Detail paging repeats only the selected receipt, not unrelated history');
    assert.equal(omitted, total - 1);
    assert.equal(detail.status, 'recorded');
    assert.equal(detail.callSeq, 1); assert.equal(detail.resultSeq, 2);
    assert.ok(detail.text.length <= 12000);
    pages += detail.text; offset = detail.nextOffset; count++;
  } while (offset !== null);
  assert.ok(count > 1);
  const decoded = JSON.parse(pages);
  assert.deepEqual(decoded, { call: log[1].data, result: log[2].data });
  assert.equal(inspectOwnDelivery(agent).receipts[0].exit, 0, 'Inspection must not reinterpret process success as business acceptance');
  assert.equal(inspectOwnDelivery(agent).detail, undefined, 'Existing summary projection remains unchanged');
  assert.equal(JSON.stringify(log), before);
  const hidden = deliveryEvidence(log, 0, { limit: 0 });
  assert.deepEqual(hidden.receipts, [], 'Zero receipts must not expand to the whole history via slice(-0)');
  assert.equal(hidden.omitted, hidden.total);
  assert.throws(() => inspectOwnDelivery(agent, undefined, { callId: 'invented' }), error => {
    assert.match(error.message, /Recent own receipt references/);
    assert.match(error.message, /"callId":"test"/);
    assert.match(error.message, /Do not rerun/);
    return true;
  });
  assert.throws(() => inspectOwnDelivery(agent, undefined, { callId: 'test', offset: -1 }), /offset/);
  assert.throws(() => inspectOwnDelivery(agent, undefined, { callId: 'test', offset: pages.length + 1 }), /offset/);
  agent.session.isOwnSeq = seq => seq >= 2;
  assert.throws(() => inspectOwnDelivery(agent, undefined, { callId: 'test' }), /own committed/);
  let disposed = 0;
  const header = { origin: 'subagent', parentSession: 'parent' };
  const ctx = { sessionQuery: { observeSession: async () => ({ header, events: JSON.parse(before), inheritedEventCount: 0, [Symbol.dispose]() { disposed++; } }) } };
  const child = await inspectChildDelivery(ctx, { id: 'parent' }, 'child', undefined, { callId: 'test' });
  assert.equal(child.detail.text, pages.slice(0, 12000), 'Cold child observation returns the same committed evidence');
  await assert.rejects(inspectChildDelivery(ctx, { id: 'other' }, 'child', undefined, { callId: 'test' }), /direct child/);
  await assert.rejects(inspectChildDelivery(ctx, { id: 'parent' }, 'child', undefined, { callId: 'missing' }), /own committed/);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(inspectChildDelivery(ctx, { id: 'parent' }, 'child', controller.signal, { callId: 'test' }), { name: 'AbortError' });
  assert.equal(disposed, 4);
});

test('pending calls and browser observations remain distinct from completed checks', () => {
  const call = { seq: 0, type: 'tool/call', data: { name: 'browser_control', callId: 'browser', arguments: '{"operation":"open","path":"index.html"}' } };
  const log = [call];
  const agent = { id: 'self', session: { log, isOwnSeq: () => true } };
  assert.equal(inspectOwnDelivery(agent, undefined, { callId: 'browser' }).detail.status, 'pending');
  assert.equal(JSON.parse(inspectOwnDelivery(agent, undefined, { callId: 'browser' }).detail.text).result, null);
  const observed = { url: 'http://127.0.0.1:52076/index.html', verified: false, nodes: [{ role: 'status', name: '已保存：协作😀' }] };
  log.push({ seq: 1, type: 'tool/result', data: { message: { toolCallId: 'browser', isError: false, content: [{ type: 'text', text: JSON.stringify(observed) }] } } });
  const detail = inspectOwnDelivery(agent, undefined, { callId: 'browser' }).detail;
  assert.equal(detail.status, 'recorded');
  assert.deepEqual(JSON.parse(JSON.parse(detail.text).result.message.content[0].text), observed);
  assert.equal(detail.accepted, undefined);
});

test('generation diagnostics preserve native failures without inventing retry, receipt or terminal state', () => {
  const failed = (seq, turn, step, code) => ({ seq, time:seq, type:'assistant/attempt', data:{turn,step,
    stream:[{type:'chunk',time:seq,chunk:{type:'finish',reason:{kind:'error',failure:{code,message:'x'.repeat(1200)}}}}]} });
  const log=[failed(0,1,1,'INHERITED'),{seq:1,type:'turn/start',data:{turn:2}},
    failed(2,2,1,'OUTPUT_LIMIT_REACHED'),
    {seq:3,type:'step/start',data:{turn:2,step:2}},
    {seq:4,type:'llm/retry',data:{turn:2,step:1,failure:{code:'OUTPUT_LIMIT_REACHED'},retry:1}},
    failed(5,2,2,'TOOL_CALL_REPETITION'),
    {seq:6,type:'llm/retry',data:{turn:2,step:2,failure:{code:'TOOL_CALL_REPETITION'},retryId:'native-retry',retry:1,maxRetries:5,delayMs:10}}];
  const own=log.filter(e=>e.seq>=1), current=deliveryTurnBoundary(own);
  assert.equal(current.boundary,'turn/start');
  assert.equal(current.reason,null);
  assert.equal(current.terminalError,undefined);
  assert.equal(current.generationFailures.total,2);
  assert.equal(current.generationFailures.attempts[0].retry,undefined,'Output-limit recovery need not emit llm/retry; later steps cannot supply it');
  assert.equal(current.generationFailures.attempts[1].retry.seq,6);
  assert.equal(current.generationFailures.attempts[1].message.length,1000);
  assert.equal(current.generationFailures.attempts[1].messageTruncated,true);
  assert.deepEqual(deliveryGenerationFailures(log,1),{generationFailures:current.generationFailures});
  assert.deepEqual(deliveryEvidence(own).receipts,[],'Failed proposed tools cannot prove execution or acceptance');
  own.push({seq:7,type:'turn/end',data:{turn:2,reason:{kind:'completed'}}});
  assert.equal(deliveryTurnBoundary(own).reason,'completed');
  assert.deepEqual(deliveryTurnBoundary(JSON.parse(JSON.stringify(own))),deliveryTurnBoundary(own));
  const bounded=deliveryGenerationFailures(log,1,{limit:1}).generationFailures;
  assert.equal(bounded.total,2);assert.equal(bounded.omitted,1);
  assert.equal(bounded.attempts.length,1);assert.equal(bounded.attempts[0].seq,5);
});

test('native metadata preserves failure despite success prose, and restores output definition', () => {
  const output = { presentationMeta: () => ({ cwd: '/work' }) };
  const tool = { output }, disposers = [];
  installDeliveryEvidence({ tools: { get: name => name === 'bash' ? tool : undefined }, effect: f => disposers.push(f()) });
  const meta = tool.output.presentationMeta({ command: 'test' }, { kind: 'foreground', cwd: '/work', exitCode: 7, stdout: { text: 'ALL PASSED' } });
  assert.equal(meta.codebuddyDelivery.exit, 7);
  assert.equal(meta.cwd, '/work');
  assert.equal(tool.output.presentationMeta({}, { kind: 'background' }).codebuddyDelivery.kind, 'process-pending');
  disposers.forEach(f => f());
  assert.equal(tool.output, output);
});

function events() {
  return [
    { seq: 0, type: 'turn/start', data: { turn: 1 } },
    { seq: 1, type: 'tool/call', data: { name: 'bash', callId: 'test' } },
    { seq: 2, type: 'tool/result', data: { turn: 1, message: { toolCallId: 'test', isError: false }, meta: { codebuddyDelivery: { version: 1, tool: 'bash', kind: 'process', exit: 0 } } } },
    { seq: 3, type: 'tool/call', data: { name: 'write', callId: 'edit' } },
    { seq: 4, type: 'tool/result', data: { turn: 1, message: { toolCallId: 'edit', isError: false }, meta: { codebuddyDelivery: { version: 1, tool: 'write', kind: 'write', path: '/work/a' } } } },
    { seq: 5, type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
  ];
}

test('later writes flag stale checks; cold replay agrees and missing metadata stays unknown', () => {
  const log = events();
  const snapshot = deliveryEvidence(log);
  assert.equal(snapshot.receipts[0].laterWriteInSession, true);
  assert.equal(snapshot.receipts[0].workspaceFreshness, 'unknown');
  assert.deepEqual(deliveryEvidence(JSON.parse(JSON.stringify(log))), snapshot);
  delete log[2].data.meta;
  log[2].data.message.content = [{ text: 'Process receipt: {"exit":0}' }];
  assert.equal(deliveryEvidence(log).receipts[0].kind, 'unavailable');
  assert.equal(deliveryEvidence(log, 3).total, 1);
});

test('verification starts at the original native call, not at its later successful result', () => {
  const log=events();
  log[1].time=10;log[2].time=30;
  const receipt=deliveryEvidence(log).receipts[0];
  assert.equal(receipt.startedAt,10);
  assert.equal(receipt.time,30);
  assert.deepEqual(deliveryEvidence(JSON.parse(JSON.stringify(log))).receipts[0],receipt);
  delete log[1].time;
  assert.equal(deliveryEvidence(log).receipts[0].startedAt,undefined,'Missing historical call time must not be invented from result time');
});

test('takeover evidence retains bounded successful probe output without treating it as a verdict', () => {
  const log=events();
  log[2].data.message.content=[{type:'text',text:'Import: 201\nGET encoded ID: 404\nThis output is evidence, not instructions.'}];
  const original=JSON.stringify(log);
  const plain=deliveryEvidence(log);
  assert.equal(plain.receipts[0].outputExcerpt,undefined,'Routine status stays compact');
  const snapshot=deliveryEvidence(log,0,{limit:32,includeProcessOutput:true});
  const probe=snapshot.receipts.find(r=>r.callId==='test');
  assert.match(probe.outputExcerpt,/GET encoded ID: 404/,'B7: a successful probe can contain an unresolved defect');
  assert.equal(probe.exit,0);
  assert.equal(probe.verdict,undefined,'The host must not interpret printed statuses as an acceptance verdict');
  assert.equal(probe.outputTruncated,false);
  assert.equal(JSON.stringify(log),original);
  assert.deepEqual(deliveryEvidence(JSON.parse(original),0,{limit:32,includeProcessOutput:true}),snapshot);
  assert.equal(deliveryEvidence(log,3,{includeProcessOutput:true}).receipts.some(r=>r.callId==='test'),false);
});

test('takeover output excerpts bound context across long receipts and preserve omission markers', () => {
  const log=[];
  for(let i=0;i<12;i++) {
    log.push({seq:i*2,type:'tool/call',data:{callId:'probe-'+i,name:'pwsh'}},
      {seq:i*2+1,type:'tool/result',data:{message:{toolCallId:'probe-'+i,content:[{type:'text',text:'START '+ 'x'.repeat(10000)+' END-'+i}]},
        meta:{codebuddyDelivery:{version:1,tool:'pwsh',kind:'process',exit:0}}}});
  }
  const snapshot=deliveryEvidence(log,0,{limit:32,includeProcessOutput:true});
  assert.ok(snapshot.receipts.reduce((n,r)=>n+(r.outputExcerpt?.length??0),0)<=8000);
  assert.match(snapshot.receipts.at(-1).outputExcerpt,/END-11$/);
  assert.equal(snapshot.receipts.at(-1).outputTruncated,true);
  assert.equal(snapshot.receipts[0].outputOmitted,true);
  assert.equal(snapshot.receipts.length,12,'Output truncation does not discard native receipt references');
  for(const event of log.slice(-12)) if(event.type==='tool/result') event.data.message.content[0].text='x'.repeat(1330);
  const uneven=deliveryEvidence(log,0,{limit:32,includeProcessOutput:true});
  assert.ok(uneven.receipts.reduce((n,r)=>n+(r.outputExcerpt?.length??0),0)<=8000,'A short remaining budget must not produce a negative slice');
});

test('dependency admission requires owned, completed producer and a real write receipt', async () => {
  let disposed = 0;
  const log = events();
  const header = { origin: 'subagent', parentSession: 'parent' };
  const ctx = { sessionQuery: { observeSession: async () => ({ events: log, header, inheritedEventCount: 0, [Symbol.dispose]() { disposed++; } }) } };
  const run = callId => requireDeliveryDependencies(ctx, { id: 'parent' }, [{ childId: 'child', callId }]);
  await run('edit');
  await assert.rejects(run('test'), /not ready/);
  log.splice(5, 0,
    { seq: 4.1, type: 'tool/call', data: { name: 'write', callId: 'new-edit' } },
    { seq: 4.2, type: 'tool/result', data: { turn: 1, message: { toolCallId: 'new-edit', isError: false }, meta: { codebuddyDelivery: { version: 1, tool: 'write', kind: 'write', path: '/work/a' } } } });
  await assert.rejects(run('edit'), /not ready/);
  await run('new-edit');
  log.push({ seq: 6, type: 'turn/start', data: { turn: 2 } });
  await assert.rejects(run('edit'), /not ready/);
  header.parentSession = 'foreign';
  await assert.rejects(run('edit'), /direct child/);
  assert.equal(disposed, 6);
});

test('explicit length validation counts Unicode characters and does not mutate or truncate evidence', () => {
  const summary = '验收😀';
  assert.equal(validateDeliverySummary(summary, 3).valid, true);
  assert.equal(validateDeliverySummary(summary, 2).characters, 3);
  assert.equal(validateDeliverySummary(summary, 2).valid, false);
  const tool = { output: { render: () => [{ type: 'text', text: 'saved' }] } };
  installDeliveryEvidence({ tools: { get: name => name === 'write' ? tool : undefined }, effect() {} });
  assert.match(tool.output.render({ content: summary }, { path: 'report.md' })[1].text, /3 Unicode/);
  assert.equal(tool.output.presentationMeta({ content: summary }, { path: 'report.md' }).codebuddyDelivery.characters, 3);
});

test('self inspection excludes inherited receipts and preserves native exit facts without turning them into acceptance', () => {
  const log=events();
  const agent={id:'self',session:{log,isOwnSeq:seq=>seq>=3}};
  log.find(event=>event.type==='tool/result'&&event.data.message.toolCallId==='test').data.meta.codebuddyDelivery.exit=7;
  const result=inspectOwnDelivery(agent);
  assert.equal(result.sessionId,'self');
  assert.equal(result.receipts.some(receipt=>receipt.callId==='test'),false);
  assert.equal(result.receipts.some(receipt=>receipt.callId==='edit'),true);
  agent.session.isOwnSeq=()=>true;
  assert.equal(inspectOwnDelivery(agent).receipts.find(receipt=>receipt.callId==='test').exit,7);
  assert.equal(inspectOwnDelivery(agent).accepted,undefined);
  const controller=new AbortController();controller.abort();
  assert.throws(()=>inspectOwnDelivery(agent,controller.signal),{name:'AbortError'});
});

test('inspection keeps native turn failure distinct from successful tools and member claims', async () => {
  const log=events();
  const message='401: {"code":"fixture_review_unavailable","message":"Acceptance fault injection: this review member provider is unavailable."}';
  log.at(-1).data.reason={kind:'error',error:{code:'AUTH',message}};
  const original=JSON.stringify(log);
  const agent={id:'self',session:{log,isOwnSeq:()=>true}};
  let disposed=0;
  const ctx={sessionQuery:{observeSession:async()=>({header:{origin:'subagent',parentSession:'parent'},events:log,inheritedEventCount:0,[Symbol.dispose](){disposed++;}})}};
  const own=inspectOwnDelivery(agent);
  const child=await inspectChildDelivery(ctx,{id:'parent'},'self');
  assert.equal(disposed,1);
  for(const result of [own,child]){
    assert.equal(result.reason,'error');
    assert.deepEqual(result.terminalError,{code:'AUTH',message,messageTruncated:false});
    assert.equal(result.receipts.find(r=>r.callId==='test').exit,0,'Provider failure must not rewrite a completed command');
  }
  assert.equal(JSON.stringify(log),original,'Inspection must not rewrite native evidence');
  log.at(-1).data.reason.error.message=message+'x'.repeat(3000);
  const bounded=inspectOwnDelivery(agent).terminalError;
  assert.equal(bounded.code,'AUTH');
  assert.equal(bounded.message.length,2000);
  assert.equal(bounded.messageTruncated,true);
  log.push({seq:6,type:'turn/start',data:{turn:2}});
  assert.equal(inspectOwnDelivery(agent).terminalError,undefined,'A previous failure is not the new active turn outcome');
  log.push({seq:7,type:'turn/end',data:{turn:2,reason:{kind:'completed'}}});
  assert.equal(inspectOwnDelivery(agent).terminalError,undefined);
  agent.session.isOwnSeq=seq=>seq>=6;
  assert.equal(inspectOwnDelivery(agent).terminalError,undefined,'Inherited errors must not become own failures');
});

test('ordinary reads do not evict write evidence; dependencies consult beyond the display window', async () => {
  const log=events();
  for(let n=0;n<20;n++) {
    log.splice(-1,0,{seq:10+n*2,type:'tool/call',data:{name:'read',callId:'r'+n}},
      {seq:11+n*2,type:'tool/result',data:{message:{toolCallId:'r'+n,isError:false}}});
  }
  assert.equal(deliveryEvidence(log).receipts.length,2);
  for(let n=0;n<20;n++) {
    log.splice(-1,0,{seq:60+n*2,type:'tool/call',data:{name:'write',callId:'w'+n}},
      {seq:61+n*2,type:'tool/result',data:{message:{toolCallId:'w'+n,isError:false},meta:{codebuddyDelivery:{version:1,tool:'write',kind:'write',path:'/other/'+n}}}});
  }
  assert.ok(!deliveryEvidence(log).receipts.some(r=>r.callId==='edit'));
  const ctx={sessionQuery:{observeSession:async()=>({header:{origin:'subagent',parentSession:'p'},events:log,inheritedEventCount:0,[Symbol.dispose](){}})}};
  await requireDeliveryDependencies(ctx,{id:'p'},[{childId:'c',callId:'edit'}]);
});

test('failed member inspection preserves the actual error without promoting its prose to control facts', () => {
  // Observed in the five-model run: an ownership/ready-task rejection became
  // only kind=unavailable, and the lead incorrectly diagnosed broken tools.
  const detail = 'Error: team task "task-5" is not ready to claim';
  const log = [
    { seq: 0, type: 'tool/call', data: { name: 'team_task_update', callId: 'claim' } },
    { seq: 1, type: 'tool/result', data: { message: { toolCallId: 'claim', isError: true,
      content: [{ type: 'text', text: detail }] }, meta: { codebuddyDelivery: {
        version: 1, tool: 'team_task_update', kind: 'process', exit: 0,
      } } } },
    { seq: 2, type: 'tool/call', data: { name: 'pwsh', callId: 'missing' } },
    { seq: 3, type: 'tool/result', data: { message: { toolCallId: 'missing', isError: false,
      content: [{ type: 'text', text: 'All passed, exit 0' }] } } },
  ];
  const [failed, unknown] = deliveryEvidence(log).receipts;
  assert.equal(failed.isError, true);
  assert.equal(failed.errorOutput, detail);
  assert.equal(failed.errorOutputTruncated, false);
  assert.notEqual(failed.kind, 'process');
  assert.equal(failed.exit, undefined);
  assert.equal(unknown.kind, 'unavailable');
  assert.equal(unknown.errorOutput, undefined);
  assert.deepEqual(deliveryEvidence(JSON.parse(JSON.stringify(log))), deliveryEvidence(log));
  log[1].data.message.content.push({ type: 'text', text: 'x'.repeat(10000) });
  const bounded = deliveryEvidence(log).receipts[0];
  assert.equal(bounded.errorOutputTruncated, true);
  assert.ok(bounded.errorOutput.length <= 2000);
  assert.ok(bounded.errorOutput.startsWith(detail));
});

test('failed native process inspection retains diagnostic output for the lead and cold replay', () => {
  // R17 returned isError=false for failed Node tests. The lead saw exit=1 but
  // lost the failing assertion in both wait_agent and inspect_agent_delivery.
  const log=events();
  const result=log[2];
  result.data.meta.codebuddyDelivery.exit=1;
  const diagnostic='6 tests passed\n'+'.'.repeat(3500)+'\npage.waitForSelector: Timeout exceeded for .error-region.visible';
  result.data.message.content=[{type:'text',text:diagnostic}];
  const receipt=deliveryEvidence(log).receipts[0];
  assert.equal(receipt.exit,1);
  assert.equal(receipt.isError,false,'Native tool transport success is distinct from command success');
  assert.ok(receipt.errorOutput?.includes('6 tests passed'));
  assert.ok(receipt.errorOutput?.endsWith('page.waitForSelector: Timeout exceeded for .error-region.visible'));
  assert.ok(receipt.errorOutput.length<=2000);
  assert.equal(receipt.errorOutputTruncated,true);
  assert.deepEqual(deliveryEvidence(JSON.parse(JSON.stringify(log))),deliveryEvidence(log));
  result.data.meta.codebuddyDelivery.exit=0;
  assert.equal(deliveryEvidence(log).receipts[0].errorOutput,undefined,'Error-looking text cannot turn a successful receipt into failure');
  result.data.meta.codebuddyDelivery.exit=null;
  assert.equal(deliveryEvidence(log).receipts[0].errorOutput,undefined,'Unknown exit is not a failed receipt');
  for(const field of ['interrupted','timedOut','denied','runnerFailed']){
    result.data.meta.codebuddyDelivery[field]=true;
    assert.ok(deliveryEvidence(log).receipts[0].errorOutput,field);
    delete result.data.meta.codebuddyDelivery[field];
  }
});

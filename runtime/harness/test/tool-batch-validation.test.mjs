import test from 'node:test';
import assert from 'node:assert/strict';
import { markAgentLoopRequest } from '@deepseek-ai/dsh-llm';
import { installToolBatchValidation, createToolRepetitionObservation, SINGLE_CALL_RECOVERY_FINISH } from '../tool-batch-validation.mjs';

const calls = (count, repeated = false) => Array.from({ length: count }, (_, index) => [
  { type: 'block-start', index, blockType: 'tool-call' },
  { type: 'tool-call-delta', index, id: `call-${index}`, name: 'write', argumentsDelta: '{"file_path":' },
  { type: 'tool-call-delta', index, id: `call-${index}`, argumentsDelta: JSON.stringify(repeated ? 'same.txt' : `out-${index}.txt`) + ',"content":"same"}' },
  { type: 'block-end', index, block: { type: 'tool-call', id: `call-${index}`, name: 'write', arguments: JSON.stringify({file_path: repeated ? 'same.txt' : `out-${index}.txt`, content:'same'}) } },
]).flat();
const stop = { type: 'finish', reason: { kind: 'stop' } };

test('single-call recovery admits only a complete valid first call and closes upstream', async () => {
  let stream;
  const failure = { seq: 4, type: 'assistant/attempt', data: { stream: [{ type: 'chunk', time: 0,
    chunk: { type: 'finish', reason: { kind: 'error', failure: { code: 'TOOL_CALL_REPETITION' } } } }] } };
  const agent = { session: { log: [failure], isOwnSeq: () => true } };
  installToolBatchValidation({ agents: new Map([['root', agent]]),
    on(name, fn) { if (name === 'llm/stream') stream = fn; return () => {}; },
    systemPrompt: { context() { return () => {}; } },
  });
  const options = markAgentLoopRequest({ sessionId: 'root', tools: [{ name: 'write', parameters: {
    type: 'object', properties: { file_path: { type: 'string' }, content: { type: 'string' } },
    required: ['file_path', 'content'], additionalProperties: false,
  } }] });
  const run = async chunks => {
    let closed = false;
    const result = await Array.fromAsync(stream(options, async function* () {
      try { yield* chunks; } finally { closed = true; }
    }));
    assert.equal(closed, true);
    return result;
  };
  const accepted = await run([...calls(40, true), stop]);
  assert.equal(accepted.filter(c => c.type === 'block-end').length, 1);
  assert.deepEqual(accepted.at(-1).reason, { kind: SINGLE_CALL_RECOVERY_FINISH, sourceAttemptSeq: 4 });
  const incomplete = calls(1).slice(0, 2);
  assert.equal((await run([...incomplete, stop])).at(-1).reason.kind, 'error');
  const repaired = calls(1);
  repaired[2] = { ...repaired[2], argumentsDelta: '"unfinished' };
  assert.equal((await run([...repaired, stop])).at(-1).reason.kind, 'error', 'Adapter JSON repair cannot authorize execution');
  const badFields = calls(1);
  badFields[1].argumentsDelta = '{"private":"PRIVATE_BAD_ARGS"}';
  const invalid = (await run([...badFields, stop])).at(-1);
  assert.match(invalid.reason.failure.message, /Required keys: file_path, content/);
  assert.doesNotMatch(invalid.reason.failure.message, /PRIVATE_BAD_ARGS/);
  const unknown = calls(1).map(c => c.type === 'block-end' ? { ...c, block: { ...c.block, name: 'missing' } } : c.name ? { ...c, name: 'missing' } : c);
  assert.equal((await run([...unknown, stop])).at(-1).reason.kind, 'error');
  assert.deepEqual(await run([stop]), [stop], 'Text-only completion remains a native model decision');
  const controller = new AbortController(); controller.abort();
  await assert.rejects(Array.fromAsync(stream(markAgentLoopRequest({ ...options, signal: controller.signal }), async function* () { yield* calls(1); })), { name: 'AbortError' });
  agent.session.log.push({ seq: 5, type: 'step/start' });
  assert.deepEqual(await run([...calls(3), stop]), [...calls(3), stop], 'A new step restores ordinary batches');
});
test('repeated recovery in an ordinary team is bounded, expires on new instructions and never executes a rejected proposal', async () => {
  const log = [];
  const agent = {session:{log,isOwnSeq:()=>true}};
  let stream;
  installToolBatchValidation({ agents:new Map([['root',agent]]),
    on(name,fn) { if(name==='llm/stream') stream=fn; return ()=>{}; },
    systemPrompt:{context(){return ()=>{};}},
  },()=>true);
  const options = markAgentLoopRequest({sessionId:'root',tools:[{name:'write',parameters:{type:'object'}}]});
  const run = () => Array.fromAsync(stream(options,async function*(){yield* calls(3);yield stop;}));
  const record = (type,reason) => log.push({seq:log.length,type,data:{stream:[
    {type:'chunk',time:1,chunk:{type:'finish',reason}}
  ]}});
  for (const seq of [0,2]) {
    record('assistant/attempt',{kind:'error',failure:{code:'TOOL_CALL_REPETITION'}});
    record('assistant/message',{kind:SINGLE_CALL_RECOVERY_FINISH,sourceAttemptSeq:seq});
    if (seq===0) assert.equal((await run()).at(-1).reason.kind,'stop');
  }
  const recovered=await run();
  assert.equal(recovered.at(-1).reason.sourceAttemptSeq,2);
  assert.equal(recovered.filter(c=>c.type==='block-end').length,1);
  record('assistant/message',recovered.at(-1).reason);
  assert.equal((await run()).at(-1).reason.sourceAttemptSeq,2);
  log.push({seq:5,type:'user/message',data:{source:{kind:'user'}}});
  assert.equal((await run()).at(-1).reason.kind,'stop');
  log.pop();
  record('assistant/message',recovered.at(-1).reason);
  assert.equal((await run()).at(-1).reason.kind,'stop');

  log.length = 0;
  record('assistant/attempt',{kind:'error',failure:{code:'TOOL_CALL_REPETITION'}});
  log[0].data.stream.unshift(...Array.from({length:8},(_,index)=>({type:'chunk',time:0,
    chunk:{type:'tool-call-delta',index,name:'edit',id:'edit-'+index,argumentsDelta:'{}'}})));
  record('assistant/message',{kind:SINGLE_CALL_RECOVERY_FINISH,sourceAttemptSeq:0});
  assert.equal((await run()).at(-1).reason.sourceAttemptSeq,0);
  const packed = index => ({type:'tool-call-chunks',time0:1,index,dt:[1],id:'edit-'+index,name:'edit',args:['{','}']});
  log[0].data.stream.splice(0,8,...Array.from({length:8},(_,i)=>packed(i)));
  assert.equal((await run()).at(-1).reason.sourceAttemptSeq,0);
  log[0].data.stream[7] = packed(6);
  assert.equal((await run()).at(-1).reason.kind,'stop','split records for one call count once');
  log[0].data.stream[7] = packed(7);
  log.push({seq:2,type:'tool/result',data:{meta:{codebuddyDelivery:{kind:'process',exit:1}}}});
  assert.equal((await run()).at(-1).reason.kind,'stop');
  log.pop();
  for (let i=0;i<4;i++) record('assistant/message',{kind:SINGLE_CALL_RECOVERY_FINISH,sourceAttemptSeq:0});
  assert.equal((await run()).at(-1).reason.kind,'stop');
  for (let i=0;i<4;i++) {
    log.push({seq:log.length,type:'tool/result',data:{meta:{codebuddyDelivery:{kind:'write',tool:'edit'}}}});
    assert.equal((await run()).at(-1).reason.sourceAttemptSeq,0);
    record('assistant/message',{kind:SINGLE_CALL_RECOVERY_FINISH,sourceAttemptSeq:0});
  }
  assert.equal((await run()).at(-1).reason.kind,'stop');
});

test('distinct large batches pass while identical proposals recover before execution', async () => {
  let stream;
  installToolBatchValidation({ agents: new Map([['root', {}], ['child', {}]]),
    on(name, fn) { if (name === 'llm/stream') stream = fn; return () => {}; },
    systemPrompt: { context() { return () => {}; } },
  });
  const run = async (count, repeated = false, sessionId = 'root', marked = true) => {
    let closed = false;
    const options = marked ? markAgentLoopRequest({ sessionId }) : { sessionId };
    const chunks = await Array.fromAsync(stream(options, async function* () {
      try { yield* calls(count, repeated); yield stop; } finally { closed = true; }
    }));
    assert.equal(closed, true);
    return chunks;
  };
  assert.deepEqual(await run(152), [...calls(152), stop]);
  for (const session of ['root', 'child']) {
    const failed = await run(152, true, session);
    assert.equal(failed.at(-1).reason.failure.code, 'TOOL_CALL_REPETITION');
    assert.ok(failed.length < calls(9, true).length, 'Detect a growing loop before finish');
  }
  for (let stage = 0; stage < 12; stage++) assert.deepEqual(await run(7, true), [...calls(7, true), stop], 'Intentional repeats can continue in later responses');
  assert.deepEqual(await run(152, true, 'root', false), [...calls(152, true), stop], 'Auxiliary streams retain their own contract');
  assert.deepEqual(await run(152, true, 'unowned'), [...calls(152, true), stop]);
});

test('a burst of different objectives cannot open more goals before an active goal transitions', () => {
  const propose = (observe, index, name = 'create_goal') => observe({
    type: 'tool-call-delta', index, name, argumentsDelta: JSON.stringify({ objective: 'goal ' + index }),
  });
  const ordinary = createToolRepetitionObservation();
  const active = createToolRepetitionObservation({ activeGoal: true });
  for (let i = 0; i < 20; i++) {
    assert.equal(propose(ordinary, i), false);
    assert.equal(propose(active, i, 'write'), false);
  }
  for (let i = 20; i < 27; i++) assert.equal(propose(active, i), false);
  assert.equal(propose(active, 27, 'update_goal'), false);
  for (let i = 28; i < 35; i++) assert.equal(propose(active, i), false);
  assert.equal(propose(active, 35), true);
});

test('competing edits of the same original spans recover, independent replacements and anchor reuse survive', () => {
  const editSchema = { type: 'object', required: ['file_path', 'old_string', 'new_string'] };
  const observe = createToolRepetitionObservation({ editSchema });
  let index = 0;
  const edit = (old_string, new_string, file_path = 'tests.mjs') => {
    const args = JSON.stringify({ file_path, old_string, new_string });
    const block = { type: 'tool-call', name: 'edit', arguments: args };
    assert.equal(observe({ type: 'tool-call-delta', index, name: 'edit', argumentsDelta: args.slice(0, -1) }), false);
    assert.equal(observe({ type: 'tool-call-delta', index, argumentsDelta: '}' }), false);
    assert.equal(observe({ type: 'block-end', index: index++, block }), false);
  };
  for (let i = 0; i < 30; i++) edit('source-' + i, 'replacement-' + i);
  for (let i = 0; i < 30; i++) edit('anchor', 'insert ' + i + '\nanchor');
  for (let i = 0; i < 30; i++) edit('same', 'change ' + i, i + '.mjs');
  for (let i = 0; i < 30; i++) edit(i % 2 ? 'B' : 'A', i % 2 ? 'A' : 'B', 'cycle-' + Math.floor(i / 8));
  for (let i = 0; i < 12; i++) {
    const args = JSON.stringify({ file_path: 'tests.mjs', old_string: 'assert ' + i % 4, new_string: 'version ' + i });
    assert.equal(observe({ type: 'block-end', index: index++, block: { type: 'tool-call', name: 'edit', arguments: args } }), i === 11);
  }
});

test('ordinary delegation rejects stacked waits, repeated no-op edits and relabelled identical shell batches', () => {
  const schema = { type: 'object' };
  const shellTool = { name:'bash', parameters:schema };
  for (const delegated of [false,true]) {
    for (const [name, args] of [
      ['wait_agent', [{}, {timeout_ms:60000}]],
      ['edit', ['x','y'].map(v => ({file_path:'a',old_string:v,new_string:v}))],
      ['bash', ['first','second','third'].map(description => ({command:'node check.mjs',description}))],
    ]) {
      const observe = createToolRepetitionObservation({delegated, waitSchema:schema, editSchema:schema, shellTool});
      for (const [index,value] of args.entries()) {
        const block = { type:'tool-call', name, arguments:JSON.stringify(value) };
        assert.equal(observe({type:'block-end',index,block}),delegated && index===args.length-1);
      }
    }
  }
});

test('a stream of different unadvertised tools stops before execution without limiting a valid catalog', () => {
  const offeredTools = new Set(Array.from({length:40},(_,i)=>'available'+i));
  const observe = createToolRepetitionObservation({ delegated:true, offeredTools });
  const propose = (index,name) => observe({ type:'tool-call-delta',index,name,argumentsDelta:'{}' });
  for (let i=0;i<40;i++) assert.equal(propose(i,'available'+i),false);
  for (let i=40;i<47;i++) assert.equal(propose(i,'unknown'+i),false);
  assert.equal(propose(47,'available2'),false);
  for (let i=48;i<=55;i++) assert.equal(propose(i,'unknown'+i),i===55);
});

test('ordinary receipt inspection stops invented ids but preserves real pages, children and fresh observations', async () => {
  const log = ['inherited','own'].map((callId,seq) => ({seq,type:'tool/call',data:{callId}}));
  const agent = {id:'worker',session:{log,isOwnSeq:seq=>seq>0}};
  let stream;
  installToolBatchValidation({agents:new Map([[agent.id,agent]]),tools:new Map(),
    on(name,fn){if (name==='llm/stream') stream=fn;return ()=>{};},
    systemPrompt:{context(){return ()=>{};}},
  },()=>true);
  const name='inspect_agent_delivery';
  const options=markAgentLoopRequest({sessionId:agent.id,tools:[{name,parameters:{type:'object'}}]});
  const run=async args=> {
    const chunks=await Array.fromAsync(stream(options,async function*() {
      for (const [index,arg] of args.entries())
        yield {type:'tool-call-delta',index,name,id:'query'+index,argumentsDelta:JSON.stringify(arg)};
      yield stop;
    }));
    return chunks.at(-1).reason;
  };
  const missing=[{callId:'missing-a'},{callId:'missing-b',childId:'worker'}];
  const pages=Array.from({length:20},(_,offset)=>({callId:'own',offset}));
  assert.equal((await run([...missing,{},...missing,...pages,...missing,{childId:'child',callId:'foreign'}])).kind,'stop');
  assert.equal((await run([...missing,{callId:'inherited'}])).failure.code,'TOOL_CALL_REPETITION');
  log.push({type:'tool/call',seq:2,data:{callId:'new'}});
  assert.equal((await run([...missing,{callId:'new'}])).kind,'stop');
  log.push({seq:3,type:'tool/call',data:{name,callId:'bad-lookup',arguments:'{"callId":"child-call"}'}},
    {seq:4,type:'tool/result',data:{message:{isError:true,toolCallId:'bad-lookup'}}});
  assert.equal((await run([{callId:'child-call'}])).failure.code,'TOOL_CALL_REPETITION');
  assert.equal((await run([{childId:'child',callId:'child-call'}])).kind,'stop');
  log.push({seq:5,type:'user/message',data:{source:{kind:'user'}}});
  assert.equal((await run([{callId:'child-call'}])).kind,'stop');
});

test('ordinary delegation stops speculative messages to one member but retains fan-out and later steps', () => {
  const messageSchema = { type:'object', required:['agent_id','message'] };
  const observe = () => createToolRepetitionObservation({ delegated:true, messageSchema });
  const send = (fn,index,agent_id,message) => {
    const args = JSON.stringify({ agent_id, message });
    const rejected = fn({ type:'tool-call-delta', index, name:'send_message', argumentsDelta:args });
    assert.equal(fn({ type:'block-end',index,block:{ type:'tool-call',name:'send_message',arguments:args } }),rejected);
    return rejected;
  };
  const batch = observe();
  for (let i=0;i<12;i++) assert.equal(send(batch,i,'worker-'+i,'check'),false);
  assert.equal(send(batch,12,'worker-3','correction'),false);
  assert.equal(send(batch,13,'worker-3','more'),true);
  const next = observe();
  assert.equal(send(next,0,'worker-3','check'),false);
  assert.equal(send(next,1,'worker-3','check'),true);
  const other = createToolRepetitionObservation({ delegated:false, messageSchema });
  for (let i=0;i<3;i++) assert.equal(send(other,i,'same','check'),false);
});

test('ordinary delegation catches speculative shell bursts without counting fragments, reads or other modes', () => {
  const shellTool = { name: 'pwsh', parameters: { type: 'object', required: ['command', 'description'] } };
  for (const delegated of [true, false]) {
    const observe = createToolRepetitionObservation({ shellTool, delegated });
    for (let i = 0; i < (delegated ? 8 : 16); i++) {
      const index = 2 * i;
      assert.equal(observe({ type: 'tool-call-delta', index, name: 'read', argumentsDelta: JSON.stringify({ file_path: 'test' + i }) }), false);
      const args = JSON.stringify({ command: 'node test' + i, description: 'Verify' });
      const stop = delegated && i === 7;
      assert.equal(observe({ type: 'tool-call-delta', index:index+1, name:'pwsh', argumentsDelta:args }), stop);
      assert.equal(observe({ type: 'block-end', index:index+1, block:{ type:'tool-call', name:'pwsh', arguments:args } }), stop);
    }
  }
});

test('a delegate editing distinct spans of one file waits for evidence without limiting cross-file batches', () => {
  const observe = createToolRepetitionObservation({ delegated:true, editSchema:{ type:'object' } });
  const edit = (index, file_path) => observe({ type:'tool-call-delta', index, name:'edit',
    argumentsDelta:JSON.stringify({ file_path, old_string:'before'+index, new_string:'after'+index }) });
  for (let i=0; i<40; i++) assert.equal(edit(i, i%2 ? 'a' : 'b'), false);
  for (let i=40; i<56; i++) assert.equal(edit(i,'spec'), i===55);
});

test('relabelled shell commands repeat only in the same execution context', () => {
  for (const name of ['pwsh', 'bash']) {
    const shellTool = { name, parameters: { type: 'object', required: ['command', 'description'] } };
    const observe = createToolRepetitionObservation({ shellTool });
    const run = (index, workdir) => observe({ type: 'tool-call-delta', name, index,
      argumentsDelta: JSON.stringify({ command: 'node check.mjs', description: 'Verify ' + index, workdir }) });
    for (let i = 0; i < 20; i++) assert.equal(run(i, 'project-' + i), false);
    for (let i = 20; i < 28; i++) assert.equal(run(i, 'same'), i === 27);
  }
});

test('a stream of no-op edits is detected even when every source span differs', () => {
  const observe = createToolRepetitionObservation({ editSchema: { type: 'object' } });
  for (let index = 0; index < 8; index++) {
    const source = 'test case ' + index;
    const args = JSON.stringify({ file_path: 'tests.mjs', old_string: source, new_string: source });
    assert.equal(observe({ type: 'tool-call-delta', index, name: 'edit', argumentsDelta: args }), index === 7);
  }
});

test('interleaved invalid edits are detected within one file only, even among independent valid changes', () => {
  const observe = createToolRepetitionObservation({ editSchema: { type: 'object' } });
  for (let index = 0; index < 64; index++) {
    const old_string = 'line ' + index;
    const new_string = index % 8 === 7 ? old_string : 'updated ' + index;
    const file_path = index < 24 ? 'a.mjs' : index < 32 ? 'b.mjs' : 'c.mjs';
    const args = JSON.stringify({ file_path, old_string, new_string });
    assert.equal(observe({ type: 'tool-call-delta', index, name: 'edit', argumentsDelta: args }), index === 63);
  }
});

test('discovery search bursts recover without limiting schema loads, mixed requests or pagination', () => {
  const observe = createToolRepetitionObservation({ discoverySchema: {type: 'object'}, editSchema: {type: 'object'} });
  let index = 0;
  const propose = (args) => observe({
    type: 'tool-call-delta', index: index++, name: 'search_mcp_tools', argumentsDelta: JSON.stringify(args),
  });
  for (let i = 0; i < 40; i++) {
    assert.equal(propose({ query: 'topic', offset: i + 1 }), false);
    assert.equal(propose({ names: ['tool' + i] }), false);
    assert.equal(propose({ query: 'term ' + i }), false);
  }
  assert.equal(propose({ query: 'first', servers: ['other'] }), false);
  for (let i = 0; i < 15; i++) assert.equal(propose({ query: 'topic ' + i }), false);
  assert.equal(propose({ query: 'skills', kind: 'skills' }), false);
  for (let i = 0; i < 16; i++) assert.equal(propose({ query: 'new topic ' + i }), i === 15);
});

test('only canonical complete JSON matches, not path similarity or partial text', () => {
  const observe = createToolRepetitionObservation();
  const end = (index, name, args) => observe({ type: 'block-end', index, block: { type: 'tool-call', id: String(index), name, arguments: args } });
  for (let i = 0; i < 20; i++) assert.equal(end(i, 'write', JSON.stringify({ file_path: 'same.txt', content: String(i) })), false);
  for (let i = 20; i < 40; i++) assert.equal(end(i, 'write', '{"file_path":"same.txt"'), false);
  for (let i = 40; i < 47; i++) assert.equal(end(i, 'write', i % 2 ? '{"a":1,"nested":{"b":2,"c":3}}' : '{"nested":{"c":3,"b":2},"a":1}'), false);
  assert.equal(end(47, 'read', '{"a":1,"nested":{"b":2,"c":3}}'), false);
  assert.equal(end(48, 'write', '{"a":1,"nested":{"b":2,"c":3}}'), true);
});

test('failed-batch guidance is scoped to the current owned attempt, not successful calls or another turn', () => {
  let context;
  installToolBatchValidation({ agents: new Map(), on() { return () => {}; },
    systemPrompt: { context(value) { context = value.text; return () => {}; } },
  });
  const attempt = (count, kind = 'error') => ({ seq: 1, type: 'assistant/attempt', data: { stream: [
    ...Array.from({ length: count }, (_, index) => ({ type: 'chunk', time: index,
      chunk: { type: 'block-start', index, blockType: 'tool-call' } })),
    { type: 'chunk', time: count, chunk: { type: 'finish', reason: kind === 'error'
      ? { kind, failure: { code: 'TIMEOUT', message: 'private provider detail' } } : { kind } } },
  ] } });
  const render = (log, own = () => true) => context({ agent: { session: { log, isOwnSeq: own } } });
  assert.match(render([attempt(30)]), /smaller stages/);
  assert.doesNotMatch(render([attempt(30)]), /private provider detail/);
  assert.equal(render([attempt(1)]), '', 'A single failed call does not justify batch advice');
  assert.equal(render([attempt(30, 'aborted')]), '', 'Cancellation is not a recovery request');
  assert.equal(render([attempt(30)], () => false), '', 'Inherited failures belong to their own session');
  for (const type of ['assistant/message', 'step/start', 'turn/start', 'turn/end']) {
    assert.equal(render([attempt(30), { seq: 2, type }]), '', `${type} expires old generation advice`);
  }
});

test('output-limit recovery covers reasoning-only and single-tool failures without leaking into later steps', () => {
  let context;
  installToolBatchValidation({ agents: new Map(), on() { return () => {}; },
    systemPrompt: { context(value) { context = value.text; return () => {}; } },
  });
  for (const count of [0, 1]) {
    const event = { seq: 1, type: 'assistant/attempt', data: { stream: [
      ...Array.from({ length: count }, (_, index) => ({ type: 'chunk', time: index,
        chunk: { type: 'block-start', index, blockType: 'tool-call' } })),
      { type: 'chunk', time: 2, chunk: { type: 'finish', reason: { kind: 'error',
        failure: { code: 'OUTPUT_LIMIT_REACHED', message: 'provider private diagnostic' } } } },
    ] } };
    const render = log => context({ agent: { session: { log, isOwnSeq: () => true } } });
    const advice = render([event]);
    assert.match(advice, /one bounded implementation or check/);
    assert.match(advice, /earlier successful receipts and files remain valid/);
    assert.doesNotMatch(advice, /provider private diagnostic/);
    assert.equal(render([event, { seq: 2, type: 'step/start' }]), '');
    assert.equal(render([event, { seq: 2, type: 'turn/end' }]), '');
  }
});

test('repetition feedback identifies rejected calls, bounds arguments and excludes reasoning', () => {
  let context;
  installToolBatchValidation({ agents: new Map(), on() { return () => {}; },
    systemPrompt: { context(value) { context = value.text; return () => {}; } },
  });
  const stream = [
    { type: 'chunk', time: 0, chunk: { type: 'block-start', index: 100, blockType: 'reasoning' } },
    { type: 'reasoning-chunks', time0: 0, index: 100, dt: [0], texts: ['PRIVATE_ATTEMPT_REASONING'] },
    ...calls(7, true).map(chunk => ({ type: 'chunk', time: 1, chunk })),
    { type: 'chunk', time: 2, chunk: { type: 'finish', reason: { kind: 'error', failure: { code: 'TOOL_CALL_REPETITION' } } } },
  ];
  const render = () => context({ agent: { session: { isOwnSeq: () => true,
    log: [{ seq: 1, type: 'assistant/attempt', data: { stream } }] } } });
  const feedback = render();
  assert.match(feedback, /"tool":"write","count":7/);
  assert.match(feedback, /same.txt/);
  assert.doesNotMatch(feedback, /PRIVATE_ATTEMPT_REASONING/);
  for (const record of stream) if (record.chunk?.type === 'block-end')
    record.chunk.block.arguments = JSON.stringify({content: 'x'.repeat(10000)});
  assert.ok(render().length < 2000, 'Recovery must not replay large rejected file bodies');
});

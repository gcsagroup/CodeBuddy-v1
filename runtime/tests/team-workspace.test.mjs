import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate, setTimeout as delay } from 'node:timers/promises';
import { createTeamWorkspace } from '../harness/team-workspace.mjs';

function fixture() {
  const root = { id: 'root', session: {} }, first = { id: 'one', session: {} }, second = { id: 'two', session: {} };
  const jobs = new Map(), listeners = new Set();
  const workspace = createTeamWorkspace({ agentTeams: { membership: agent => ({ root: agent.teamRoot ?? root }) }, workingDirectory: { get: () => process.cwd() },
    jobs: { list: id => jobs.get(id) ?? [], events: { subscribe(filter, listener) {
      const entry = { filter, listener }; listeners.add(entry); return () => listeners.delete(entry);
    } } } });
  const controller = () => new AbortController();
  return { root, first, second, workspace, jobs, controller, settle(id) {
    jobs.delete(id);
    for (const entry of [...listeners]) if (entry.filter.owner === id) entry.listener();
  } };
}

test('independent browser work does not take a writer lease but still prevents premature completion', async () => {
  const f=fixture(),entered=Promise.withResolvers(),finish=Promise.withResolvers();
  const browser=f.workspace.runConcurrent(f.first,f.controller().signal,async()=>{entered.resolve();await finish.promise;});
  await entered.promise;
  try {
    assert.equal(f.workspace.busy(f.root),true);
    let ran=false;
    await f.workspace.run(f.second,f.controller().signal,()=>{ran=true;});
    assert.equal(ran,true);
    assert.equal(f.workspace.busy(f.root),true,'Writer completion cannot erase active browser work');
  }finally{finish.resolve();await browser;}
  assert.equal(f.workspace.busy(f.root),false);
  await assert.rejects(f.workspace.runConcurrent(f.first,f.controller().signal,()=>{throw Error('browser failed');}),/browser failed/);
  assert.equal(f.workspace.busy(f.root),false,'A failed browser must release completion tracking');
});

test('a lead queued behind a yielded member server regains control without executing its command', {timeout:2000}, async () => {
  const f=fixture(), controller=f.controller();
  await f.workspace.run(f.first,controller.signal,()=>f.jobs.set(f.first.id,[{id:'preview-server',status:'running'}]));
  const request=f.workspace.run(f.root,controller.signal,()=>assert.fail('The live server lease was bypassed'));
  const outcome=await Promise.race([request.then(()=>({ran:true}),error=>({error})),delay(100).then(()=>({stalled:true}))]);
  controller.abort(new Error('fixture cleanup'));
  await request.catch(()=>{});
  assert.equal(outcome.stalled,undefined,'The coordinator cannot resolve a blocker while its tool is silently queued');
  assert.equal(outcome.error?.code,'TEAM_WORKSPACE_BLOCKED');
  assert.equal(outcome.error?.blockage.ownerId,f.first.id);
  assert.deepEqual(outcome.error?.blockage.jobs,[{id:'preview-server',status:'running'}]);
  assert.equal(f.workspace.busy(f.root),true,'A returned conflict is not permission to release the owner');
  f.settle(f.first.id);
  let ran=false;
  await f.workspace.run(f.root,f.controller().signal,()=>{ran=true;});
  assert.equal(ran,true);
});

test('cancelling a queued mutation cannot let a later writer overtake the live owner', async () => {
  const f = fixture(), held = Promise.withResolvers(), entered = Promise.withResolvers();
  const first = f.workspace.run(f.first, f.controller().signal, async () => { entered.resolve(); await held.promise; });
  await entered.promise;
  const cancelled = f.controller();
  const second = f.workspace.run(f.second, cancelled.signal, () => assert.fail('cancelled waiter executed'));
  cancelled.abort(new Error('cancelled'));
  await assert.rejects(second, /cancelled/);
  let thirdEntered = false;
  const third = f.workspace.run(f.second, f.controller().signal, () => { thirdEntered = true; });
  await setImmediate();
  assert.equal(thirdEntered, false);
  assert.equal(f.workspace.busy(f.root), true);
  held.resolve();
  await Promise.all([first, third]);
  assert.equal(thirdEntered, true);
  await setImmediate();
  assert.equal(f.workspace.busy(f.root), false);
});

test('yielded background process rejects competing work until native settlement', async () => {
  const f = fixture();
  await f.workspace.run(f.first, f.controller().signal, () => { f.jobs.set(f.first.id, [{ status: 'running' }]); });
  let ran = false;
  await assert.rejects(f.workspace.run(f.second, f.controller().signal, () => { ran = true; }), {code:'TEAM_WORKSPACE_BLOCKED'});
  assert.equal(ran, false);
  assert.equal(f.workspace.busy(f.root), true);
  f.settle(f.first.id);
  await f.workspace.run(f.second, f.controller().signal, () => { ran = true; });
  assert.equal(ran, true);
});

test('workspace observation reports the actual background holder and queued members without releasing ownership', {timeout:2000}, async () => {
  const f=fixture(),signal=f.controller().signal,observed=[];
  const queued=Promise.withResolvers();
  const unsubscribe=f.workspace.subscribe(()=>{const value=f.workspace.blockingJobs(f.root);observed.push(value);if(value)queued.resolve();});
  await f.workspace.run(f.first,signal,()=>{f.jobs.set(f.first.id,[{id:'owned-job',status:'running'}]);});
  assert.equal(f.workspace.blockingJobs(f.root),null,'A background job alone is not a blocked team');
  let ran=false;
  const pending=f.workspace.run(f.second,signal,()=>{ran=true;}).catch(error=>error);
  await queued.promise;
  const blocked={ownerId:f.first.id,waiting:[f.second.id],jobs:[{id:'owned-job',status:'running'}]};
  assert.deepEqual((await pending).blockage,blocked);
  assert.ok(observed.some(value=>value?.jobs?.[0].id==='owned-job'));
  assert.equal(ran,false,'Observation cannot release a still-running process lease');
  assert.equal(f.workspace.busy(f.root),true);
  f.settle(f.first.id);
  assert.equal(f.workspace.blockingJobs(f.root),null);
  unsubscribe();const count=observed.length;
  await f.workspace.run(f.first,signal,()=>{});assert.equal(observed.length,count);
});

test('foreground commands are not background blockers, but yielding a live job wakes waiting members', {timeout:2000}, async () => {
  const f=fixture(),signal=f.controller().signal;
  const entered=Promise.withResolvers(),yielded=Promise.withResolvers();
  const observed=[];
  const command=f.workspace.run(f.first,signal,async()=>{
    f.jobs.set(f.first.id,[{id:'foreground-job',status:'running'}]);
    entered.resolve();await yielded.promise;
  });
  await entered.promise;
  // Subscribe after admission so this barrier means the other member queued.
  const waiting=Promise.withResolvers();
  const release=f.workspace.subscribe(()=>{observed.push(f.workspace.blockingJobs(f.root));waiting.resolve();});
  let ran=false;
  const member=f.workspace.run(f.second,signal,()=>{ran=true;}).catch(error=>error);
  try {
    await waiting.promise;
    assert.equal(f.workspace.blockingJobs(f.root),null);
    assert.ok(observed.every(value=>value===null),'An active foreground command must not produce stop-job guidance');
    yielded.resolve();await command;
    assert.deepEqual((await member).blockage,{ownerId:f.first.id,waiting:[f.second.id],jobs:[{id:'foreground-job',status:'running'}]});
    assert.ok(observed.some(value=>value?.jobs?.[0].id==='foreground-job'));
    assert.equal(ran,false,'Yielding retains the actual job lease');
    f.settle(f.first.id);
    await f.workspace.run(f.second,signal,()=>{ran=true;});
    assert.equal(ran,true);
  } finally { yielded.resolve();f.settle(f.first.id);release();await Promise.allSettled([command,member]); }
});

test('workspace blocker observation does not expose another workgroup job identities', {timeout:2000}, async () => {
  const f=fixture(),signal=f.controller().signal,queued=Promise.withResolvers();
  f.first.teamRoot={id:'other-team',session:{}};
  await f.workspace.run(f.first,signal,()=>f.jobs.set(f.first.id,[{id:'private-job',status:'running'}]));
  const unsubscribe=f.workspace.subscribe(()=>{if(f.workspace.blockingJobs(f.root))queued.resolve();});
  const pending=f.workspace.run(f.second,signal,()=>assert.fail('Other team lease bypassed')).catch(error=>error);
  await queued.promise;
  const error=await pending;
  assert.deepEqual(error.blockage,{externalWorkgroup:true,waiting:[f.second.id]});
  assert.equal(error.message.includes('private-job'),false);
  f.settle(f.first.id);await pending;unsubscribe();
});

test('background owner can inspect its server while another member waits, without releasing its lease early', async () => {
  const f=fixture(), owner=f.controller(), other=f.controller();
  await f.workspace.run(f.first, owner.signal,()=>{f.jobs.set(f.first.id,[{status:'running'}]);});
  let otherRan=false;
  const waiting=f.workspace.run(f.second,other.signal,()=>{otherRan=true;}).catch(error=>error);
  const entered=Promise.withResolvers(),finish=Promise.withResolvers();
  const checking=f.workspace.run(f.first,owner.signal,async()=>{entered.resolve();await finish.promise;});
  let timer;
  try{
    const admitted=await Promise.race([entered.promise.then(()=>true),new Promise(resolve=>{timer=setTimeout(()=>resolve(false),1000);})]);
    assert.equal(admitted,true,'A server owner must not queue its follow-up behind its own live server');
    assert.equal(otherRan,false,'Another member must still wait for the live process');
    f.settle(f.first.id);
    await setImmediate();
    assert.equal(otherRan,false,'Process exit cannot release an in-flight owner check');
    finish.resolve();
    await Promise.all([checking,waiting]);
    await f.workspace.run(f.second,other.signal,()=>{otherRan=true;});
    assert.equal(otherRan,true);
  }finally{
    clearTimeout(timer);finish.resolve();owner.abort();other.abort();f.settle(f.first.id);
    await Promise.allSettled([checking,waiting]);
  }
});

test('same-owner foreground operations stay serial and a cancelled follow-up cannot release a live owner', async () => {
  const f=fixture(),entered=Promise.withResolvers(),finish=Promise.withResolvers();
  await f.workspace.run(f.first,f.controller().signal,()=>{f.jobs.set(f.first.id,[{status:'running'}]);});
  const checking=f.workspace.run(f.first,f.controller().signal,async()=>{entered.resolve();await finish.promise;});
  await entered.promise;
  const cancel=f.controller();
  const cancelled=f.workspace.run(f.first,cancel.signal,()=>assert.fail('Cancelled owner action ran'));
  let followUpRan=false,otherRan=false;
  const followUp=f.workspace.run(f.first,f.controller().signal,()=>{followUpRan=true;});
  const other=f.workspace.run(f.second,f.controller().signal,()=>{otherRan=true;}).catch(error=>error);
  cancel.abort(new Error('cancelled follow-up'));
  await assert.rejects(cancelled,/cancelled follow-up/);
  await setImmediate();
  assert.equal(followUpRan,false);
  assert.equal(otherRan,false);
  finish.resolve();
  await Promise.all([checking,followUp]);
  assert.equal(followUpRan,true);
  assert.equal(otherRan,false,'A completed owner check must not release its still-running server');
  assert.equal((await other).code,'TEAM_WORKSPACE_BLOCKED');
  f.settle(f.first.id);
  await f.workspace.run(f.second,f.controller().signal,()=>{otherRan=true;});
  assert.equal(otherRan,true);
});

test('operations already queued by one member share its eventual background lease', async () => {
  const f=fixture(),held=Promise.withResolvers(),entered=Promise.withResolvers(),controller=f.controller();
  const blocker=f.workspace.run(f.second,controller.signal,async()=>{entered.resolve();await held.promise;});
  await entered.promise;
  const server=f.workspace.run(f.first,controller.signal,()=>{f.jobs.set(f.first.id,[{status:'running'}]);});
  await delay(30);
  let checked=false;
  const check=f.workspace.run(f.first,controller.signal,()=>{checked=true;});
  await delay(30);
  held.resolve();
  try{
    await server;
    await Promise.race([check,delay(1000)]);
    assert.equal(checked,true,'A follow-up queued before admission must not wait for its own server to exit');
    assert.equal(f.workspace.busy(f.root),true);
  }finally{
    controller.abort();f.settle(f.first.id);held.resolve();
    await Promise.allSettled([blocker,server,check]);
  }
});

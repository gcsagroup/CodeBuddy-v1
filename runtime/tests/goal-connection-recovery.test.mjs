import test from 'node:test';
import assert from 'node:assert/strict';
import {installGoalConnectionRecovery, GOAL_CONNECTION_RECOVERY} from '../harness/goal-connection-recovery.mjs';
import {Session, appendPluginRecord} from '../harness/node_modules/@deepseek-ai/dsh-session/lib/index.js';

function fixture(t, session=Session.create('lead')) {
  t.mock.timers.enable({apis:['setTimeout']});
  const handlers=new Map(), controller=new AbortController();
  const f={goal:{id:'goal-1',revision:1,phase:'active',activation:'armed',roundsStarted:1,maxGoalRounds:1},settings:{teamCollaboration:true},flushed:0};
  f.agent={id:'lead',session,options:{provider:'fixed',model:'fixed-model'}};
  const ctx={sessionProjections:{stateOf:()=>undefined},goals:{get:()=>f.goal},sessions:{async flush(){f.flushed++;}},on(name,fn){handlers.set(name,fn);return()=>handlers.delete(name);}};
  const dispose=installGoalConnectionRecovery(ctx,()=>f.settings);t.after(dispose);
  f.ctx=ctx;f.dispose=dispose;
  f.input={agent:f.agent,provider:'fixed',turn:1,step:4,failure:{code:'TIMEOUT'},retryPolicy:{mode:'normal',maxRetries:5,retryableCodes:['TIMEOUT','TRANSPORT']},signal:controller.signal};
  f.recover=(next=async()=>undefined)=>handlers.get('agent/request-error')(f.input,next);
  f.cancel=()=>controller.abort();
  f.goalChanged=()=>handlers.get('goal/changed')?.({agent:f.agent});
  f.records=()=>session.log.filter(e=>e.type===GOAL_CONNECTION_RECOVERY);
  f.ready=async()=>{for(let i=0;i<6;i++)await Promise.resolve();};
  return f;
}

test('goal connection recovery reserves before waiting, preserves native retry decisions and survives cold replay',async t=>{
  const f=fixture(t);
  assert.deepEqual(await f.recover(async()=>({kind:'retry'})),{kind:'retry'});
  assert.equal(f.records().length,0);
  const first=f.recover();await f.ready();assert.equal(f.records().length,1);assert.equal(f.flushed,1);
  t.mock.timers.tick(29999);await f.ready();assert.equal(f.records().length,1);
  t.mock.timers.tick(1);assert.deepEqual(await first,{kind:'retry'});
  const saved=JSON.parse(JSON.stringify(f.agent.session.log));
  // A fresh native Session reconstructed from disk-equivalent records retains
  // the spent goal allowance even after its goal revision changes.
  f.agent.session=Session.create('lead',saved);f.goal={...f.goal,revision:3};
  const second=f.recover();await f.ready();t.mock.timers.tick(60000);assert.deepEqual(await second,{kind:'retry'});
  assert.equal(f.agent.session.log.filter(e=>e.type===GOAL_CONNECTION_RECOVERY).length,2);
  assert.equal(await f.recover(),undefined);
  assert.equal(f.input.retryPolicy.maxRetries,5,'Recovery must not reset or expand the native request counter');
});

for(const reason of ['cancel','pause','edit','model','permissions','settings'])test(`pending recovery respects ${reason}`,async t=>{
  const f=fixture(t),pending=f.recover();await f.ready();assert.equal(f.records().length,1);
  if(reason==='cancel')f.cancel();
  if(reason==='pause'){f.goal={...f.goal,phase:'paused',activation:'disarmed'};f.goalChanged();}
  if(reason==='edit'){f.goal={...f.goal,revision:2};f.goalChanged();}
  if(reason==='model')f.agent.options.model='different';
  if(reason==='permissions')f.agent.session.append('permission/preset',{preset:'read-only'});
  if(reason==='settings')f.settings={teamCollaboration:true};
  t.mock.timers.tick(60000);assert.equal(await pending,undefined);assert.equal(f.records().length,1);
});

for(const reason of ['ordinary','disabled','excluded','always','auth','quota','validation','long-retry-after','malformed-record','null-record','stale-provider','member'])test(`connection recovery does not override ${reason}`,async t=>{
  const f=fixture(t);
  if(reason==='ordinary')f.settings={teamCollaboration:false};
  if(reason==='disabled')f.input.retryPolicy.maxRetries=0;
  if(reason==='excluded')f.input.retryPolicy.retryableCodes=[];
  if(reason==='always')f.input.retryPolicy.mode='always';
  if(reason==='auth')f.input.failure={code:'TIMEOUT',status:401};
  if(reason==='quota')f.input.failure={code:'TIMEOUT',status:402};
  if(reason==='validation')f.input.failure={code:'GOAL_ROUND_NO_ACTION'};
  if(reason==='long-retry-after')f.input.failure.providerRetryAfterMs=120000;
  if(reason==='malformed-record')appendPluginRecord(f.agent.session,GOAL_CONNECTION_RECOVERY,{version:99,goalId:f.goal.id,attempt:1});
  if(reason==='null-record')appendPluginRecord(f.agent.session,GOAL_CONNECTION_RECOVERY,null);
  if(reason==='stale-provider')f.input.provider='previous-provider';
  if(reason==='member')f.agent.session=Session.create('member',undefined,{...f.agent.session.header,id:'member',origin:'subagent',parentSession:'lead'});
  const before=f.records().length;assert.equal(await f.recover(),undefined);assert.equal(f.records().length,before);
});

test('configuration changes during the native retry wait cannot reserve recovery for an old request',async t=>{
  const f=fixture(t);
  assert.equal(await f.recover(async()=>{f.settings={teamCollaboration:true};}),undefined);
  assert.equal(f.records().length,0);
});

test('persistence failure never authorizes another model request',async t=>{
  const f=fixture(t);f.ctx.sessions.flush=async()=>{throw Error('Simulated disk failure');};
  await assert.rejects(f.recover(),/Simulated disk failure/);
  assert.equal(f.records().length,1,'A failed flush cannot refund an in-memory reservation');
});

test('disposing the recovery owner cancels its wait without returning retry',async t=>{
  const f=fixture(t),pending=f.recover();await f.ready();await f.dispose();
  assert.equal(await pending,undefined);
});

test('custom lead recovery uses its native selected model instead of startup defaults',async t=>{
  const f=fixture(t);
  f.agent.session.append('request/header',{reason:'initial',header:{config:{provider:'selected-provider',model:'selected-model'}}});
  f.input.provider='selected-provider';
  const pending=f.recover();await f.ready();
  assert.equal(f.records()[0].data.model,'selected-model');
  t.mock.timers.tick(30000);assert.deepEqual(await pending,{kind:'retry'});
});

test('a pending native model selection invalidates the existing recovery reservation',async t=>{
  const f=fixture(t),pending=f.recover();await f.ready();
  f.ctx.sessionProjections.stateOf=()=>({pending:{provider:'replacement',model:'replacement'}});
  t.mock.timers.tick(30000);assert.equal(await pending,undefined);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {taskRoot, withTeamBudget} from '../harness/team-budget.mjs';

test('a conversation fork owns a new task while its actual children share that task', () => {
  const fork = { id: 'fork', session: { header: { parentSession: 'archived', isSeeded: true } } };
  const member = { id: 'worker', session: { header: { parentSession: fork.id, isSeeded: true, origin: 'subagent' } } };
  const ctx = { agents: new Map([[fork.id, fork]]) };
  assert.equal(taskRoot(ctx, member), fork);
  ctx.agents.set('archived', { id: 'archived', session: { header: {} } });
  assert.equal(taskRoot(ctx, fork), fork);
  ctx.agents.delete(fork.id);
  assert.throws(() => taskRoot(ctx, member), /owner is unavailable/);
});

test('parallel admission shares a root cap; settled and reused members count once',async()=>{
  const log=[{type:'user/message',time:10,data:{id:'input',source:{kind:'user'}}},
    {type:'plugin:codebuddy/team-budget',ignorable:true,data:{version:1,inputId:'input',limit:2}}];
  const root={id:'p',session:{header:{},log}}, children=[];
  const ctx={agents:{get:()=>root},subagents:{listDescendants:async()=>children,listChildren:async()=>children}};
  let creates=0;
  const create=()=>withTeamBudget(ctx,root,undefined,undefined,undefined,async()=>{
    await Promise.resolve();creates++;children.push({id:'c',parentId:'p',createdAt:11});return 'created';
  });
  const outcomes=await Promise.allSettled([create(),create()]);
  assert.equal(creates,1);assert.equal(outcomes.filter(r=>r.status==='rejected').length,1);
  assert.equal(await withTeamBudget(ctx,root,undefined,'c',undefined,async()=>'reused'),'reused');
  await assert.rejects(create(),/TEAM_SIZE_LIMIT/);
});

test('supplemental human input cannot reset the active goal cumulative participant cap', async () => {
  const root = { id: 'p', session: { header: {}, log: [
    { type: 'user/message', time: 10, data: { id: 'original', source: { kind: 'user' } } },
    { type: 'plugin:codebuddy/team-budget', ignorable: true, data: { version: 1, inputId: 'original', limit: 2 } },
    { type: 'user/message', time: 30, data: { id: 'supplement', source: { kind: 'user' } } },
  ] } };
  const children = [{ id: 'c', parentId: 'p', createdAt: 15 }];
  const ctx = { goals: { get: () => ({ createdAt: 11 }) }, agents: { get: () => root },
    subagents: { listDescendants: async () => children, listChildren: async () => children } };
  await assert.rejects(withTeamBudget(ctx, root, undefined, undefined, undefined, () => assert.fail('must not create')), /TEAM_SIZE_LIMIT/);
  assert.equal(await withTeamBudget(ctx, root, undefined, 'c', undefined, () => 'reuse'), 'reuse');
});

test('queued dispatch resolves a newly created member before enforcing the cumulative cap',async()=>{
  const root={id:'lead',session:{header:{},log:[
    {type:'user/message',time:10,data:{id:'input',source:{kind:'user'}}},
    {type:'plugin:codebuddy/team-budget',ignorable:true,data:{version:1,inputId:'input',limit:2}},
  ]}},children=[];
  const ctx={agents:{get:()=>root},subagents:{listDescendants:async()=>children,listChildren:async()=>children}};
  let created=0;
  const dispatch=()=>{
    let member;
    return withTeamBudget(ctx,root,undefined,()=>{member=children[0];return member?.id;},undefined,async()=>{
      if(member)return member.id;
      await Promise.resolve();
      const id='worker-'+(++created);children.push({id,parentId:'lead',createdAt:11});return id;
    });
  };
  assert.deepEqual(await Promise.all([dispatch(),dispatch()]),['worker-1','worker-1']);
  assert.equal(created,1);
  await assert.rejects(withTeamBudget(ctx,root,undefined,()=>undefined,undefined,()=>assert.fail('must not create')),/TEAM_SIZE_LIMIT/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { installTeamDelivery, teamDeliveryRecord } from '../harness/team-delivery.mjs';
import { Session, appendPluginRecord, pluginRecordOf } from '../harness/node_modules/@deepseek-ai/dsh-session/lib/index.js';

test('a check spanning an artifact edit cannot verify it live or restore its acceptance', async t => {
  const temporary=await mkdtemp(join(tmpdir(),'codebuddy-evidence-order-'));
  t.after(()=>rm(temporary,{recursive:true,force:true}));
  const cwd=await realpath(temporary), file=join(cwd,'output.txt');
  await writeFile(file,'current delivery');
  const metadata=await stat(file), time=Math.floor(metadata.mtimeMs);
  const artifacts=[{path:file,sha256:createHash('sha256').update(await readFile(file)).digest('hex'),bytes:metadata.size,modifiedAt:metadata.mtimeMs}];
  const root={id:'lead',session:new Session('lead')}, reviewer={id:'reviewer',session:{log:[]}};
  let task={id:'task-1',revision:2,status:'in_progress',ownerId:'author',subject:'Output',description:'Verify current output',blockedBy:[],writeScopes:[]};
  const submitted=root.session.append('team/task',{version:2,teamId:root.id,task});
  root.session=new Session(root.id,root.session.log.map(event=>({...event,time:time-100})));
  appendPluginRecord(root.session,'plugin:codebuddy/team-delivery',{version:2,kind:'submission',taskId:task.id,revision:2,taskEventSeq:submitted.seq,ownerId:'author',artifacts,receipts:[]});
  const call={seq:0,time:time-20,type:'tool/call',data:{name:'pwsh',callId:'check',arguments:'{}'}};
  const result={seq:1,time:time+20,type:'tool/result',data:{turn:1,message:{toolCallId:'check',content:[],isError:false},meta:{codebuddyDelivery:{version:1,tool:'pwsh',kind:'process',cwd,exit:0}}}};
  reviewer.session.log=[call,result];
  const runtime={on:()=>()=>{},workingDirectory:{get:()=>cwd},agents:new Map(),jobs:{list:()=>[]},
    agentTeams:{membership:()=>({root,role:'lead'}),getTask:()=>task,listTasks:()=>[task],listMembers:()=>[]}};
  const delivery=installTeamDelivery(runtime,()=>({teamCollaboration:true}));
  t.after(()=>delivery.dispose());
  const args={task_id:task.id,expected_revision:2,checks:['check'],verdict:'passed',review:'Current output checked',remaining_issues:[],coverage:[{requirement:'Current output',status:'passed'}]};
  await t.test('live verification rejects a run which began before the current file existed',async()=>{
    await assert.rejects(delivery.verify(reviewer,args,new AbortController().signal),/predates.*artifacts/);
  });
  call.time=time+1;
  const verified=await delivery.verify(reviewer,args,new AbortController().signal);
  assert.equal(verified.verdict,'passed','A fresh check can verify the same unchanged submission');
  await t.test('review receipts accept workspace subdirectories but reject siblings and symlink escapes',async()=>{
    const nested=join(cwd,'mini-team');
    await mkdir(nested);
    const outside=await mkdtemp(cwd+'-sibling-');
    t.after(()=>rm(outside,{recursive:true,force:true}));
    const escape=join(cwd,'outside-link');
    await symlink(outside,escape,'junction');
    const receipt=result.data.meta.codebuddyDelivery;
    try {
      receipt.cwd=nested;
      assert.equal((await delivery.verify(reviewer,args,new AbortController().signal)).verdict,'passed');
      for (const rejected of [outside,escape]) {
        receipt.cwd=rejected;
        await assert.rejects(delivery.verify(reviewer,args,new AbortController().signal),/Team workspace/);
      }
    } finally { receipt.cwd=cwd; }
  });
  const staleCheck={...verified.checks[0],startedAt:time-20};
  const staleReview={...verified,sessionId:reviewer.id,checks:[staleCheck]};
  task={...task,revision:3,status:'completed'};
  const accepted=root.session.append('team/task',{version:2,teamId:root.id,task});
  appendPluginRecord(root.session,'plugin:codebuddy/team-delivery',{version:4,kind:'acceptance',taskId:task.id,revision:3,submissionRevision:2,taskEventSeq:accepted.seq,ownerId:'author',artifacts,checks:[staleCheck],verifications:[staleReview]});
  root.session=new Session(root.id,root.session.log);
  await t.test('cold state cannot unlock dependencies or finish from the same stale check',async()=>{
    const before=JSON.stringify(root.session.log);
    assert.equal((await delivery.view(root,task)).acceptanceCurrent,false);
    await assert.rejects(delivery.assertDependencies(root,{blockedBy:[task.id]}),/artifacts/);
    assert.throws(()=>delivery.assertComplete(root),/artifacts/);
    assert.equal(JSON.stringify(root.session.log),before,'Reject stale evidence without rewriting persisted history');
  });
});

test('historically narrowed accepted manifests cannot complete after cold recovery', () => {
  const root={id:'lead',session:new Session('lead')},type='plugin:codebuddy/team-delivery';
  const source={id:'task-1',revision:2,status:'in_progress',ownerId:'author',subject:'Output',description:'Keep all delivered outputs',blockedBy:[],writeScopes:[]};
  const event=root.session.append('team/task',{version:2,teamId:root.id,task:source});
  appendPluginRecord(root.session,type,{version:2,kind:'submission',taskId:source.id,revision:2,taskEventSeq:event.seq,ownerId:'author',artifacts:[{path:'historical-output.txt',sha256:'recorded',bytes:1,modifiedAt:1}],receipts:[]});
  const task={...source,revision:3,status:'completed'};
  const accepted=root.session.append('team/task',{version:2,teamId:root.id,task});
  const check={sessionId:'reviewer',callId:'check',startedAt:event.time+1,time:event.time+2,exit:0};
  appendPluginRecord(root.session,type,{version:4,kind:'acceptance',taskId:task.id,revision:3,submissionRevision:2,taskEventSeq:accepted.seq,ownerId:'author',artifacts:[],checks:[check],verifications:[{
    kind:'task-verification',verdict:'passed',teamId:root.id,taskId:task.id,revision:2,remaining_issues:[],coverage:[{requirement:'Output',status:'passed'}],reviewerId:'reviewer',sessionId:'reviewer',artifacts:[],checks:[check],
  }]});
  root.session=new Session('lead',root.session.log);
  const runtime={on:()=>()=>{},agentTeams:{membership:()=>({root,role:'lead'}),listTasks:()=>[task],listMembers:()=>[],getTask:()=>task}};
  const delivery=installTeamDelivery(runtime,()=>({teamCollaboration:true}));
  try{assert.throws(()=>delivery.assertComplete(root),/omitted earlier delivered artifacts/);}finally{delivery.dispose();}
});

test('review settlement recovers a committed source without replay, waits for live work and retains source freshness', async () => {
  const root={id:'lead',session:new Session('lead')}, hooks=new Map(), tasks=new Map();
  const recordType='plugin:codebuddy/team-delivery';
  const commit=task=>{
    tasks.set(task.id,task);
    return root.session.append('team/task',{version:2,teamId:root.id,task});
  };
  const source={id:'task-1',revision:3,status:'in_progress',ownerId:'author',subject:'Source',description:'Exact source requirement',blockedBy:[],writeScopes:[]};
  const definition=commit(source);
  const accepted={...source,revision:4,status:'completed'};
  const event=commit(accepted);
  const check={sessionId:'reviewer',callId:'check',startedAt:definition.time+1,time:definition.time+2,exit:0};
  appendPluginRecord(root.session,recordType,{version:4,kind:'acceptance',taskId:source.id,revision:4,submissionRevision:3,
    taskEventSeq:event.seq,ownerId:source.ownerId,artifacts:[],checks:[check],verifications:[{
      kind:'task-verification',verdict:'passed',teamId:root.id,taskId:source.id,revision:3,
      remaining_issues:[],coverage:[{requirement:source.description,status:'passed'}],
      reviewerId:'reviewer',sessionId:'reviewer',artifacts:[],checks:[check],
    }]});
  const pending={id:'task-2',revision:1,status:'pending',subject:'Independent review',description:'Auxiliary review',blockedBy:[],writeScopes:[]};
  const created=commit(pending);
  appendPluginRecord(root.session,recordType,{version:2,kind:'review-activity',taskId:pending.id,revision:1,
    taskEventSeq:created.seq,sources:[{taskId:source.id}]});
  commit({...pending,revision:2,status:'in_progress',ownerId:'reviewer'});
  let failCommit=true, executions=0;
  const reviewer={id:'reviewer',status:'running',inbox:{nextTurn:[],nextStep:[]}};
  const runtime={
    on:(name,callback)=>{hooks.set(name,callback);return()=>hooks.delete(name);},
    workingDirectory:{get:()=>tmpdir()},
    agents:new Map([['reviewer',reviewer]]),jobs:{list:()=>[]},
    agentTeams:{membership:()=>({root,role:'lead'}),listTasks:()=>[...tasks.values()],listMembers:()=>[],getTask:(_,id)=>tasks.get(id),
      updateTask:async(caller,request)=>{
        executions++;
        const current=tasks.get(request.taskId);
        assert.equal(request.expectedRevision,current.revision);
        await hooks.get('codebuddy/team-task-transition')({caller,root,current,request});
        if(failCommit)throw Error('Injected commit interruption');
        const next={...current,revision:current.revision+1,status:'completed'};
        const event=commit(next);
        await hooks.get('codebuddy/team-task-committed')({root,request,event});
        return next;
      },
    },
  };
  let delivery=installTeamDelivery(runtime,()=>({teamCollaboration:true}));
  const before=JSON.stringify(root.session.log);
  assert.equal((await delivery.board(root)).tasks[1].reviewSettlementCurrent,false);
  assert.equal(JSON.stringify(root.session.log),before,'Read-only status must not settle or execute work');
  assert.match((await delivery.reconcileReviews(root)).pending[0].reason,/live or queued/);
  reviewer.status='idle';reviewer.inbox.nextTurn.push({id:'queued'});
  assert.match((await delivery.reconcileReviews(root)).pending[0].reason,/live or queued/);
  reviewer.inbox.nextTurn=[];
  assert.match((await delivery.reconcileReviews(root)).pending[0].reason,/Injected commit interruption/);
  assert.equal(JSON.stringify(root.session.log),before,'A rejected settlement must not attach a proof or roll back source acceptance');
  delivery.dispose();
  root.session=new Session('lead',root.session.log);
  delivery=installTeamDelivery(runtime,()=>({teamCollaboration:true}));
  failCommit=false;
  assert.deepEqual((await delivery.reconcileReviews(root)).completed,['task-2']);
  const calls=executions;
  assert.deepEqual(await delivery.reconcileReviews(root),{completed:[],pending:[]});
  assert.equal(executions,calls,'Recovery is idempotent and never replays accepted source work');
  assert.equal(tasks.get('task-1').revision,4);
  assert.equal((await delivery.view(root,tasks.get('task-2'))).reviewSettlementCurrent,true);
  await delivery.assertDependencies(root,{blockedBy:['task-2']});
  delivery.assertComplete(root);
  const {ownerId: priorOwner, ...reopened}=source;
  commit({...reopened,revision:5,status:'pending'});
  assert.equal((await delivery.view(root,tasks.get('task-2'))).reviewSettlementCurrent,false);
  await assert.rejects(delivery.assertDependencies(root,{blockedBy:['task-2']}),/has not passed acceptance/);
  assert.throws(()=>delivery.assertComplete(root),/has not passed acceptance/);
  const repaired={...source,revision:6,status:'in_progress'};
  const repairStart=commit(repaired);
  const repairEnd=commit({...repaired,revision:7,status:'completed'});
  const repairCheck={...check,callId:'repair-check',startedAt:repairStart.time+1,time:repairStart.time+2};
  appendPluginRecord(root.session,recordType,{version:4,kind:'acceptance',taskId:source.id,revision:7,submissionRevision:6,
    taskEventSeq:repairEnd.seq,ownerId:source.ownerId,artifacts:[],checks:[repairCheck],verifications:[{
      kind:'task-verification',verdict:'passed',teamId:root.id,taskId:source.id,revision:6,
      remaining_issues:[],coverage:[{requirement:source.description,status:'passed'}],
      reviewerId:'reviewer',sessionId:'reviewer',artifacts:[],checks:[repairCheck],
    }]});
  for(const cold of [false,true]){
    if(cold){delivery.dispose();root.session=new Session('lead',root.session.log);delivery=installTeamDelivery(runtime,()=>({teamCollaboration:true}));}
    const before=JSON.stringify(root.session.log);
    await delivery.assertDependencies(root,{blockedBy:['task-1']});
    assert.equal((await delivery.view(root,tasks.get('task-1'))).acceptanceCurrent,true);
    assert.equal((await delivery.view(root,tasks.get('task-2'))).reviewSettlementCurrent,false,
      'Fresh source acceptance cannot revive an auxiliary receipt bound to an earlier revision');
    await assert.rejects(delivery.assertDependencies(root,{blockedBy:['task-2']}),/source revision/);
    assert.equal(JSON.stringify(root.session.log),before,'Inspection preserves the original settled revision');
  }
  let board=await delivery.board(root);
  assert.equal(board.tasks.find(task=>task.id==='task-2').historical,true,
    'A superseded auxiliary review remains history rather than blocking a fresh accepted delivery');
  assert.equal(board.tasks.find(task=>task.id==='task-2').reviewSettlementCurrent,false);
  delivery.assertComplete(root);
  runtime.goals={get:()=>({id:'follow-up',revision:1,phase:'active'})};
  const dependent={id:'task-3',revision:1,status:'pending',blockedBy:['task-2']};
  commit(dependent);
  board=await delivery.board(root);
  assert.notEqual(board.tasks.find(task=>task.id==='task-2').historical,true,
    'An explicit dependency restores the original review gate, not the newer source proof');
  await assert.rejects(delivery.assertDependencies(root,dependent),/source revision/);
  tasks.delete(dependent.id);
  commit({...tasks.get('task-2'),revision:4,status:'in_progress'});
  assert.deepEqual((await delivery.reconcileReviews(root)).completed,['task-2']);
  assert.equal((await delivery.view(root,tasks.get('task-2'))).reviewSettlementCurrent,true);
  assert.deepEqual(teamDeliveryRecord(root,'task-2',3,'review-settlement').sources,[{taskId:'task-1',revision:4}],
    'Reconciliation appends a new settlement and preserves the original receipt');
  delivery.assertComplete(root);
  delivery.dispose();
});

test('multi-source review history requires authentic earlier receipts and every current source acceptance', async () => {
  const root={id:'lead',session:new Session('lead')},tasks=new Map(),type='plugin:codebuddy/team-delivery';
  const commit=task=>{tasks.set(task.id,task);return root.session.append('team/task',{version:2,teamId:root.id,task});};
  const accept=(id,revision)=>{
    const task={id,revision:revision-1,status:'in_progress',ownerId:'author',subject:id,description:'Verified '+id,blockedBy:[],writeScopes:[]};
    const start=commit(task),end=commit({...task,revision,status:'completed'});
    const checks=[{sessionId:'qa',callId:id+'-'+revision,startedAt:start.time+1,time:start.time+2,exit:0}];
    appendPluginRecord(root.session,type,{version:4,kind:'acceptance',taskId:id,revision,submissionRevision:revision-1,taskEventSeq:end.seq,
      ownerId:'author',artifacts:[],checks,verifications:[{kind:'task-verification',verdict:'passed',teamId:root.id,taskId:id,revision:revision-1,
        remaining_issues:[],coverage:[{requirement:task.description,status:'passed'}],reviewerId:'qa',sessionId:'qa',artifacts:[],checks}]});
  };
  const settle=(id,revisions)=>{
    const created=commit({id,revision:1,status:'pending',subject:'Review',description:'Check both sources',blockedBy:[],writeScopes:[]});
    appendPluginRecord(root.session,type,{version:2,kind:'review-activity',taskId:id,revision:1,taskEventSeq:created.seq,sources:[{taskId:'a'},{taskId:'b'}]});
    const ended=commit({...tasks.get(id),revision:2,status:'completed',ownerId:'qa'});
    appendPluginRecord(root.session,type,{version:2,kind:'review-settlement',taskId:id,revision:2,taskEventSeq:ended.seq,ownerId:'qa',
      sources:['a','b'].map((taskId,i)=>({taskId,revision:revisions[i]}))});
  };
  accept('a',4);accept('b',4);settle('review',[4,4]);
  const runtime={on:()=>()=>{},workingDirectory:{get:()=>tmpdir()},agents:new Map(),jobs:{list:()=>[]},agentTeams:{membership:()=>({root,role:'lead'}),
    listTasks:()=>[...tasks.values()],getTask:(_,id)=>tasks.get(id),listMembers:()=>[]}};
  const delivery=installTeamDelivery(runtime,()=>({teamCollaboration:true}));
  try{
    assert.equal((await delivery.view(root,tasks.get('review'))).reviewSettlementCurrent,true);
    accept('a',7);
    assert.equal((await delivery.board(root)).tasks.find(t=>t.id==='review').historical,true);
    assert.equal((await delivery.view(root,tasks.get('review'))).reviewSettlementCurrent,false);
    const pristine=structuredClone(root.session.log);
    for(const sources of [{},[null],[],[{taskId:'a',revision:0},{taskId:'b',revision:4}],
      [{taskId:'a',revision:7},{taskId:'b',revision:4}],
      [{taskId:'a',revision:Number.MAX_SAFE_INTEGER+1},{taskId:'b',revision:4}]]){
      const damaged=structuredClone(pristine);
      const record=damaged.map(pluginRecordOf).find(r=>r?.type===type&&r.data.kind==='review-settlement');
      record.data.sources=sources;root.session=new Session(root.id,damaged);
      const view=(await delivery.board(root)).tasks.find(t=>t.id==='review');
      assert.equal(view.reviewSettlementCurrent,false);
      assert.notEqual(view.historical,true,'Malformed or future-linked history must remain visible and cannot unlock work');
      await assert.rejects(delivery.assertDependencies(root,{blockedBy:['review']}),/has not settled/);
    }
    root.session=new Session(root.id,pristine);
    commit({...tasks.get('b'),revision:5,status:'pending'});
    assert.notEqual((await delivery.board(root)).tasks.find(t=>t.id==='review').historical,true,
      'One fresh source does not hide another unaccepted source');
    accept('b',7);
    assert.equal((await delivery.board(root)).tasks.find(t=>t.id==='review').historical,true);
    settle('backdated-review',[4,4]);
    const invalid=(await delivery.board(root)).tasks.find(t=>t.id==='backdated-review');
    assert.equal(invalid.reviewSettlementCurrent,false);
    assert.notEqual(invalid.historical,true,'A newly written settlement cannot claim an obsolete source revision');
  }finally{delivery.dispose();}
});

test('a changing task board does not publish mixed-revision counts as current', async () => {
  const root={id:'lead',session:{log:[]}};
  let reads=0;
  const runtime={on:()=>()=>{},agentTeams:{membership:()=>({root,role:'lead'}),
    listMembers:()=>[],listTasks:()=>[{id:'task-1',revision:++reads,status:'pending'}]}};
  const delivery=installTeamDelivery(runtime,()=>({teamCollaboration:true}));
  try {
    const board=await delivery.board(root);
    assert.equal(board.tasks[0].revision,1);
    assert.equal(board.delivery.taskRevisionsStable,false);
    assert.deepEqual(board.delivery.artifactCounts,{recorded:0,current:null,independentlyAccepted:null});
    assert.equal(board.delivery.tasksWithoutCurrentEvidence,null);
    assert.deepEqual(root.session.log,[],'A read projection cannot create or repair task evidence');
  } finally {delivery.dispose();}
});

test('historical self-acceptance cannot unlock dependencies or complete a workgroup goal', async () => {
  const task = {id:'task-1', revision:4, status:'completed', blockedBy:[]};
  const record = {version:1, kind:'acceptance', taskId:task.id, revision:4,
    ownerId:'worker', artifacts:[], checks:[{sessionId:'worker',callId:'old-success',exit:0}]};
  const root = {id:'lead',session:{log:[
    {seq:0,type:'plugin:codebuddy/team-delivery',ignorable:true,data:record},
    {seq:1,type:'team/task',data:{teamId:'lead',task:{...task,ownerId:'worker'}}},
  ]}};
  const before = JSON.stringify(root.session.log);
  const runtime = {
    agents: new Map(),
    on:() => () => {},
    agentTeams:{membership:()=>({root,role:'lead'}),listTasks:()=>[task],getTask:()=>task,
      listMembers:()=>[{id:'lead',name:'lead',status:'idle'},{id:'worker',name:'worker',status:'idle'}]},
  };
  const delivery = installTeamDelivery(runtime,()=>({teamCollaboration:true}));
  assert.equal((await delivery.view(root,task)).acceptanceCurrent,false);
  await assert.rejects(delivery.assertDependencies(root,{blockedBy:[task.id]}),/lacks independent verification/);
  assert.throws(()=>delivery.assertComplete(root),/lacks independent verification/);
  assert.equal(JSON.stringify(root.session.log),before,'Legacy evidence must not be rewritten');
  delivery.dispose();
});

test('status retains the latest committed transfer without giving an old receipt to a task tool', async t => {
  const root = { id: 'lead', session: new Session('lead') };
  let task;
  function change(revision, ownerId, status = 'in_progress') {
    task = { id: 'work', revision, ownerId, ownerName: ownerId, status, blockedBy: [] };
    return root.session.append('team/task', { version: 2, teamId: root.id, task });
  }
  function transfer(seq, revision, previousOwner, target) {
    appendPluginRecord(root.session, 'plugin:codebuddy/team-delivery', {
      version: 2, kind: 'handoff', taskId: 'work', revision, previousOwner, target, reason: 'Continue the work',
      previousEvidence: { receipts: [] }, previousSubmission: null, taskEventSeq: seq,
    });
  }
  const runtime = { on: () => () => {}, agents: new Map(), agentTeams: {
    membership: () => ({ root, role: 'lead' }), listTasks: () => [task], listMembers: () => [],
  } };
  const delivery = installTeamDelivery(runtime, () => ({ teamCollaboration: true }));
  t.after(() => delivery.dispose());
  const status = async () => (await delivery.board(root, { forStatus: true })).tasks[0];
  change(2, 'first');
  transfer(change(3, 'second').seq, 3, 'first', 'second');
  transfer(change(4, 'third').seq, 4, 'second', 'third');
  assert.equal((await status()).handoff.revision, 4);
  change(5, 'third');
  transfer(0, 5, 'third', 'uncommitted');
  change(6, 'third', 'completed');
  const before = JSON.stringify(root.session.log);
  assert.deepEqual((await status()).handoff, {
    revision: 4, previousOwner: 'second', target: 'third', reason: 'Continue the work',
  });
  assert.equal((await delivery.view(root, task)).handoff, null);
  assert.equal((await delivery.board(root)).tasks[0].handoff, null);
  assert.equal((await status()).acceptance, null);
  assert.equal(JSON.stringify(root.session.log), before);
});

test('proofs require their exact committed task event and cannot revive after a truncated journal', () => {
  const task={id:'task-1',revision:3,status:'in_progress',ownerId:'worker'};
  const data={version:2,kind:'submission',taskId:task.id,revision:3,ownerId:'worker',taskEventSeq:0};
  const committed={seq:0,type:'team/task',data:{teamId:'lead',task}};
  const proof={seq:1,type:'plugin:codebuddy/team-delivery',ignorable:true,data};
  const read=(log,id='lead',inheritedEventCount=0)=>teamDeliveryRecord({id,session:{log,inheritedEventCount}},task.id,3,'submission');
  assert.equal(read([committed]),undefined,'A task-only persistence prefix is not submission evidence');
  assert.equal(read([committed,proof]),data);
  assert.equal(read([committed,proof],'another-team'),undefined,'Another Team cannot consume this commit');
  assert.equal(read([committed,proof],'lead',2),undefined,'Inherited proofs are not new Team decisions');
  assert.equal(read([{seq:0,type:'turn/start'},proof,{seq:2,type:'team/task',data:{teamId:'lead',task}}]),undefined,
    'An unrelated later transition at the same revision must not replace the referenced event');
  const legacy={seq:0,type:'plugin:codebuddy/team-delivery',ignorable:true,data:{...data,version:1}};
  assert.equal(read([legacy]),undefined,'A legacy proof-only prefix is not committed');
  assert.equal(read([legacy,{seq:1,type:'tool/result'},{seq:2,type:'team/task',data:{teamId:'lead',task}}]),undefined);
  assert.equal(read([legacy,{seq:1,type:'team/task',data:{teamId:'lead',task}}]),legacy.data);
});

test('changing the submitter cannot turn an earlier task owner into an independent verifier', async () => {
  const task = { id:'task-1', revision:5, status:'completed', ownerId:'relay', blockedBy:[] };
  const proof = { version:2, kind:'acceptance', taskId:task.id, revision:5, taskEventSeq:3,
    ownerId:'relay', artifacts:[], checks:[{sessionId:'lead',callId:'original-author-check',exit:0,startedAt:20}] };
  const root = { id:'lead',session:{log:[
    {seq:0,time:10,type:'team/task',data:{teamId:'lead',task:{...task,revision:2,status:'in_progress',ownerId:'lead'}}},
    {seq:1,type:'team/task',data:{teamId:'lead',task:{...task,revision:3,status:'in_progress'}}},
    {seq:2,type:'team/task',data:{teamId:'lead',task:{...task,revision:4,status:'in_progress'}}},
    {seq:3,type:'team/task',data:{teamId:'lead',task}},
    {seq:4,type:'plugin:codebuddy/team-delivery',ignorable:true,data:proof},
  ]}};
  const runtime = { on:()=>()=>{},workingDirectory:{get:()=>process.cwd()},
    agentTeams:{membership:()=>({root,role:'lead'}),listTasks:()=>[task],getTask:()=>task,listMembers:()=>[]},
    jobs:{list:()=>[]},agents:new Map() };
  const delivery = installTeamDelivery(runtime,()=>({teamCollaboration:true}));
  const before=JSON.stringify(root.session.log);
  assert.equal((await delivery.view(root,task)).acceptanceCurrent,false);
  await assert.rejects(delivery.assertDependencies(root,{blockedBy:[task.id]}),/independent verification/);
  assert.throws(()=>delivery.assertComplete(root),/independent verification/);
  assert.equal(JSON.stringify(root.session.log),before,'Audit must not rewrite native history');
  proof.checks.push({sessionId:'reviewer',callId:'independent-check',exit:0,startedAt:20});
  root.session.log.push(
    {seq:5,type:'team/task',data:{teamId:'other-team',task:{...task,revision:2,status:'in_progress',ownerId:'reviewer'}}},
    {seq:6,type:'team/task',data:{teamId:'lead',task:{...task,revision:6,status:'in_progress',ownerId:'reviewer'}}},
  );
  assert.equal((await delivery.view(root,task)).acceptanceCurrent,false,'Process-only historical acceptance stays readable but cannot authorize new work');
  await assert.rejects(delivery.assertDependencies(root,{blockedBy:[task.id]}),/task-bound/);
  proof.version=3;
  proof.submissionRevision=4;
  proof.verifications=[{kind:'task-verification',verdict:'passed',teamId:root.id,taskId:task.id,revision:4,reviewerId:'reviewer',sessionId:'reviewer',artifacts:[],checks:[proof.checks[1]]}];
  assert.equal((await delivery.view(root,task)).acceptanceCurrent,false,'Legacy task verdicts without coverage cannot authorize new work');
  proof.version=4;
  proof.verifications[0].remaining_issues=[];
  proof.verifications[0].coverage=[{requirement:'Current task requirements',status:'passed'}];
  assert.equal((await delivery.view(root,task)).acceptanceCurrent,true);
  await delivery.assertDependencies(root,{blockedBy:[task.id]});
  delivery.assertComplete(root);
  const queued={id:'pending-reply'};
  runtime.agentTeams.listMembers=()=>[{id:'waiting',name:'reviewer'}];
  runtime.agents.set('waiting',{status:'idle',inbox:{nextTurn:[],nextStep:[queued]}});
  assert.throws(()=>delivery.assertComplete(root),error=>
    error.message.includes('"sessionId":"waiting"')&&error.message.includes('"nextStep":1'));
  assert.equal(runtime.agents.get('waiting').inbox.nextStep[0],queued);
  assert.deepEqual(delivery.members(root)[0].pendingMessages,{nextTurn:0,nextStep:1});
  delivery.dispose();
});

test('a successful check that straddles a requirement edit cannot restore historical acceptance', async () => {
  const task={id:'task-1',revision:3,status:'completed',ownerId:'worker',blockedBy:[],description:'New requirement'};
  const record={version:2,kind:'acceptance',taskId:task.id,revision:3,taskEventSeq:2,
    ownerId:'worker',artifacts:[],checks:[{sessionId:'reviewer',callId:'old-check',exit:0,startedAt:20,time:40}]};
  const root={id:'lead',session:{log:[
    {seq:0,time:10,type:'team/task',data:{teamId:'lead',task:{...task,revision:1,status:'in_progress',description:'Old requirement'}}},
    {seq:1,time:30,type:'team/task',data:{teamId:'lead',task:{...task,revision:2,status:'in_progress'}}},
    {seq:2,time:50,type:'team/task',data:{teamId:'lead',task}},
    {seq:3,time:50,type:'plugin:codebuddy/team-delivery',ignorable:true,data:record},
  ]}};
  const runtime={on:()=>()=>{},workingDirectory:{get:()=>process.cwd()},jobs:{list:()=>[]},agents:new Map(),
    agentTeams:{membership:()=>({root,role:'lead'}),listTasks:()=>[task],getTask:()=>task,listMembers:()=>[]}};
  const delivery=installTeamDelivery(runtime,()=>({teamCollaboration:true}));
  const before=JSON.stringify(root.session.log);
  assert.equal((await delivery.view(root,task)).acceptanceCurrent,false);
  await assert.rejects(delivery.assertDependencies(root,{blockedBy:[task.id]}),/verification after.*requirements/);
  assert.throws(()=>delivery.assertComplete(root),/verification after.*requirements/);
  assert.equal(JSON.stringify(root.session.log),before,'Invalidation must not rewrite historical task or acceptance events');
  record.checks[0].startedAt=31;
  assert.equal((await delivery.view(root,task)).acceptanceCurrent,false,'Fresh process receipts alone do not supply a task verdict');
  record.version=3;
  record.submissionRevision=2;
  record.verifications=[{kind:'task-verification',verdict:'passed',teamId:root.id,taskId:task.id,revision:2,reviewerId:'reviewer',sessionId:'reviewer',artifacts:[],checks:record.checks}];
  assert.equal((await delivery.view(root,task)).acceptanceCurrent,false,'A legacy verdict cannot erase the coverage requirement');
  record.version=4;
  record.verifications[0].remaining_issues=[];
  record.verifications[0].coverage=[{requirement:task.description,status:'passed'}];
  assert.equal((await delivery.view(root,task)).acceptanceCurrent,true);
  await delivery.assertDependencies(root,{blockedBy:[task.id]});
  delivery.assertComplete(root);
  delete record.checks[0].startedAt;
  assert.equal((await delivery.view(root,task)).acceptanceCurrent,false,'Legacy evidence without an ordered call time requires renewed verification');
  delivery.dispose();
});

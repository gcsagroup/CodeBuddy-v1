import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { installTeamDelivery } from '../harness/team-delivery.mjs';
import { Session, appendPluginRecord, pluginRecordOf } from '../harness/node_modules/@deepseek-ai/dsh-session/lib/index.js';

async function fixture(t) {
  const temp = await mkdtemp(join(tmpdir(), 'codebuddy-goal-review-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const cwd = await realpath(temp);
  await writeFile(join(cwd, 'output.txt'), 'delivered');
  await writeFile(join(cwd, 'SPEC.md'), 'Deliver output and accurate final documentation.');
  const metadata = await stat(join(cwd, 'output.txt'));
  const artifacts = [{ path: join(cwd, 'output.txt'), sha256: createHash('sha256').update(await readFile(join(cwd, 'output.txt'))).digest('hex'), bytes: metadata.size, modifiedAt: metadata.mtimeMs }];
  const root = { id: 'lead', name: 'lead', session: new Session('lead') }, reviewer = { id: 'reviewer', name: 'reviewer' }, other = { id: 'other', name: 'other' };
  const task = { id: 'task-1', revision: 3, status: 'completed', ownerId: 'author', subject: 'Delivery', description: 'Deliver output.txt', blockedBy: [], writeScopes: [] };
  root.session.append('team/task', { version: 2, teamId: root.id, task: { ...task, revision: 2, status: 'in_progress' } });
  const accepted = root.session.append('team/task', { version: 2, teamId: root.id, task });
  root.session = new Session(root.id, root.session.log.map(event => ({ ...event, time: Math.floor(metadata.mtimeMs) - 100 })));
  const check = { sessionId: reviewer.id, callId: 'actual-check', kind: 'process', exit: 0, startedAt: Math.ceil(metadata.mtimeMs) + 1 };
  appendPluginRecord(root.session, 'plugin:codebuddy/team-delivery', { version: 4, kind: 'acceptance', taskId: task.id,
    revision: 3, submissionRevision: 2, taskEventSeq: accepted.seq, ownerId: 'author', artifacts, checks: [check], verifications: [{
      kind: 'task-verification', teamId: root.id, taskId: task.id, revision: 2, reviewerId: reviewer.id, sessionId: reviewer.id,
      verdict: 'passed', remaining_issues: [], coverage: [{ requirement: 'Output delivered', status: 'passed' }], artifacts, checks: [check],
    }] });
  const goal = { id: 'goal-one', revision: 3, phase: 'active', objective: 'Deliver output and accurate documentation' };
  const tasks = [task], members = [root, reviewer, other, { id: 'author' }];
  const runtime = { on: () => () => {}, goals: { get: () => goal }, workingDirectory: { get: () => cwd }, jobs: { list: () => [] }, agents: new Map(),
    agentTeams: { membership: caller => ({ root, role: caller.id === root.id ? 'lead' : 'member' }), listTasks: () => tasks, listMembers: () => members, getTask: (_, id) => tasks.find(task => task.id === id) } };
  let delivery = installTeamDelivery(runtime, () => ({ teamCollaboration: true }));
  t.after(() => delivery.dispose());
  let serial = 0;
  const args = () => ({ goal_id: goal.id, expected_revision: goal.revision, requirements: ['SPEC.md'], verdict: 'passed', review: 'Reconciled the original goal, final files and actual checks.', remaining_issues: [], coverage: [{ requirement: 'Complete delivery matches original goal', status: 'passed' }] });
  return { root, reviewer, other, goal, task, tasks, runtime, cwd,
    get delivery() { return delivery; },
    verify: (caller = reviewer, changes = {}) => delivery.verifyGoal(caller, { ...args(), ...changes }, 'review-' + (++serial), new AbortController().signal),
    restart() { delivery.dispose(); root.session = new Session(root.id, root.session.log); delivery = installTeamDelivery(runtime, () => ({ teamCollaboration: true })); },
  };
}

test('accepted tasks need final independent project review; valid evidence survives cold recovery without replay', async t => {
  const f = await fixture(t);
  f.delivery.assertComplete(f.root);
  assert.throws(() => f.delivery.assertGoalComplete(f.root), /Final project review/);
  await assert.rejects(f.verify(f.root), /non-lead/);
  const before = JSON.stringify(f.tasks);
  const reviewed = await f.verify();
  assert.equal(reviewed.verdict, 'passed');
  f.delivery.assertGoalComplete(f.root);
  f.restart();
  f.delivery.assertGoalComplete(f.root);
  assert.equal(JSON.stringify(f.tasks), before, 'Review must not mutate task ownership or acceptance');
  assert.equal((await f.delivery.board(f.root)).delivery.finalReview.current, true);
  f.goal.phase = 'complete'; f.goal.revision++;
  f.root.session.append('goal/change',{version:1,operation:'complete',goal:{...f.goal}});
  assert.equal((await f.delivery.board(f.root)).delivery.finalReview.current,true,
    'Native completion still validates its immediately preceding final review');
  await assert.rejects(f.verify(), /active native root goal/);
  assert.equal(f.goal.phase, 'complete', 'Review must not restart historical goals');
});

test('misused final requirements recover with file guidance without accepting or replaying work', async t => {
  const f = await fixture(t);
  const before = JSON.stringify(f.root.session.log);
  await assert.rejects(f.verify(f.reviewer, { requirements: ['七个必需文件齐全且非空'] }), error => {
    assert.match(error.message, /requirements must list existing workspace file paths/);
    assert.match(error.message, /coverage\[\]\.requirement/);
    assert.equal(error.cause.code, 'ENOENT');
    return true;
  });
  assert.equal(JSON.stringify(f.root.session.log), before, 'A bad reference records no review or task transition');
  assert.throws(() => f.delivery.assertGoalComplete(f.root), /Final project review/);
  const result = await f.verify(f.reviewer, { requirements: ['SPEC.md'] });
  assert.equal(result.verdict, 'passed');
  f.delivery.assertGoalComplete(f.root);
  assert.equal(f.task.status, 'completed', 'Already accepted work is reused without rerunning it');
});

test('review dispatch exposes current independent receipts for reuse and refuses changed artifacts', async t => {
  const f = await fixture(t);
  const created = [];
  f.runtime.agentTeams.createTask = async (_, request) => {
    created.push(request);
    return { id: 'review', revision: 1, status: 'pending', ...request };
  };
  const task = await f.delivery.prepareDispatch(f.root, { reviewTasks: ['task-1'], targetId: f.other.id }, new AbortController().signal);
  const sources = JSON.parse(task.description.split('Sources: ')[1]);
  assert.deepEqual(sources[0].currentAcceptance.checks, [{ sessionId: 'reviewer', callId: 'actual-check' }]);
  assert.equal(f.task.status, 'completed', 'Reading receipts must not reopen accepted delivery');
  await writeFile(join(f.cwd, 'output.txt'), 'changed after verification');
  await assert.rejects(f.delivery.prepareDispatch(f.root, { reviewTasks: ['task-1'], targetId: f.other.id }, new AbortController().signal), /changed after submission/);
  assert.equal(created.length, 1, 'Changed evidence must not create another review');
});

test('final gaps override passed and another reviewer cannot erase unresolved findings', async t => {
  const f = await fixture(t);
  const rejected = await f.verify(f.reviewer, { remaining_issues: ['REPORT still says QA is unfinished'] });
  assert.equal(rejected.verdict, 'needs_work');
  f.restart();
  assert.throws(() => f.delivery.assertGoalComplete(f.root), /unresolved findings/);
  await assert.rejects(f.verify(f.other), /explicitly resolve/);
  const resolved = await f.verify(f.other, { resolves: [{ sessionId: f.reviewer.id, callId: rejected.callId }] });
  assert.equal(resolved.verdict, 'passed');
  f.delivery.assertGoalComplete(f.root);
  const gap = await f.verify(f.other, { coverage: [{ requirement: 'Required QA authorship', status: 'unverified' }] });
  assert.equal(gap.verdict, 'needs_work');
  assert.throws(() => f.delivery.assertGoalComplete(f.root), /unresolved findings/);
});

test('repeated review dispatch reuses the same native assignment after restart without hiding changed artifacts', async t => {
  const f = await fixture(t);
  const review = { id: 'review-existing', revision: 2, status: 'in_progress', ownerId: f.other.id,
    ownerName: f.other.name, subject: 'Independent review', description: 'Review task-1', blockedBy: [f.task.id], writeScopes: [] };
  f.tasks.push(review);
  const { ownerId, ...unowned } = review;
  const created = f.root.session.append('team/task', { version: 2, teamId: f.root.id,
    task: { ...unowned, revision: 1, status: 'pending' } });
  appendPluginRecord(f.root.session, 'plugin:codebuddy/team-delivery', { version: 2, kind: 'review-activity',
    taskId: review.id, revision: 1, taskEventSeq: created.seq, sources: [{ taskId: f.task.id }] });
  f.runtime.agentTeams.createTask = () => assert.fail('Retry created duplicate review work');
  f.restart();
  const dispatch = () => f.delivery.prepareDispatch(f.root, { reviewTasks: [f.task.id], targetId: f.other.id }, new AbortController().signal);
  assert.equal(await dispatch(), review);
  assert.equal(review.revision, 2, 'Reuse must not transfer ownership or change task revisions');
  assert.deepEqual(review.blockedBy, [f.task.id], 'Retry preserves existing dependency decisions');
  await writeFile(join(f.cwd, 'output.txt'), 'unverified edit');
  await assert.rejects(dispatch(), /changed after submission/);
});

test('goal, task, requirement and artifact changes invalidate final assessment', async t => {
  const f = await fixture(t);
  await f.verify();
  f.goal.revision++;
  assert.throws(() => f.delivery.assertGoalComplete(f.root), /goal or task board changed/);
  await f.verify();
  await writeFile(join(f.cwd, 'SPEC.md'), 'Changed delivery requirements');
  assert.throws(() => f.delivery.assertGoalComplete(f.root), /referenced requirement changed/);
  await f.verify(f.reviewer, { requirements: [] });
  const latest = (await f.delivery.board(f.root)).delivery.finalReview;
  assert.equal(latest.current, true, 'A fresh review binds updated requirements');
  await writeFile(join(f.cwd, 'SPEC.md'), 'Another requirement change');
  assert.throws(() => f.delivery.assertGoalComplete(f.root), /referenced requirement changed/, 'Omitting the file cannot erase its current-goal binding');
  await f.verify();
  f.tasks.push({ ...f.task, id: 'task-2', revision: 1, status: 'pending' });
  await assert.rejects(f.verify(), /has not passed acceptance/);
  assert.throws(() => f.delivery.assertGoalComplete(f.root), /has not passed acceptance/);
  f.tasks.pop();
  await writeFile(join(f.cwd, 'output.txt'), 'unreviewed edit');
  await assert.rejects(f.verify(), /changed after acceptance/);
  assert.throws(() => f.delivery.assertGoalComplete(f.root), /changed after acceptance/);
});

test('unsupported final evidence cannot reuse an earlier pass and negative findings need no passing task', async t => {
  const f = await fixture(t);
  await f.verify();
  appendPluginRecord(f.root.session, 'plugin:codebuddy/team-delivery', { version: 999, kind: 'goal-review', goalId: f.goal.id });
  assert.throws(() => f.delivery.assertGoalComplete(f.root), /unsupported/);
  f.task.status = 'pending';
  const rejected = await f.verify(f.reviewer, { verdict: 'needs_work', remaining_issues: ['Implementation is unfinished'], coverage: [{ requirement: 'Whole project delivered', status: 'failed' }] });
  assert.equal(rejected.verdict, 'needs_work', 'Persist findings before repair instead of losing them to an acceptance precondition');
  f.restart();
  assert.equal((await f.delivery.board(f.root)).delivery.finalReview.current, false);
});

test('a late positive review confirms unchanged accepted work without reopening or replacing acceptance', async t => {
  const f = await fixture(t);
  const before = JSON.stringify(f.root.session.log), versions = JSON.stringify(f.tasks);
  f.reviewer.session = { log: [
    { seq: 0, time: Date.now() + 1, type: 'tool/call', data: { name: 'pwsh', callId: 'late-check', arguments: '{}' } },
    { seq: 1, time: Date.now() + 2, type: 'tool/result', data: { turn: 1, message: { toolCallId: 'late-check', content: [], isError: false },
      meta: { codebuddyDelivery: { version: 1, tool: 'pwsh', kind: 'process', cwd: f.cwd, exit: 0 } } } },
  ] };
  const args = { task_id: 'task-1', expected_revision: 3, verdict: 'passed', review: 'Second independent reviewer confirmed the same delivered file.',
    checks: ['late-check'], remaining_issues: [], coverage: [{ requirement: 'Output delivered', status: 'passed' }] };
  const confirmed = await f.delivery.verify(f.reviewer, args, new AbortController().signal);
  assert.equal(confirmed.verdict, 'passed');
  assert.equal(JSON.stringify(f.root.session.log), before);
  assert.equal(JSON.stringify(f.tasks), versions);
  f.restart();
  assert.equal((await f.delivery.verify(f.reviewer, args, new AbortController().signal)).verdict, 'passed');
  await assert.rejects(f.delivery.verify(f.reviewer, { ...args, expected_revision: 2 }, new AbortController().signal), /revision changed/);
  await assert.rejects(f.delivery.verify({ id: 'author', session: f.reviewer.session }, args, new AbortController().signal), /implementation owner/);
  await writeFile(join(f.cwd, 'output.txt'), 'unreviewed edit');
  await assert.rejects(f.delivery.verify(f.reviewer, args, new AbortController().signal), /changed after acceptance/);
});

test('a goal changed during evidence capture cannot publish a final assessment', async t => {
  const f = await fixture(t);
  let reads = 0;
  f.runtime.goals.get = () => { if (++reads === 2) f.goal.revision++; return f.goal; };
  const before = f.root.session.log.length;
  await assert.rejects(f.verify(), /changed during final review/);
  assert.equal(f.root.session.log.length, before);
});

async function finishPreviousGoal(f) {
  await f.verify();
  f.root.session.append('goal/change', { version: 1, operation: 'complete', goal: { ...f.goal, phase: 'complete', revision: f.goal.revision + 1 } });
  f.goal.id = 'goal-two'; f.goal.revision = 1;
  f.root.session.append('goal/change', { version: 1, operation: 'create', goal: { ...f.goal } });
}

test('editing a completed goal cannot seal work added after its actual completion', async t => {
  const f=await fixture(t);
  await f.verify();
  f.goal.phase='complete';f.goal.revision++;
  f.root.session.append('goal/change',{version:1,operation:'complete',goal:{...f.goal}});
  const later={...f.task,id:'task-2',revision:1};
  f.tasks.push(later);
  f.root.session.append('team/task',{version:2,teamId:f.root.id,task:later});
  f.goal.revision++;
  f.root.session.append('goal/change',{version:1,operation:'edit',goal:{...f.goal}});
  assert.equal((await f.delivery.board(f.root)).delivery.finalReview.current,false,
    'An old completion cannot verify a changed task board');
  f.goal.id='goal-two';f.goal.phase='active';f.goal.revision=1;
  f.root.session.append('goal/change',{version:1,operation:'create',goal:{...f.goal}});
  f.restart();
  const board=await f.delivery.board(f.root);
  assert.equal(board.tasks.find(x=>x.id==='task-1').historical,true);
  assert.notEqual(board.tasks.find(x=>x.id==='task-2').historical,true,
    'Only a real native completion seals task revisions, never an edit retaining phase complete');
  assert.throws(()=>f.delivery.assertComplete(f.root),/task-2 has not passed acceptance/);
});

test('a new goal does not reopen sealed historical tasks when replacing their files, including cold recovery', async t => {
  const f = await fixture(t);
  await finishPreviousGoal(f);
  await writeFile(join(f.cwd, 'output.txt'), 'new goal replacement');
  const history = JSON.stringify(f.task);
  f.restart();
  const board = await f.delivery.board(f.root);
  assert.equal(board.tasks[0].historical, true);
  assert.equal(board.tasks[0].acceptanceCurrent, false, 'Historical proof is not misrepresented as proof of current bytes');
  assert.deepEqual(board.delivery.tasksWithoutCurrentEvidence, []);
  assert.throws(() => f.delivery.assertGoalComplete(f.root), /Create and verify/, 'History alone cannot complete a new goal');

  const pending = { ...f.task, id: 'task-2', revision: 1, status: 'pending', blockedBy: [] };
  f.tasks.push(pending);
  f.root.session.append('team/task', { version: 2, teamId: f.root.id, task: pending });
  await assert.rejects(f.verify(), /task-2 has not passed acceptance/);
  assert.equal(JSON.stringify(f.task), history, 'New work must not rewrite the old requirements or task revision');
});

test('explicit dependencies and reopened historical tasks retain current-artifact validation', async t => {
  const f = await fixture(t);
  await finishPreviousGoal(f);
  await writeFile(join(f.cwd, 'output.txt'), 'changed');
  const next = { ...f.task, id: 'task-2', revision: 1, status: 'pending', blockedBy: [f.task.id] };
  f.tasks.push(next);
  let board = await f.delivery.board(f.root);
  assert.notEqual(board.tasks[0].historical, true);
  assert.throws(() => f.delivery.assertComplete(f.root), /changed after acceptance/);
  next.blockedBy = [];
  f.task.revision++; f.task.status = 'pending';
  f.root.session.append('team/task', { version: 2, teamId: f.root.id, task: { ...f.task } });
  f.restart();
  board = await f.delivery.board(f.root);
  assert.notEqual(board.tasks[0].historical, true);
  assert.throws(() => f.delivery.assertComplete(f.root), /task-1 has not passed acceptance/);
});

test('without native goal completion a new goal cannot hide stale accepted tasks', async t => {
  const f = await fixture(t);
  await f.verify();
  f.goal.id = 'goal-two';
  await writeFile(join(f.cwd, 'output.txt'), 'changed');
  const board = await f.delivery.board(f.root);
  assert.notEqual(board.tasks[0].historical, true);
  assert.throws(() => f.delivery.assertComplete(f.root), /changed after acceptance/);
});

test('a newly accepted replacement completes its own goal without replaying the historical delivery', async t => {
  const f = await fixture(t);
  const original = f.root.session.log.map(pluginRecordOf).find(record => record?.data.kind === 'acceptance').data;
  await finishPreviousGoal(f);
  await writeFile(join(f.cwd, 'output.txt'), 'replacement');
  const metadata = await stat(join(f.cwd, 'output.txt'));
  const artifacts = [{ ...original.artifacts[0], sha256: createHash('sha256').update('replacement').digest('hex'), bytes: metadata.size, modifiedAt: metadata.mtimeMs }];
  const replacement = { ...f.task, id: 'task-2' };
  f.tasks.push(replacement);
  const accepted = f.root.session.append('team/task', { version: 2, teamId: f.root.id, task: replacement });
  const checks = [{ ...original.checks[0], callId: 'replacement-check', startedAt: Date.now() + 10 }];
  appendPluginRecord(f.root.session, 'plugin:codebuddy/team-delivery', { ...original,
    taskId: replacement.id, taskEventSeq: accepted.seq, artifacts, checks,
    verifications: original.verifications.map(check => ({ ...check, taskId: replacement.id, artifacts, checks })),
  });
  const reviewed = await f.verify();
  assert.deepEqual(reviewed.tasks, [{ id: 'task-2', revision: 3 }]);
  f.restart();
  f.delivery.assertGoalComplete(f.root);
  assert.equal(f.task.revision, 3);
  await writeFile(join(f.cwd, 'output.txt'), 'unreviewed current change');
  assert.throws(() => f.delivery.assertGoalComplete(f.root), /changed after acceptance/, 'Current delivery remains protected');
});

import { workStatusUpdates } from '../../work-status.mjs';
import { replyToNoActionReview } from './review-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, writeFile, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { createHarnessDriver } from '../index.mjs';

function lastGoal(body) {
  for (const message of body.messages.toReversed()) {
    if (message.role !== 'tool') continue;
    try { const value = JSON.parse(typeof message.content === 'string' ? message.content : message.content.map(x => x.text ?? '').join('')); if (value.goal) return value.goal; } catch {}
  }
  throw Error('Fixture expected a real goal tool receipt');
}
async function fixture(t, handler, { sessionOptions = {}, effectValue, usageInputTokens } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'harness-goals-'));
  const requests = [], effects = [];
  const server = createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c;
    const body = JSON.parse(raw);
    if (replyToNoActionReview(body, res)) return; requests.push(body);
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    let outputChars = 0;
    const emit = (delta, finish_reason = null) => {
      outputChars += delta.content?.length ?? 0;
      outputChars += (delta.tool_calls ?? []).reduce((sum, call) => sum + (call.function?.name?.length ?? 0) + (call.function?.arguments?.length ?? 0), 0);
      const inputTokens = finish_reason ? usageInputTokens?.() : undefined;
      const outputTokens = Math.ceil(outputChars / 3.5);
      const usage = inputTokens === undefined ? undefined : { prompt_tokens: inputTokens, completion_tokens: outputTokens, total_tokens: inputTokens + outputTokens };
      res.write(`data: ${JSON.stringify({ id: `fixture-${requests.length}`, object: 'chat.completion.chunk', model: body.model, choices: [{ index: 0, delta, finish_reason }], ...(usage ? { usage } : {}) })}\n\n`);
    };
    const tool = (name, args, analysis) => { if (analysis) emit({ content: analysis }); emit({ tool_calls: [{ index: 0, id: `call-${requests.length}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }] }); emit({}, 'tool_calls'); };
    const text = value => { emit({ content: value }); emit({}, 'stop'); };
    try { await handler({ body, count: requests.length, tool, text }); }
    catch (error) { text(`Fixture error: ${error.message}`); }
    res.end('data: [DONE]\n\n');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let driver = await createHarnessDriver({ dataDir: join(root, 'state'), cwd: root });
  const input = {
    sessionId: randomUUID(), cwd: root, model: 'fixture',
    provider: { id: 'fixture', baseUrl: `http://127.0.0.1:${server.address().port}/v1`, apiKey: 'fixture', contextWindow: 32768, maxTokens: 1024 },
    options: { ...sessionOptions, tools: [{ name: 'fixture_effect', description: 'Write the isolated test marker once', inputSchema: { type: 'object', properties: {} }, async execute() { effects.push('write'); await writeFile(join(root, 'once.txt'), 'preserved checkpoint'); return { count: effects.length, ...(effectValue ? { evidence: effectValue } : {}) }; } }] },
  };
  await driver.createSession(input);
  t.after(async () => { await driver.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  return { root, requests, effects, sessionId: input.sessionId, get driver() { return driver; }, async restart() { await driver.close(); driver = await createHarnessDriver({ dataDir: join(root, 'state'), cwd: root }); await driver.createSession(input); } };
}

test('native plan mode reaches the model, survives restart and exits without changing permissions', { timeout: 20000 }, async t => {
  const f = await fixture(t, async ({ text }) => text('Plan ready for review.'));
  await f.driver.prompt(f.sessionId, 'Plan this change', { planMode: true, onPermission: () => false });
  assert.equal((await f.driver.getPlanMode(f.sessionId)).active, true);
  assert.match(JSON.stringify(f.requests[0].messages), /Plan mode is active/);
  assert.ok(f.requests[0].tools.some(tool => tool.function.name === 'exit_plan_mode'));
  await f.restart();
  assert.equal((await f.driver.getPlanMode(f.sessionId)).active, true);
  await f.driver.setPlanMode(f.sessionId, false);
  assert.equal((await f.driver.getPlanMode(f.sessionId)).active, false);
  await f.driver.prompt(f.sessionId, 'Continue normally', { onPermission: () => false });
  assert.ok(!f.requests.at(-1).tools.some(tool => tool.function.name === 'exit_plan_mode'));
  assert.doesNotMatch(JSON.stringify(f.requests.at(-1).messages.filter(m => m.role === 'system')), /Plan mode is active/);
  await assert.rejects(f.driver.setPlanMode(f.sessionId, 'yes'), /boolean/);
});

for (const approved of [false, true]) {
  test(`native plan review leaves planning only after explicit approval: ${approved}`, { timeout: 20000 }, async t => {
    const f = await fixture(t, async ({ count, tool, text }) => {
      if (count === 1) tool('exit_plan_mode', { plan: '# Implementation plan\nInspect the fixture, then verify the result.' });
      else text('Review response received.');
    });
    let reviews = 0;
    await f.driver.prompt(f.sessionId, 'Prepare a plan for review', {
      planMode: true,
      onPermission: () => true,
      onUserQuestions: async ({ questions }) => {
        reviews++;
        assert.equal(questions[0].intent.kind, 'plan-review');
        return { answers: [{ id: questions[0].id, selected: [questions[0].options[approved ? 0 : 1].label] }] };
      },
    });
    assert.equal(reviews, 1);
    assert.equal((await f.driver.getPlanMode(f.sessionId)).active, !approved);
    assert.equal(f.effects.length, 0);
  });
}

test('plan review revisions do not trigger consecutive tool failure advice', async t => {
  const f = await fixture(t, ({ count, tool, text }) => {
    if (count <= 5) tool('exit_plan_mode', { plan: '# Review ' + count });
    else text('Done.');
  });
  const project = workStatusUpdates({ sessionId: f.sessionId });
  const counts = [];
  let reviews = 0;
  await f.driver.prompt(f.sessionId, 'Prepare a plan', {
    planMode: true,
    onPermission: () => true,
    onUserQuestions: ({ questions: [q] }) => {
      reviews++;
      if (reviews === 3) return { answers: [{ id: q.id, selected: [] }] };
      if (reviews === 5) return { answers: [{ id: q.id, selected: [q.intent.approve] }] };
      if (reviews === 2) return { answers: [{ id: q.id, selected: [q.options[1].label] }] };
      return { answers: [{ id: q.id, selected: [], custom: 'Reduce the budget.' }] };
    },
    onEvent(event) {
      const updates = project(event);
      if (event.type === 'tool_result') counts.push(updates.at(-1)?.status.data.consecutive_tool_failures);
    },
  });
  assert.equal(reviews, 5);
  assert.deepEqual(counts, [0, 0, 0, 0, 0]);
});

for (const action of ['feedback', 'keep', 'skip']) {
  test(`native plan review with a queued exit: ${action}`, { timeout: 20000 }, async t => {
    const f = await fixture(t, ({ count, tool, text }) => {
      if (count === 1 || (count === 2 && action !== 'skip')) {
        tool('exit_plan_mode', { plan: '# Review\nBudget ' + (count === 1 ? 200 : 150) });
      } else text('Done.');
    });
    let reviews = 0;
    await f.driver.prompt(f.sessionId, 'Prepare a plan', {
      planMode: true,
      onPermission: () => true,
      onUserQuestions: async ({ questions: [question] }) => {
        reviews++;
        const { id, intent, options } = question;
        if (reviews === 1) {
          await f.driver.setPlanMode(f.sessionId, false);
          assert.equal((await f.driver.getPlanMode(f.sessionId)).pending, false);
          if (action === 'feedback') return { answers: [{ id, selected: [], custom: 'Reduce to 150.' }] };
          return { answers: [{ id, selected: action === 'keep' ? [options[1].label] : [] }] };
        }
        assert.equal((await f.driver.getPlanMode(f.sessionId)).active, true);
        return { answers: [{ id, selected: [intent.approve] }] };
      },
    });
    assert.equal(reviews, action === 'skip' ? 1 : 2);
    assert.equal((await f.driver.getPlanMode(f.sessionId)).active, false);
  });
}

for (const kind of ['skipped', 'feedback', 'expired']) {
  test(`native plan review cannot approve through ${kind}`, { timeout: 20000 }, async t => {
    const f = await fixture(t, async ({ count, tool, text }) => {
      if (count === 1) tool('exit_plan_mode', { plan: '# Review\nWait for explicit approval.' });
      else text('The plan remains under review.');
    });
    let reviews = 0;
    const project = workStatusUpdates({ sessionId: f.sessionId });
    let failures;
    await f.driver.prompt(f.sessionId, 'Review this plan', {
      onEvent(event) {
        const updates = project(event);
        if (event.type === 'tool_result') failures = updates.at(-1)?.status.data.consecutive_tool_failures;
      },
      planMode: true,
      onPermission: () => true,
      onUserQuestions: async ({ questions }) => {
        reviews++;
        if (kind === 'expired') throw new Error('The client answer expired without a response');
        return { answers: [{ id: questions[0].id, selected: [],
          ...(kind === 'feedback' ? { custom: questions[0].intent.approve } : {}) }] };
      },
    });
    assert.equal(reviews, 1);
    assert.equal(failures, kind === 'expired' ? 1 : 0);
    assert.equal((await f.driver.getPlanMode(f.sessionId)).active, true);
    assert.equal(f.effects.length, 0);
  });
}

test('official goal round driver continues the same session beyond first turn and returns final native goal', { timeout: 15000 }, async t => {
  const f = await fixture(t, async ({ body, count, tool, text }) => {
    if (count === 1) tool('create_goal', { objective: 'Complete the controlled two-round task', max_goal_rounds: 3 });
    else if (count === 2) text('Initial checkpoint; goal still active.');
    else if (count === 3) tool('get_goal', {});
    else if (count === 4) { const goal = lastGoal(body); tool('update_goal', { goal_id: goal.id, revision: goal.revision, action: 'complete' }); }
    else text('Final goal delivered.');
  });
  const events = [];
  const result = await f.driver.prompt(f.sessionId, 'Create and complete the requested goal', { onPermission: () => true, onEvent: e => events.push(e) });
  assert.equal(result.stopReason, 'end_turn'); assert.equal(result.goal.phase, 'complete'); assert.equal(result.goal.roundsStarted, 1);
  assert.equal(f.requests.length, 5); assert.ok(f.requests[2].messages.some(m => JSON.stringify(m.content).includes('<goal_round>')));
  assert.equal(events.filter(e => e.type === 'harness_event' && e.event.type === 'goal/change').length, 2);
  const history = await f.driver.history(f.sessionId);
  assert.equal(history.events.filter(e => e.type === 'turn/end').length, 2);
  assert.equal(history.events.filter(e => e.type === 'goal/change').at(-1).data.goal.phase, 'complete');
});

test('UI creates the native goal, pauses it, and resumes the same revision through an observed prompt', { timeout: 20000 }, async t => {
  const f = await fixture(t, async ({ body, count, tool, text }) => {
    if (count === 1 || count === 4) tool('get_goal', {});
    else if (count === 2) { const goal = lastGoal(body); tool('update_goal', { goal_id: goal.id, revision: goal.revision, action: 'pause' }); }
    else if (count === 5) { const goal = lastGoal(body); tool('update_goal', { goal_id: goal.id, revision: goal.revision, action: 'complete' }); }
    else text('Checkpoint');
  });
  const first = await f.driver.prompt(f.sessionId, 'Work toward the supplied goal then pause', {
    createGoal: { objective: 'Persist this UI goal', maxGoalRounds: 5 }, onPermission: () => true,
  });
  assert.equal(first.goal.phase, 'paused');
  assert.equal(first.goal.objective, 'Persist this UI goal');
  assert.equal(first.goal.maxGoalRounds, 5);
  await f.restart();
  const saved = await f.driver.getGoal(f.sessionId);
  assert.equal(saved.id, first.goal.id);
  assert.equal(saved.activation, 'disarmed');
  const edited = await f.driver.controlGoal(f.sessionId, { action: 'edit', goalId: saved.id, revision: saved.revision, objective: 'Edited objective with acceptance criteria' });
  assert.equal(edited.id, saved.id);
  assert.equal(edited.objective, 'Edited objective with acceptance criteria');
  assert.equal(edited.phase, 'paused');
  const before = f.requests.length;
  await assert.rejects(f.driver.prompt(f.sessionId, 'stale request', { resumeGoal: { goalId: saved.id, revision: saved.revision - 1 } }), /changed before resume/);
  assert.equal(f.requests.length, before, 'stale controls must not send a model request');
  const approvals = [];
  const final = await f.driver.prompt(f.sessionId, 'Resume the saved goal', { resumeGoal: { goalId: edited.id, revision: edited.revision }, onToolPolicy: () => ({ kind: 'ask' }), onPermission: (tool) => { approvals.push(tool.name); return true; } });
  assert.equal(final.goal.id, saved.id);
  assert.equal(final.goal.phase, 'complete');
  assert.deepEqual(approvals, ['get_goal', 'update_goal']);
  const historyBeforeClear = await f.driver.history(f.sessionId);
  assert.equal(await f.driver.controlGoal(f.sessionId, { action: 'clear', goalId: final.goal.id, revision: final.goal.revision }), null);
  await f.restart();
  assert.equal(await f.driver.getGoal(f.sessionId), undefined);
  const historyAfterClear = await f.driver.history(f.sessionId);
  assert.deepEqual(historyAfterClear.events.slice(0, historyBeforeClear.events.length), historyBeforeClear.events);
});

test('official goal round cap returns blocked with its native reason without extra model rounds', { timeout: 15000 }, async t => {
  const f = await fixture(t, async ({ count, tool, text }) => {
    if (count === 1) tool('create_goal', { objective: 'Controlled unfinished objective', max_goal_rounds: 1 });
    // An automatic round must take an action. Narration alone exercises
    // goal-round recovery instead of reaching the native round boundary.
    else if (count === 3) tool('get_goal', {});
    else text('Useful work remains.');
  });
  const result = await f.driver.prompt(f.sessionId, 'Create a one-round goal', { onPermission: () => true });
  assert.equal(result.goal.phase, 'blocked'); assert.equal(result.goal.blockedReason.code, 'round-limit');
  assert.equal(result.goal.roundsStarted, 1);
  assert.equal(f.requests.length, 4);
  const history = await f.driver.history(f.sessionId);
  assert.equal(history.events.filter(e => e.type === 'turn/end').length, 2);
  assert.equal(history.events.filter(e => e.type === 'user/message' && e.data.source.kind === 'goal').length, 1);
  assert.equal(history.events.filter(e => e.type === 'llm/retry').length, 0);
});

test('prompt step limit disarms an active native goal before automatic continuation can run again', { timeout: 15000 }, async t => {
  const f = await fixture(t, async ({ count, tool, text }) => {
    if (count === 1) tool('create_goal', { objective: 'Preserve unfinished work at the configured step limit', max_goal_rounds: 10 });
    else text('Work remains after this checkpoint.');
  }, { sessionOptions: { maxTurns: 2 } });
  const result = await f.driver.prompt(f.sessionId, 'Start the goal under this prompt step limit', { onPermission: () => true });
  assert.equal(result.stopReason, 'max_turns'); assert.equal(result.goal.activation, 'disarmed');
  assert.notEqual(result.goal.phase, 'complete'); assert.equal(f.requests.length, 2);
  const before = await f.driver.history(f.sessionId);
  await delay(100);
  const after = await f.driver.history(f.sessionId);
  assert.deepEqual(after.events, before.events); assert.equal(f.requests.length, 2);
});

test('official automatic compaction preserves native goal and todo evidence while long-turn work continues', { timeout: 20000 }, async t => {
  const { PiAiAdapter } = await import('@deepseek-ai/dsh-llm-pi-ai');
  const fits = [], prepare = PiAiAdapter.prototype.prepareRequestWithSnapshot;
  t.mock.method(PiAiAdapter.prototype, 'prepareRequestWithSnapshot', async function(options, snapshot) {
    const request = await prepare.call(this, options, snapshot);
    fits.push({ purpose: options.purpose ?? 'agent', ...request.fit });
    return request;
  });
  let steps = 0, summaries = 0;
  const todo = { content: 'Preserve module A and verify module B', status: 'in_progress' };
  const f = await fixture(t, async ({ body, tool, text }) => {
    const finalUser = body.messages.findLast(m => m.role === 'user');
    if (JSON.stringify(finalUser?.content).includes('You are now acting as a compaction engine')) {
      summaries += 1; text('Checkpoint: native goal remains active; module A receipt is durable; verify module B.'); return;
    }
    const n = ++steps;
    if (n === 1) tool('create_goal', { objective: 'Retain the native objective across automatic compaction', max_goal_rounds: 3 });
    // Give the retained tail older post-human facts to leave behind; the
    // current human request itself is no longer a valid compaction target.
    else if (n === 2) tool('todo_write', { todos: [todo] }, 'Module A receipt is durable; module B requires verification. '.repeat(52));
    else if (n === 3) tool('fixture_effect', {}, 'Module A verified; module B requirements remain unchanged. '.repeat(60));
    else if (n === 4) tool('get_goal', {});
    else if (n === 5) tool('todo_write', { todos: [{ ...todo, status: 'completed' }] });
    else if (n === 6) { const goal = lastGoal(body); tool('update_goal', { goal_id: goal.id, revision: goal.revision, action: 'complete' }); }
    else text('Compacted task completed.');
  }, {
    sessionOptions: { autoCompactThreshold: 0.2 },
    // This receipt crosses pressure in the 32k window while the 1024-token
    // assistant output and the retained receipt still leave Pi's safety reserve.
    effectValue: 'Large module diagnostic evidence '.repeat(1000),
    usageInputTokens: () => fits.at(-1).estimate.tokens,
  });
  const result = await f.driver.prompt(f.sessionId, 'Create the goal, plan, execute and verify it. ' + 'Module A is already verified; keep its receipt and finish module B. '.repeat(60), { onPermission: () => true });
  const history = await f.driver.history(f.sessionId);
  assert.equal(result.goal.phase, 'complete'); assert.ok(summaries > 0); assert.equal(f.effects.length, 1);
  const goals = history.events.filter(e => e.type === 'goal/change');
  assert.equal(goals[0].data.goal.id, result.goal.id); assert.equal(goals.at(-1).data.goal.phase, 'complete');
  const todos = history.events.filter(e => e.type === 'todo/write');
  assert.deepEqual(todos[0].data.todos, [todo]); assert.deepEqual(todos.at(-1).data.todos, [{ ...todo, status: 'completed' }]);
  const compact = history.events.find(e => e.type === 'compaction/end' && !e.data.error && e.seq > todos[0].seq && e.seq < todos.at(-1).seq);
  assert.ok(compact, 'a real summary must finish while the todo and native goal are still active');
  assert.equal(goals.filter(e => e.seq < compact.seq).at(-1).data.goal.phase, 'active');
  const original = history.events.find(e => e.type === 'user/message' && e.data.source?.kind === 'user');
  const summaryEvents = history.events.filter(e => e.type === 'compaction/summary');
  assert.ok(summaryEvents.some(e => e.data.compactionId === compact.data.compactionId));
  assert.ok(summaryEvents.every(e => !e.data.shadowedSeqs.includes(original.seq)), 'the latest human input must survive independently of the summary');
  const { Session } = await import('@deepseek-ai/dsh-session');
  const restored = new Session(history.meta.id, history.events, history.meta, 'snapshot', history.inheritedEventCount);
  assert.deepEqual(restored.deriveMessages().find(message => message.id === original.data.id), original.data);
  // Pruned result replacements keep their receipt identity without executing again.
  const effectCalls = history.events.filter(e => e.type === 'tool/call' && e.data.name === 'fixture_effect');
  assert.equal(effectCalls.length, 1);
  const receipts = history.events.filter(e => e.type === 'tool/result' && e.data.message.toolCallId === effectCalls[0].data.callId);
  assert.ok(receipts.length >= 1);
  assert.equal(receipts.filter(e => e.surfaceOp === 'append').length, 1);
  assert.equal(JSON.parse(receipts[0].data.message.content[0].text).count, 1);
  assert.equal(await readFile(join(f.root, 'once.txt'), 'utf8'), 'preserved checkpoint');
  assert.ok(fits.every(fit => fit.available >= fit.desiredMaxTokens && fit.effectiveMaxTokens === fit.desiredMaxTokens), 'legal task and summary requests leave the full output reservation');
  assert.ok(history.events.some(event => event.type === 'assistant/message' && event.data.usage?.inputTokens > 0), 'automatic compaction consumes the mock service SSE usage anchor');
  assert.ok(history.events.filter(event => event.type === 'assistant/message').every(event => event.data.usage.outputTokens <= 1024), 'the controlled task responses must respect their 1024-token cap');
  t.diagnostic(JSON.stringify({ fixture: 'goal-todo-pressure', root: f.root, sessionId: f.sessionId, summarySeqs: summaryEvents.map(e => e.seq), fits: fits.map(({ purpose, estimate, available }) => ({ purpose, tokens: estimate.tokens, available })) }));
});

test('structured human resume retains official paused-goal CAS and keeps permissions attached', { timeout: 15000 }, async t => {
  const f = await fixture(t, async ({ body, count, tool, text }) => {
    if (count === 1) tool('create_goal', { objective: 'Pause then resume the controlled objective', max_goal_rounds: 3 });
    else if (count === 2) { const goal = lastGoal(body); tool('update_goal', { goal_id: goal.id, revision: goal.revision, action: 'pause' }); }
    else if (count === 3) text('Paused as requested.');
    else if (count === 4) tool('get_goal', {});
    else if (count === 5) { const goal = lastGoal(body); tool('update_goal', { goal_id: goal.id, revision: goal.revision, action: 'complete' }); }
    else text('Resumed objective complete.');
  });
  const paused = await f.driver.prompt(f.sessionId, 'Create this goal and then pause it until I resume', { onPermission: () => true });
  assert.equal(paused.goal.phase, 'paused'); assert.equal(f.requests.length, 3);
  await assert.rejects(f.driver.controlGoal(f.sessionId, { action: 'resume', goalId: paused.goal.id, revision: paused.goal.revision }), /through prompt/);
  await assert.rejects(f.driver.controlGoal(f.sessionId, { action: 'pause', goalId: paused.goal.id, revision: paused.goal.revision - 1 }), /revision|stale/i);
  assert.equal((await f.driver.getGoal(f.sessionId)).phase, 'paused');
  const approvals = [];
  const resumed = await f.driver.prompt(f.sessionId, 'Resume the paused goal', { resumeGoal: { goalId: paused.goal.id, revision: paused.goal.revision }, onToolPolicy: () => ({ kind: 'ask' }), onPermission(tool) { approvals.push(tool.name); return true; } });
  assert.equal(resumed.goal.phase, 'complete'); assert.equal(resumed.goal.id, paused.goal.id);
  assert.deepEqual(approvals, ['get_goal', 'update_goal']); assert.equal(f.requests.length, 6);
});

test('stopping and restarting disarms native goal until human continuation and does not replay completed side effects', { timeout: 20000 }, async t => {
  let resumed = false;
  const f = await fixture(t, async ({ body, count, tool, text }) => {
    if (!resumed) {
      if (count === 1) tool('create_goal', { objective: 'Preserve first module and complete after restart', max_goal_rounds: 3 });
      else if (count === 2) tool('fixture_effect', {});
      else text('CHECKPOINT');
    } else {
      const lastUser = body.messages.findLastIndex(m => m.role === 'user');
      const tools = body.messages.slice(lastUser + 1).filter(m => m.role === 'tool');
      const automatic = JSON.stringify(body.messages[lastUser]?.content).includes('<goal_round>');
      if (!tools.length) tool('get_goal', {});
      else if (tools.length === 1) { const goal = lastGoal(body); tool('update_goal', { goal_id: goal.id, revision: goal.revision, action: automatic ? 'complete' : 'resume' }); }
      else text(automatic ? 'DONE' : 'Goal rearmed.');
    }
  });
  const controller = new AbortController();
  const cancelled = await f.driver.prompt(f.sessionId, 'Create the goal and save the first module', { signal: controller.signal, onPermission: () => true, onEvent(e) { if (e.type === 'text_delta' && e.text === 'CHECKPOINT') controller.abort(); } });
  assert.equal(cancelled.stopReason, 'cancelled'); assert.equal(cancelled.goal.activation, 'disarmed');
  assert.equal(f.effects.length, 1); const before = await stat(join(f.root, 'once.txt'));
  const historyBefore = await f.driver.history(f.sessionId);
  const requestCount = f.requests.length;
  await f.restart(); await delay(100); assert.equal(f.requests.length, requestCount);
  resumed = true;
  const result = await f.driver.prompt(f.sessionId, 'Continue the same goal from the preserved checkpoint', { onPermission: () => true });
  assert.equal(result.goal.phase, 'complete'); assert.equal(result.goal.id, cancelled.goal.id);
  assert.equal(f.effects.length, 1); assert.equal((await stat(join(f.root, 'once.txt'))).mtimeMs, before.mtimeMs);
  assert.equal(await readFile(join(f.root, 'once.txt'), 'utf8'), 'preserved checkpoint');
  const history = await f.driver.history(f.sessionId);
  assert.deepEqual(history.events.slice(0, historyBefore.events.length), historyBefore.events);
  assert.equal(history.events.filter(e => e.type === 'tool/result' && e.data.message.toolCallId === 'call-2').length, 1);
});

import { appendPluginRecord, pluginRecordOf } from '@deepseek-ai/dsh-session';

const recordType = 'plugin:codebuddy/team-budget';
const locks = new WeakMap();

export function taskInput(root, ctx) {
  const goal = ctx?.goals?.get(root);
  if (goal) return root.session.log.findLast(e => e.type === 'user/message' && e.data.source?.kind === 'user' && e.time <= goal.createdAt)
    ?? root.session.log.find(e => e.type === 'user/message' && e.data.source?.kind === 'user');
  return root.session.log.findLast(e => e.type === 'user/message' && e.data.source?.kind === 'user');
}

export function taskRoot(ctx, parent) {
  let root = parent;
  const seen = new Set();
  // Forks also carry parentSession for history. Only delegated agents
  // inherit their parent’s task budget, including a child of a fork.
  while (root.session.header.origin === 'subagent') {
    if (!root.session.header.parentSession) throw new Error('Team budget owner is unavailable');
    if (seen.has(root.id)) throw new Error('Invalid native parent chain');
    seen.add(root.id);
    root = ctx.agents.get(root.session.header.parentSession);
    if (!root) throw new Error('Team budget owner is unavailable');
  }
  return root;
}

export function teamBudgetRecord(log, inputId) {
  const record = log.map(pluginRecordOf).findLast(r => r?.type === recordType && r.data?.inputId === inputId)?.data;
  if (record && (record.version !== 1 || !Number.isSafeInteger(record.limit) || record.limit < 1))
    throw new Error('The persisted task team size is invalid; admission remains closed');
  return record;
}

// Serialize admission only. Native catalogs/inboxes own participation; there is
// no second member lifecycle or counter to reconcile after a crash.
export async function withTeamBudget(ctx, parent, requested, targetId, signal, action) {
  const root = taskRoot(ctx, parent);
  const previous = locks.get(root) ?? Promise.resolve();
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const queued = previous.then(() => gate);
  locks.set(root, queued);
  await previous;
  try {
    signal?.throwIfAborted();
    // A saved position can be created by an earlier queued dispatch. Resolve
    // its native identity under the same admission lock before counting it.
    if (typeof targetId === 'function') targetId = targetId();
    const input = taskInput(root, ctx);
    if (!input) {
      if (requested !== undefined) throw new Error('A team size requires an admitted user task');
      return await action();
    }
    const key = input.data.id;
    let budget = teamBudgetRecord(root.session.log, key);
    if (requested !== undefined) {
      if (!Number.isSafeInteger(requested) || requested < 1) throw new Error('teamSize must include the coordinator and be a positive integer');
      if (parent !== root) throw new Error('Only the task coordinator can establish the team size');
      if (budget && requested > budget.limit) throw new Error('The model cannot increase this task team size');
      if (!budget || requested < budget.limit) {
        budget = { version: 1, inputId: key, limit: requested };
        appendPluginRecord(root.session, recordType, budget);
      }
    }
    if (!budget) return await action();
    const children = await ctx.subagents.listDescendants(root.id, signal);
    const participants = new Set([root.id]);
    const catalogs = new Map();
    for (const child of children) {
      if (!catalogs.has(child.parentId)) catalogs.set(child.parentId, await ctx.subagents.listChildren(child.parentId, signal));
      const createdAt = catalogs.get(child.parentId).find(entry => entry.id === child.id)?.createdAt;
      if (createdAt >= input.time) { participants.add(child.id); continue; }
      const observation = await ctx.sessionQuery.observeSession(child.id, { signal, projectionMode: 'none' });
      try {
        const fromParent = message => message?.source?.kind === 'agent-message' && message.source.senderSessionId === child.parentId;
        if (observation.events.some(e => e.seq >= observation.inheritedEventCount && e.time >= input.time &&
          (e.type === 'user/message' && fromParent(e.data) ||
           e.type === 'agent/inbox/spliced' && e.data.inserted?.some(fromParent)))) participants.add(child.id);
      } finally { observation[Symbol.dispose](); }
    }
    // Messages to the parent do not add a participant. Existing children are
    // counted once even after completion, cancellation or cold recovery.
    if (targetId && !children.some(c => c.id === targetId)) return await action();
    if ((!targetId || !participants.has(targetId)) && participants.size >= budget.limit)
      throw new Error(`TEAM_SIZE_LIMIT: ${participants.size}/${budget.limit} participants including the coordinator. Reuse an existing participant; completed members still count.`);
    signal?.throwIfAborted();
    return await action();
  } finally {
    release();
    if (locks.get(root) === queued) locks.delete(root);
  }
}

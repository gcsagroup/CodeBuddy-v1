import { appendPluginRecord, pluginRecordOf } from '@deepseek-ai/dsh-session';
import timers from 'node:timers/promises';

export const GOAL_CONNECTION_RECOVERY = 'plugin:codebuddy/goal-connection-recovery';
const delays = [30000, 60000];
const connectionFailures = new Set(['TRANSPORT', 'TIMEOUT']);

// Count committed reservations across turns and cold resumes, never inherited
// parent history. Unknown records fail closed instead of replenishing a budget.
function reservations(agent, goalId) {
  let count = 0;
  for (const event of agent.session.log) {
    if (!agent.session.isOwnSeq(event.seq)) continue;
    const record = pluginRecordOf(event);
    if (record?.type !== GOAL_CONNECTION_RECOVERY) continue;
    if (!record.data || typeof record.data.goalId !== 'string') return delays.length;
    if (record.data.goalId !== goalId) continue;
    if (record.data.version !== 1 || record.data.attempt !== count + 1) return delays.length;
    count++;
  }
  return count;
}

/** Extend the native request-error boundary; never replay a turn or a tool. */
export function installGoalConnectionRecovery(ctx, settingsFor) {
  const lifetime = new AbortController();
  const pending = new Set();
  const release = ctx.on('agent/request-error', async (input, next) => {
    const {agent, failure, retryPolicy:policy, signal} = input;
    const settings = settingsFor(agent), goal = ctx.goals.get(agent);
    // A custom lead's selected request can differ from its startup defaults.
    // Consume the native selector/header, including pending explicit changes.
    const selection = () => ctx.sessionProjections.stateOf(agent.session, 'modelSelection')?.pending ??
      agent.session.requestHeader()?.config ?? agent.options;
    const {provider, model} = selection();
    const boundary = agent.session.log.length;
    // Let the configured native retry chain run first. Its counters stay spent:
    // one reservation adds one model attempt, not a fresh chain of retries.
    const decision = await next();
    if (decision !== undefined) return decision;
    if (signal.aborted || lifetime.signal.aborted || settings?.teamCollaboration !== true ||
        agent.session.header.origin === 'subagent' || !goal || goal.phase !== 'active' || goal.activation !== 'armed' ||
        goal.roundsStarted > goal.maxGoalRounds || !connectionFailures.has(failure.code) ||
        policy?.mode !== 'normal' || policy.maxRetries <= 0 || !policy.retryableCodes.includes(failure.code) ||
        failure.status !== undefined && failure.status >= 400 && ![408, 429].includes(failure.status) && failure.status < 500)
      return;
    const count = reservations(agent, goal.id);
    if (count >= delays.length) return;
    // Snapshot configuration ownership; changing it cannot silently turn this
    // reservation into a request with a different model or permission scope.
    const valid = () => {
      const current = ctx.goals.get(agent);
      return !signal.aborted && !lifetime.signal.aborted && input.provider === provider && settingsFor(agent) === settings &&
        selection().provider === provider && selection().model === model &&
        current?.id === goal.id && current.revision === goal.revision && current.phase === 'active' && current.activation === 'armed' &&
        !agent.session.log.slice(boundary).some(e => ['permission/preset', 'sandbox/mode', 'approval/policy'].includes(e.type));
    };
    if (!valid()) return;
    const retryAfter = failure.providerRetryAfterMs;
    // Never override a supplier's longer wait with an earlier local retry.
    if (retryAfter !== undefined && (!Number.isFinite(retryAfter) || retryAfter > delays[count])) return;
    appendPluginRecord(agent.session, GOAL_CONNECTION_RECOVERY, {
      version:1, goalId:goal.id, revision:goal.revision, attempt:count + 1,
      turn:input.turn, step:input.step, provider:input.provider, model,
      failure:{code:failure.code, ...(failure.status === undefined ? {} : {status:failure.status})},
      delayMs:delays[count],
    });
    // Flush before waiting or requesting. A failed flush cannot yield a retry.
    await ctx.sessions.flush(agent.session);
    if (!valid()) return;
    const controller = new AbortController();
    const stopOnGoalChange = ctx.on('goal/changed', event => {
      if (event.agent === agent && !valid()) controller.abort();
    });
    const wait = timers.setTimeout(delays[count], undefined, {signal:AbortSignal.any([signal, lifetime.signal, controller.signal])});
    pending.add(wait);
    try { await wait; }
    catch (error) { if (error.name !== 'AbortError') throw error; }
    finally { pending.delete(wait); stopOnGoalChange(); }
    if (valid() && !controller.signal.aborted) return {kind:'retry'};
  }, {prepend:true});
  return async () => {
    release(); lifetime.abort();
    await Promise.allSettled([...pending]);
  };
}

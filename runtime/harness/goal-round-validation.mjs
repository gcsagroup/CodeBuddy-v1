import { isAgentLoopRequest, lastAssistantStreamChunk, resolveRetryPolicy } from '@deepseek-ai/dsh-llm';

export const GOAL_ROUND_NO_ACTION = 'GOAL_ROUND_NO_ACTION';
const correction = 'The automatic goal round returned only narration without taking any action. The native goal is still active; that response did not complete it. Continue with an actual tool call: inspect or do remaining work, or call get_goal and then update_goal(action="complete") if the objective has been verified. Completion still requires the existing delivery checks. Do not repeat a completion report in place of the goal tool, invent results, or redo confirmed effects.';

// Native input provenance and receipts define an empty automatic round. Never
// interpret completion prose or turn a task-board snapshot into a Goal verdict.
function emptyAutomaticRound(ctx, agent) {
  const goal = ctx.goals.get(agent);
  if (goal?.phase !== 'active' || goal.activation !== 'armed') return false;
  let round;
  for (let i = agent.session.log.length - 1; i >= 0; i--) {
    const event = agent.session.log[i];
    if (!agent.session.isOwnSeq(event.seq)) continue;
    if (event.type === 'turn/start') break;
    if (event.type === 'tool/call') return false;
    if (event.type !== 'user/message') continue;
    const source = event.data.source;
    if (source.kind === 'runtime-context' || source.kind === 'model-selection') continue;
    if (source.kind !== 'goal' || source.round <= 0) return false;
    round = source;
  }
  return round?.goalId === goal.id && round.revision === goal.revision;
}

export function installGoalRoundValidation(ctx) {
  const releaseStream = ctx.on('llm/stream', (options, next) => {
    const agent = ctx.agents.get(options.sessionId);
    if (!isAgentLoopRequest(options) || !agent || agent.session.header.origin === 'subagent' ||
        !['get_goal', 'update_goal'].every(name => options.tools?.some(tool => tool.name === name)) ||
        !emptyAutomaticRound(ctx, agent)) return next();
    return (async function* () {
      let action = false;
      for await (const chunk of next()) {
        action ||= chunk.type === 'block-end' && chunk.block.type === 'tool-call';
        if (chunk.type === 'finish' && chunk.reason.kind === 'stop' && !action && emptyAutomaticRound(ctx, agent)) {
          yield { ...chunk, reason: { kind: 'error', failure: { code: GOAL_ROUND_NO_ACTION, message: correction } } };
        } else yield chunk;
      }
    })();
  });
  const releaseContext = ctx.systemPrompt.context({
    name: 'codebuddy:goal-round-recovery', order: 132, required: true, interpolate: false,
    text: ({agent}) => {
      if (!agent) return '';
      const event = agent.session.log.findLast(event => agent.session.isOwnSeq(event.seq) &&
        ['assistant/attempt', 'assistant/message', 'step/start', 'turn/start', 'turn/end'].includes(event.type));
      if (event?.type !== 'assistant/attempt') return '';
      const finish = lastAssistantStreamChunk(event.data.stream, 'finish');
      return finish?.reason.kind === 'error' && finish.reason.failure.code === GOAL_ROUND_NO_ACTION ? correction : '';
    },
  });
  const releasePolicy = ctx.on('agent/request-error', (input, next) => {
    if (input.failure.code === GOAL_ROUND_NO_ACTION && input.retryPolicy?.mode === 'always') {
      const {initialDelayMs, maxDelayMs, jitterRatio} = input.retryPolicy;
      input.retryPolicy = resolveRetryPolicy({mode: 'normal', retryableCodes: [GOAL_ROUND_NO_ACTION],
        backoff: {initialDelayMs, maxDelayMs, jitterRatio}}, 'goal-round bounded recovery');
    }
    return next();
  }, {prepend: true});
  return () => { releasePolicy(); releaseContext(); releaseStream(); };
}

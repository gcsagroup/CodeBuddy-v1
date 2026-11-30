import { isDeepStrictEqual } from 'node:util';

// Session remains the only call/step ledger. This rare configuration proposal
// reads native events rather than guessing turn identity from a tool call ID.
export function agentDraftOrigin(inspection, exec) {
  const own = inspection.events.filter(event => event.seq >= inspection.inheritedEventCount);
  const start = own.findLast(event => event.type === 'step/start');
  const fail = () => { throw new Error('A unique live native tool call is required to propose an agent candidate'); };
  if (!start || own.some(event => event.seq > start.seq && event.type === 'step/end' &&
      event.data.turn === start.data.turn && event.data.step === start.data.step)) fail();
  const events = own.filter(event => event.seq > start.seq);
  const unique = values => { if (values.length !== 1) fail(); return values[0]; };
  const calls = id => events.filter(event => event.type === 'tool/call' && event.data.callId === id &&
    event.data.turn === start.data.turn && event.data.step === start.data.step);
  let event;
  if (!exec.parent) {
    event = unique(calls(exec.callId));
    if (exec.rootCallId !== exec.callId) fail();
  } else {
    event = unique(events.filter(event => event.type === 'tool/ptc-dispatch-start' && event.data.subCallId === exec.callId));
    const visited = new Set([exec.callId]);
    let current = event;
    for (;;) {
      if (current.data.rootCallId !== exec.rootCallId || visited.has(current.data.parentCallId)) fail();
      visited.add(current.data.parentCallId);
      if (current.data.parentCallId === exec.rootCallId) {
        const root = unique(calls(exec.rootCallId));
        if (root.seq >= current.seq) fail();
        break;
      }
      const parent = unique(events.filter(item => item.type === 'tool/ptc-dispatch-start' && item.data.subCallId === current.data.parentCallId));
      if (parent.seq >= current.seq) fail();
      current = parent;
    }
  }
  let args = event.data.arguments;
  if (event.type === 'tool/call') {
    try { args = JSON.parse(args); } catch { fail(); }
  }
  if (event.data.name !== exec.name || !isDeepStrictEqual(args, exec.arguments)) fail();
  return { nativeSessionId: exec.agent.id, eventSeq: event.seq, callId: exec.callId, eventType: event.type };
}

export async function prepareAgentDraftOrigin(ctx, exec) {
  const session = exec.agent.session;
  const assertIdentity = () => {
    exec.signal.throwIfAborted();
    if (ctx.agents.get(exec.agent.id) !== exec.agent || ctx.sessions.get(exec.agent.id) !== session ||
        exec.agent.session !== session || session.header.origin === 'subagent')
      throw new Error('The originating root agent is no longer available');
  };
  assertIdentity();
  const origin = agentDraftOrigin(await ctx.sessionController.inspect(exec.agent.id, exec.signal), exec);
  // PTC child starts are not covered by the ordinary top-level checkpoint.
  // The installed JSONL persistence listener must finish before Store cites it.
  if (!await ctx.sessions.flush(session)) throw new Error('Native proposal persistence is unavailable');
  assertIdentity();
  const current = agentDraftOrigin(await ctx.sessionController.inspect(exec.agent.id, exec.signal), exec);
  if (!isDeepStrictEqual(current, origin)) throw new Error('The originating native call changed');
  assertIdentity();
  // The native step awaits this tool's return. Its Stop path first aborts the
  // execution signal, so queue admission needs no second synchronous log API.
  return { origin, assertCurrent: assertIdentity };
}

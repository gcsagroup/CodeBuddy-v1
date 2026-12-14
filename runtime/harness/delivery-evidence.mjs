import { lastAssistantStreamChunk } from '@deepseek-ai/dsh-llm';
import { backgroundProcessReceipt } from './job-process-receipt.mjs';

// Additive presentation metadata on the registered native definitions. No
// stdout parsing, task verdict, extra journal or replay of tool actions.
export function installDeliveryEvidence(ctx) {
  for (const name of ['pwsh', 'bash', 'write', 'edit', 'job_output']) {
    const tool = ctx.tools.get(name);
    if (!tool) continue;
    const original = tool.output;
    const output = { ...original,
      render(args, value) {
        const content = original.render(args, value);
        return name === 'write' && typeof args.content === 'string'
          ? [...content, { type: 'text', text: `Written content length: ${[...args.content].length} Unicode characters. This count does not establish content correctness.` }]
          : content;
      },
      presentationMeta(args, value) {
      const meta = original.presentationMeta?.(args, value) ?? {};
      if (name === 'job_output') {
        const receipt = backgroundProcessReceipt(value);
        return receipt ? { ...meta, codebuddyDelivery: { version: 1, tool: name, ...receipt } } : meta;
      }
      const receipt = name === 'pwsh' || name === 'bash'
        ? value.kind === 'foreground' ? { kind: 'process', command: args.command,
          cwd: value.cwd, exit: value.exitCode, interrupted: Boolean(value.aborted),
          timedOut: Boolean(value.timedOut), signal: value.signal ?? null,
          denied: Boolean(value.sandbox?.denied), runnerFailed: Boolean(value.sandbox?.runnerFailed) }
          : { kind: 'process-pending' }
        : { kind: 'write', path: value.path,
          ...(name === 'write' && typeof args.content === 'string' ? { characters: [...args.content].length } : {}) };
      return { ...meta, codebuddyDelivery: { version: 1, tool: name, ...receipt } };
    } };
    tool.output = output;
    ctx.effect(() => () => { if (tool.output === output) tool.output = original; });
  }
}

// Presentation only. Equal commands do not establish equal inputs, coverage
// or intent. Never expose commands, directories or process output in the UI.
export function teamExecutionActivity(journal) {
  const seen = new Map(), repeats = [];
  let lastWrite;
  for (const item of [...journal].sort((a, b) => a.time - b.time)) {
    if (item.kind === 'write') { lastWrite = item.time; continue; }
    if (item.kind !== 'process' || !item.command || item.commandTruncated || !item.cwd) continue;
    const key = JSON.stringify([item.tool, item.cwd, item.command]);
    const prior = seen.get(key);
    if (prior && item.startedAt >= prior.time) {
      repeats.push({ time: item.time, memberId: item.memberId, previousExit: prior.exit,
        memberChanged: item.memberId !== prior.memberId,
        writeObserved: lastWrite > prior.time && lastWrite <= item.startedAt });
    }
    seen.set(key, item);
  }
  return { repeatCount: repeats.length, recent: repeats.slice(-5).reverse() };
}

export function deliveryEvidence(events, inheritedEventCount = 0, { limit = 12, includeProcessOutput = false, callId } = {}) {
  const receipts = [], calls = new Map(), senders = new Map();
  let received = 0;
  for (const event of events) {
    if (event.seq < inheritedEventCount) continue;
    // Received native messages, not send attempts or a report's prose. The
    // recipient journal also survives cold recovery without a second ledger.
    if (event.type === 'user/message' && event.data.source?.kind === 'agent-message') {
      const senderSessionId = event.data.source.senderSessionId;
      const previous = senders.get(senderSessionId);
      senders.set(senderSessionId, { senderSessionId, count: (previous?.count ?? 0) + 1,
        lastMessageId: event.data.id, lastSeq: event.seq, lastTime: event.time });
      received++;
    }
    if (event.type === 'tool/call') calls.set(event.data.callId, {tool:event.data.name, time:event.time});
    if (event.type !== 'tool/result') continue;
    const message = event.data.message;
    const call = calls.get(message.toolCallId), tool = call?.tool;
    if (!tool) continue;
    const meta = event.data.meta?.codebuddyDelivery;
    const receipt = { callId: message.toolCallId, seq: event.seq, time: event.time,
      ...(Number.isFinite(call.time) ? {startedAt:call.time} : {}),
      turn: event.data.turn, tool, isError: message.isError === true };
    if (meta?.version === 1 && meta.tool === tool && !receipt.isError) {
      const { version, tool: _tool, ...facts } = meta;
      Object.assign(receipt, facts);
    } else receipt.kind = 'unavailable';
    const failedProcess = receipt.kind === 'process' &&
      (Number.isInteger(receipt.exit) && receipt.exit !== 0 || receipt.interrupted ||
       receipt.timedOut || receipt.denied || receipt.runnerFailed);
    if (receipt.isError || failedProcess) {
      // A missing successful-process receipt is not evidence that the tool is
      // unavailable. Preserve the observed rejection so the lead can diagnose
      // ownership, dependencies or execution; its prose never controls state.
      // Native command failures can still have isError=false. Their diagnostics
      // must reach the lead as well; test runners often put assertions at the end.
      const output = (message.content ?? []).filter(block => block.type === 'text').map(block => block.text).join('\n');
      const omitted = '\n[Middle omitted from diagnostic excerpt]\n';
      receipt.errorOutput = output.length <= 2000 ? output
        : output.slice(0, 1000) + omitted + output.slice(-(1000 - omitted.length));
      receipt.errorOutputTruncated = output.length > 2000;
    }
    const check = event.data.meta?.codebuddySummaryCheck;
    if (!receipt.isError && check?.version === 1 && typeof check.valid === 'boolean')
      Object.assign(receipt, { kind: 'summary-validation', characters: check.characters,
        maxChars: check.maxChars, valid: check.valid, correctionBudgetExhausted: check.correctionBudgetExhausted === true });
    if (receipt.kind !== 'unavailable' || receipt.isError || ['pwsh', 'bash', 'write', 'edit'].includes(tool)) receipts.push(receipt);
  }
  const lastWrite = receipts.findLast(r => r.kind === 'write');
  const bySender = [...senders.values()].sort((a, b) => a.lastSeq - b.lastSeq);
  // An explicit detail read must not repeat the last twelve unrelated receipts
  // on every page. Keep the selected native summary and the original full detail.
  const selected = callId !== undefined ? receipts.filter(receipt => receipt.callId === callId)
    : limit === 0 ? [] : receipts.slice(-limit);
  const result = { total: receipts.length, omitted: receipts.length - selected.length,
    communication: { received, omittedSenders: Math.max(0, bySender.length - limit),
      bySender: limit === 0 ? [] : bySender.slice(-limit),
      scope: 'Own native recipient journal, across this session history; excludes inherited messages. Receipt is not proof of model processing, reply, use, or requirement coverage. Compare sender IDs and times with the relevant task; lead dispatch is not peer exchange.' },
    receipts: selected.map(r => ({ ...r,
      ...(r.kind === 'process' ? { laterWriteInSession: Boolean(lastWrite && lastWrite.seq > r.seq),
        workspaceFreshness: 'unknown' } : {}),
      ...(r.command?.length > 512 ? { command: r.command.slice(0, 512), commandTruncated: true } : {}),
    })) };
  if (includeProcessOutput) {
    // A zero-exit probe can reveal a defect before its author has recorded a
    // review. Preserve observations at takeover; never infer a verdict from them.
    let remaining = 8000;
    for (const receipt of [...result.receipts].reverse()) {
      if (receipt.kind !== 'process') continue;
      const event = events.find(e => e.seq === receipt.seq && e.type === 'tool/result');
      const output = (event?.data.message.content ?? []).filter(block => block.type === 'text').map(block => block.text).join('\n');
      const size = Math.min(2000, remaining);
      if (!size) { receipt.outputOmitted = true; continue; }
      const omitted = '\n[Middle omitted from native output]\n';
      const head = Math.floor((size - omitted.length) / 2);
      receipt.outputTruncated = output.length > size;
      receipt.outputExcerpt = !receipt.outputTruncated ? output : size <= omitted.length ? output.slice(0, size)
        : output.slice(0, head) + omitted + output.slice(-(size - head - omitted.length));
      remaining -= receipt.outputExcerpt.length;
    }
  }
  return result;
}

export function validateDeliverySummary(summary, maxChars) {
  const characters = [...summary].length;
  return { characters, maxChars, valid: characters <= maxChars,
    ...(characters > maxChars ? { feedback: 'Shorten the summary; retain detailed evidence in the linked artifact. Do not truncate evidence or repeat side effects.' } : {}) };
}

// Overview presentation only: keep findings and failure diagnostics, but link
// nested proof bodies instead of copying them into every inspection. Canonical
// metadata and explicit callId detail reads remain unchanged.
export function compactReviewEvidence(value) {
  // Do not reinterpret prose or hide any negative/unknown coverage. This is
  // an index of a recorded positive assessment, never an acceptance decision.
  if (value.verdict !== 'passed' || value.isError || value.remaining_issues?.length ||
      !Array.isArray(value.coverage) || !value.coverage.length ||
      value.coverage.some(item => item.status !== 'passed')) return value;
  const { review, coverage, ...record } = value;
  return { ...record, coverageSummary: { passed: coverage.length, total: coverage.length },
    reviewDetail: 'Full review and requirement mapping: team_task_get(detail="full") or inspect_agent_delivery by sessionId/callId. This summary does not establish semantic coverage.' };
}

export function compactDeliveryEvidence(value) {
  if (!value.receipts) return value;
  return { ...value, receipts: value.receipts.map(({ checks, artifacts, command, ...receipt }) => ({
    ...compactReviewEvidence(receipt),
    ...(command !== undefined ? { command: command.slice(0, 120),
      ...(command.length > 120 ? { commandTruncated: true } : {}) } : {}),
    ...(artifacts ? { artifacts: artifacts.map(({ sha256, ...file }) => file) } : {}),
    ...(checks ? { checks: checks.map(({ command, output, artifacts, ...check }) => ({
      ...check, detail: 'inspect_agent_delivery by sessionId/callId',
    })) } : {}),
  })) };
}

// Only committed structured tool metadata can consume the correction budget.
// A child's next native step is blocked after the initial draft and one failed
// correction. This is an unfinished delivery, never a task-success verdict.
export function summaryDraftState(events, since = 0) {
  let failures = 0;
  for (const event of events) {
    if (event.time < since || event.type !== 'tool/result' || event.data.message?.isError) continue;
    const check = event.data.meta?.codebuddySummaryCheck;
    if (check?.version !== 1 || typeof check.valid !== 'boolean') continue;
    failures = check.valid ? 0 : failures + 1;
  }
  return { failures, exhausted: failures >= 2 };
}

// Read-only diagnostics from native unsuccessful attempts. These are not tool
// receipts, task verdicts or a second retry budget. A later success retains the
// historical failure; the caller must use the current turn boundary separately.
export function deliveryGenerationFailures(events, inheritedEventCount = 0, { limit = 6 } = {}) {
  const attempts = [];
  let latest;
  for (const event of events) {
    if (event.seq < inheritedEventCount) continue;
    if (event.type === 'assistant/attempt') {
      latest = undefined;
      const reason = lastAssistantStreamChunk(event.data.stream, 'finish')?.reason;
      if (reason?.kind !== 'error') continue;
      latest = { seq: event.seq, time: event.time, turn: event.data.turn, step: event.data.step,
        code: reason.failure.code, message: reason.failure.message.slice(0, 1000),
        messageTruncated: reason.failure.message.length > 1000 };
      attempts.push(latest);
    } else if (event.type === 'llm/retry' && latest && event.data.turn === latest.turn &&
        event.data.step === latest.step && event.data.failure.code === latest.code) {
      const { retryId, retry, maxRetries, delayMs } = event.data;
      latest.retry = { seq: event.seq, retryId, retry, maxRetries, delayMs };
    } else if (['assistant/message', 'step/start', 'turn/start', 'turn/end'].includes(event.type)) latest = undefined;
  }
  return attempts.length ? { generationFailures: { total: attempts.length,
    omitted: Math.max(0, attempts.length - limit), attempts: attempts.slice(-limit) } } : {};
}

export function deliveryTurnBoundary(events) {
  const boundary = events.findLast(event => event.type === 'turn/start' || event.type === 'turn/end');
  const reason = boundary?.data.reason;
  // Keep native turn failures separate from commands and model-written reasons.
  // The full error remains in the native journal; this is a bounded projection.
  const error = reason?.kind === 'error' ? reason.error : undefined;
  return { boundary: boundary?.type ?? null, reason: reason?.kind ?? null,
    ...deliveryGenerationFailures(events),
    ...(error ? { terminalError: {
      ...(typeof error.code === 'string' ? { code: error.code } : {}),
      ...(typeof error.message === 'string' ? { message: error.message.slice(0, 2000), messageTruncated: error.message.length > 2000 } : {}),
    } } : {}) };
}

export function inspectOwnDelivery(agent, signal, options) {
  signal?.throwIfAborted();
  // The caller already owns this live session. Observing it again can wait on
  // its own active turn; inherited receipts must not become its own evidence.
  const events = agent.session.log.filter(event => agent.session.isOwnSeq(event.seq));
  return { sessionId: agent.id, ...deliveryTurnBoundary(events),
    ...deliveryEvidence(events, 0, options), ...deliveryDetail(events, options) };
}

// Project the committed call/result, not a second execution or a summary of its
// meaning. Paging preserves even successful output which contradicts a report.
// Callers filter ownership/inheritance before reaching this projection.
function deliveryDetail(events, { callId, offset = 0 } = {}) {
  if (callId === undefined) return {};
  if (!Number.isSafeInteger(offset) || offset < 0) throw new Error('Evidence offset must be a nonnegative safe integer');
  const call = events.findLast(e => e.type === 'tool/call' && e.data.callId === callId);
  if (!call) {
    const recent = deliveryEvidence(events, 0, { limit: 4 }).receipts
      .map(({ callId, tool, kind, exit, isError }) => ({ callId, tool, kind, exit, isError }));
    throw new Error('No own committed tool call with this callId in the selected session. ' +
      'Recent own receipt references: ' + JSON.stringify(recent) +
      '. Use the recorded callId in this session; childId selects a direct child, otherwise inspection is of yourself. ' +
      'These are lookup hints, not passing checks. Do not rerun a command merely to obtain an ID.');
  }
  const result = events.find(e => e.seq > call.seq && e.type === 'tool/result' && e.data.message.toolCallId === callId);
  const serialized = JSON.stringify({ call: call.data, result: result?.data ?? null });
  if (offset > serialized.length) throw new Error('Evidence offset exceeds the recorded payload');
  const end = Math.min(offset + 12000, serialized.length);
  return { detail: { callId, callSeq: call.seq, resultSeq: result?.seq ?? null,
    status: result ? 'recorded' : 'pending', encoding: 'json', offsetUnit: 'utf16',
    offset, totalChars: serialized.length, nextOffset: end < serialized.length ? end : null,
    text: serialized.slice(offset, end) } };
}

export async function inspectChildDelivery(ctx, parent, childId, signal, options) {
  const observation = await ctx.sessionQuery.observeSession(childId, { signal, projectionMode: 'none' });
  try {
    signal?.throwIfAborted();
    if (observation.header.origin !== 'subagent' || observation.header.parentSession !== parent.id)
      throw new Error('Delivery evidence must belong to a direct child of this conversation');
    const events = observation.events.filter(e => e.seq >= observation.inheritedEventCount);
    return { childId, sessionId: childId, ...deliveryTurnBoundary(events),
      ...deliveryEvidence(events, 0, options), ...deliveryDetail(events, options) };
  } finally { observation[Symbol.dispose](); }
}

export async function requireDeliveryDependencies(ctx, parent, dependencies, signal) {
  for (const dependency of dependencies ?? []) {
    const evidence = await inspectChildDelivery(ctx, parent, dependency.childId, signal, { limit: Infinity });
    const receipt = evidence.receipts.find(r => r.callId === dependency.callId);
    const superseded = receipt && evidence.receipts.some(r => r.kind === 'write' && r.path === receipt.path && r.seq > receipt.seq);
    if (evidence.boundary !== 'turn/end' || evidence.reason !== 'completed' || receipt?.kind !== 'write' || receipt.isError || superseded)
      throw new Error('Dependency not ready, unavailable or superseded. Continue independent work; inspect the producer before delegating dependent work.');
  }
}

import { assembleAssistantStream, assistantStreamChunks, isAgentLoopRequest, lastAssistantStreamChunk, resolveRetryPolicy } from '@deepseek-ai/dsh-llm';
import { createHash } from 'node:crypto';
import { validateJsonSchemaValue } from '@deepseek-ai/dsh-tools';

export const REPEATED_TOOL_CALL_THRESHOLD = 8;
export const TOOL_CALL_REPETITION_CODE = 'TOOL_CALL_REPETITION';
export const SINGLE_CALL_RECOVERY_FINISH = 'codebuddy-single-call-recovery';
const recoveryInstruction = 'Your previous response repeated or unavailable tool calls, speculative shell commands, discovery queries, edit targets or attempts to create an active goal without receiving results. That entire batch was rejected BEFORE execution; none of its proposed calls ran. Earlier successful receipts remain valid. To recover this step, choose just the next necessary tool call, then wait for its result before deciding what to do next. For discovery use one focused search, inspect its results, then use the available tools. For receipt lookup, inspect_agent_delivery with no arguments lists your own recorded call IDs. Do not guess IDs. Consolidate each recipient’s outstanding instructions into one message and wait for the reply. For edits use the current file and one exact replacement. Continue ALL requested work from confirmed state; do not repeat already completed effects or claim that rejected proposals succeeded.';
const interruptedBatchInstruction = 'The previous multi-tool generation failed before tool execution. None of the proposed calls from that failed response ran; earlier successful tool receipts remain valid. Continue the original task in smaller stages: propose the next necessary calls, inspect their actual results, then continue ALL remaining work. Reuse confirmed results instead of regenerating the entire batch of checks. Normal distinct calls have no total count limit. Do not omit work, replay confirmed effects, or claim that the discarded proposals succeeded.';
const outputLimitInstruction = 'The previous response exhausted its output limit before it could commit. Its proposed tool calls did not execute; earlier successful receipts and files remain valid. Continue with a short next-step decision and one bounded implementation or check, then inspect the result before continuing. For a large file, write a coherent initial section and append or edit the remaining sections in later calls; do not regenerate the whole project or repeat the previous long analysis. Complete every required behavior and verification. The model, output budget and native retry limit are unchanged.';

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  return value;
}

function currentFailedAttempt(agent) {
  const event = agent?.session?.log.findLast(event => agent.session.isOwnSeq(event.seq) &&
    ['assistant/attempt', 'assistant/message', 'step/start', 'turn/start', 'turn/end'].includes(event.type));
  return event?.type === 'assistant/attempt' ? event : undefined;
}

// A recovered burst of edits can resume across the next few steps without
// ever running a check. Stage four follow-ups, or one full observation
// threshold while the delegate is still committing edits without a check.
// For other batches require two separate recoveries and stage only two steps.
// Derive this from committed native events; no counter survives new input.
function recurrentBatch(agent) {
  const { session } = agent;
  let steps = 0, recent, sawProcess = false, editing = false;
  const recoveries = new Set();
  for (let i = session.log.length - 1; i >= 0; i--) {
    const event = session.log[i];
    if (!session.isOwnSeq(event.seq) || ['turn/start', 'turn/end'].includes(event.type)) break;
    if (event.type === 'user/message' && !['runtime-context', 'skill-catalog', 'time-context'].includes(event.data.source?.kind)) break;
    if (event.type === 'tool/result') {
      const receipt = event.data.meta?.codebuddyDelivery;
      if (receipt?.kind === 'process') sawProcess = true;
      if (steps < 4 && receipt?.kind === 'write' && receipt.tool === 'edit' && !event.data.message?.isError) editing = true;
    }
    if (event.type === 'assistant/attempt' && recoveries.has(event.seq)) {
      if (recent) return steps <= 4 ? recent : undefined;
      if (!sawProcess) {
        // Harness packs consecutive deltas in durable attempts. Count calls,
        // not fragments, without assembling partial JSON from a rejected stream.
        const edits = new Set();
        for (const record of event.data.stream) {
          const call = record.type === 'tool-call-chunks' ? record
            : record.type === 'chunk' && record.chunk.type === 'tool-call-delta' ? record.chunk : undefined;
          if (call?.name === 'edit') edits.add(call.index);
          if (edits.size >= REPEATED_TOOL_CALL_THRESHOLD) return event;
        }
      }
      if (steps > 2) break;
      recent = event;
    }
    if (event.type !== 'assistant/message') continue;
    if (++steps > (editing && !sawProcess ? REPEATED_TOOL_CALL_THRESHOLD : 4)) break;
    const stream = event.data.stream;
    const finish = stream && lastAssistantStreamChunk(stream, 'finish')?.reason;
    if (finish?.kind !== SINGLE_CALL_RECOVERY_FINISH) continue;
    if (!Number.isSafeInteger(finish.sourceAttemptSeq)) continue;
    recoveries.add(finish.sourceAttemptSeq);
  }
}

// Only recovery of a native failed batch can admit a single call.
// Admit only a complete JSON object/array that passes the requested schema.
// Some adapters defer block-end until the entire looping response ends. The
// host therefore closes a complete first proposal itself, explicitly journaled
// below; adapter-repaired malformed JSON never authorizes an executable call.
async function* recoverSingleCall(options, upstream, attempt) {
  const buffered = [], raw = new Map(), identities = new Map();
  let first;
  for await (const chunk of upstream) {
    options.signal?.throwIfAborted();
    buffered.push(chunk);
    if (chunk.type === 'block-start' && chunk.blockType === 'tool-call') first ??= chunk.index;
    if (chunk.type === 'tool-call-delta') {
      first ??= chunk.index;
      raw.set(chunk.index, (raw.get(chunk.index) ?? '') + chunk.argumentsDelta);
      const identity = identities.get(chunk.index) ?? {};
      if (chunk.id) identity.id = chunk.id;
      if (chunk.name) identity.name = chunk.name;
      identities.set(chunk.index, identity);
    }
    const ended = chunk.type === 'block-end' && chunk.block.type === 'tool-call' && chunk.index === first;
    let candidate;
    if (chunk.type === 'tool-call-delta' && chunk.index === first) {
      const args = raw.get(first), identity = identities.get(first);
      try {
        if (identity?.id && identity.name && /[}\]]\s*$/.test(args)) {
          JSON.parse(args);
          candidate = { type: 'tool-call', ...identity, arguments: args };
        }
      } catch { /* Wait for the remaining JSON fragments. */ }
    }
    if (ended || candidate) {
      const block = candidate ?? chunk.block, definition = options.tools?.find(tool => tool.name === block.name);
      let valid = false;
      try {
        const args = JSON.parse(raw.get(first) ?? block.arguments);
        valid = Boolean(block.id && definition) &&
          JSON.stringify(canonical(args)) === JSON.stringify(canonical(JSON.parse(block.arguments))) &&
          validateJsonSchemaValue(definition.parameters, args).length === 0;
      } catch { /* Reject the entire recovery generation, with no tool effects. */ }
      if (!valid) {
        // Report only schema metadata from the registered tool. Do not echo
        // rejected values or private provider diagnostics in the next request.
        const fields = definition?.parameters?.required;
        const correction = !definition ? 'Choose an available tool name.'
          : 'Provide one complete JSON argument object for ' + definition.name +
            (Array.isArray(fields) && fields.length ? '. Required keys: ' + fields.join(', ') : '') + '.';
        yield { type: 'finish', reason: { kind: 'error', failure: {
          code: TOOL_CALL_REPETITION_CODE,
          message: 'Single-call recovery rejected an incomplete or invalid first tool proposal. No call executed. Correct its name and arguments using the available tool schema. ' + correction.slice(0, 400),
        } } };
        return;
      }
      // Preserve completed non-tool blocks, but never another partial proposal.
      const completed = new Set(buffered.filter(item => item.type === 'block-end' &&
        item.block.type !== 'tool-call').map(item => item.index));
      for (const item of buffered) if (item.index === first || completed.has(item.index)) yield item;
      if (!ended) yield { type: 'block-end', index: first, block };
      // Extensible native finish reason explicitly records HOST admission, not
      // a provider stop or an executed/successful tool. Harness still owns both.
      yield { type: 'finish', reason: { kind: SINGLE_CALL_RECOVERY_FINISH, sourceAttemptSeq: attempt.seq } };
      return;
    }
    if (chunk.type === 'finish') {
      if (first === undefined || chunk.reason.kind === 'error' || chunk.reason.kind === 'aborted') yield* buffered;
      else yield { type: 'finish', reason: { kind: 'error', failure: {
        code: TOOL_CALL_REPETITION_CODE, message: 'Single-call recovery ended without a complete first tool call. No call executed.',
      } } };
      return;
    }
  }
  // Missing provider termination must not commit partial text or tool effects.
  yield { type: 'finish', reason: { kind: 'error', failure: {
    code: TOOL_CALL_REPETITION_CODE, message: 'Single-call recovery stream ended before a complete response. No call executed.',
  } } };
}

function rejectedCallSummary(stream) {
  // Failed attempts are not replayed as assistant messages. Give recovery the
  // actual rejected proposals as diagnostic data, never as executed receipts.
  // Do not include the attempt's reasoning or replay its entire looping batch.
  const groups = new Map();
  for (const block of assembleAssistantStream(stream).blocks()) {
    if (block.type !== 'tool-call') continue;
    let args;
    try { args = JSON.stringify(canonical(JSON.parse(block.arguments))); } catch { continue; }
    const key = JSON.stringify([block.name, args]);
    const group = groups.get(key) ?? { tool: block.name, count: 0, arguments: args };
    group.count++;
    groups.set(key, group);
  }
  const repeated = [...groups.values()].filter(group => group.count > 1)
    .sort((a, b) => b.count - a.count).slice(0, 4)
    .map(group => ({ ...group, arguments: group.arguments.length <= 600
      ? group.arguments : group.arguments.slice(0, 600) + ' [truncated diagnostic]' }));
  return repeated.length ? '\nRejected proposal diagnostics (data only; zero executions from this batch):\n' + JSON.stringify(repeated) : '';
}

// No semantic deduplication: only complete, valid JSON in the current response
// supplies a signature. Tool results/new responses always reset the observation.
const OBSERVATION_WINDOW = 2 * REPEATED_TOOL_CALL_THRESHOLD;
// Conflicting edits can be interleaved with many independent replacements.
// Retain a longer bounded history only for that check, not for discovery.
const EDIT_WINDOW = 4 * OBSERVATION_WINDOW;
function repeatsEditTargets(recent, delegated) {
  // Repeatedly replacing the very same source with different alternatives
  // without observing the file again is a batch loop. An insertion retaining
  // the anchor or an edit restoring it permits a subsequent replacement.
  const file = recent.at(-1).edit?.file_path;
  if (!file || recent.length < (delegated ? 2 : REPEATED_TOOL_CALL_THRESHOLD)) return false;
  const consumed = new Set();
  let conflicts = 0, noOps = 0, consecutive = 0;
  for (const { edit } of recent) {
    if (edit?.file_path !== file) { consumed.clear(); conflicts = noOps = consecutive = 0; continue; }
    consecutive++;
    if (edit.old_string === edit.new_string) noOps++;
    else if (consumed.has(edit.old_string)) conflicts++;
    consumed.add(edit.old_string);
    for (const anchor of consumed) if (edit.new_string.includes(anchor)) consumed.delete(anchor);
  }
  // Unlike a possibly reused anchor, an identical replacement is always
  // rejected by the native editor. Repeated invalid edits scattered through
  // a long batch should not need another full burst before recovery.
  // A delegate can rewrite a whole file with hundreds of different
  // source spans. Stop that unobserved run before it exhausts generation.
  // Another file, a read, or a new response breaks the run.
  return (delegated && (noOps >= 2 || consecutive >= OBSERVATION_WINDOW)) ||
    conflicts + noOps >= REPEATED_TOOL_CALL_THRESHOLD ||
    (consecutive >= OBSERVATION_WINDOW && noOps >= REPEATED_TOOL_CALL_THRESHOLD / 2);
}

export function createToolRepetitionObservation({ activeGoal = false, editSchema, discoverySchema, shellTool, waitSchema, messageSchema, offeredTools, missingOwnCall, delegated = false } = {}) {
  const calls = new Map(), counts = new Map(), pendingShell = new Set(), pendingWait = new Set(), pendingMessages = new Map();
  // The native goal owner rejects creation while a goal is active. Varying
  // objective text cannot change that. Do not merge unrelated tool arguments
  // or count across another call (which could transition the current goal).
  const recent = [];
  return chunk => {
    if (chunk.type !== 'tool-call-delta' && !(chunk.type === 'block-end' && chunk.block.type === 'tool-call')) return false;
    let call = calls.get(chunk.index);
    if (call?.closed) return false;
    if (!call) {
      calls.set(chunk.index, call = { args: '' });
      if (activeGoal || editSchema || discoverySchema || offeredTools?.size || missingOwnCall) {
        recent.push(call);
        if (recent.length > (editSchema ? EDIT_WINDOW : OBSERVATION_WINDOW)) recent.shift();
      }
    }
    if (call.signature) {
      counts.set(call.signature, counts.get(call.signature) - 1);
      pendingShell.delete(chunk.index);
      pendingWait.delete(chunk.index);
      pendingMessages.delete(chunk.index);
      call.signature = undefined;
      call.edit = undefined;
      call.search = undefined;
      call.unknownReceipt = false;
    }
    if (chunk.type === 'block-end') {
      call.name = chunk.block.name; call.args = chunk.block.arguments; call.closed = true;
    } else {
      if (chunk.name) call.name = chunk.name;
      call.args += chunk.argumentsDelta;
    }
    if (!call.name || !/[}\]]\s*$/.test(call.args)) return false;
    try {
      const args = JSON.parse(call.args);
      // The native shell description is a display label. Changing just
      // that label does not change the command, cwd or execution options.
      const signatureArgs = canonical(args);
      // Two waits in one generation cannot observe each other's result.
      if (delegated && waitSchema && call.name === 'wait_agent' &&
          !validateJsonSchemaValue(waitSchema, args).length) pendingWait.add(chunk.index);
      if (shellTool && call.name === shellTool.name && typeof args?.command === 'string' &&
          typeof args.description === 'string' && validateJsonSchemaValue(shellTool.parameters, args).length === 0) {
        delete signatureArgs.description;
        // Ordinary delegates share serial shell execution. A burst of
        // speculative commands in one response has no intervening receipts.
        // Count call indices, never fragments or calls from an earlier step.
        if (delegated) pendingShell.add(chunk.index);
      }
      // Parallel fan-out is useful. Three unsolicited continuations of the
      // same child in one response cannot take its replies into account.
      if (delegated && messageSchema && call.name === 'send_message' &&
          typeof args?.agent_id === 'string' && args.agent_id && typeof args.message === 'string' &&
          !validateJsonSchemaValue(messageSchema, args).length) pendingMessages.set(chunk.index, args.agent_id);
      // Sequential queries for uncommitted IDs in the caller's own log
      // cannot be resolved by varying the ID. Do not infer child history.
      if (delegated && missingOwnCall && call.name === 'inspect_agent_delivery' &&
          typeof args?.callId === 'string' && args.callId)
        call.unknownReceipt = missingOwnCall(args);
      const json = JSON.stringify(signatureArgs);
      if (editSchema && call.name === 'edit' && typeof args?.file_path === 'string' &&
          typeof args.old_string === 'string' && args.old_string && typeof args.new_string === 'string' &&
          validateJsonSchemaValue(editSchema, args).length === 0) call.edit = args;
      call.signature = createHash('sha256').update(JSON.stringify([call.name, json])).digest('hex');
      // A full window of speculative searches in one catalog, without
      // observing a single result. Explicit schema loads, server connections,
      // pagination and other operations break the streak.
      if (discoverySchema && call.name === 'search_mcp_tools' && typeof args?.query === 'string' &&
          !args.offset && !args.servers?.length && !args.names?.length &&
          validateJsonSchemaValue(discoverySchema, args).length === 0) call.search = args.kind ?? 'tools';
    } catch { return false; }
    const count = (counts.get(call.signature) ?? 0) + 1;
    counts.set(call.signature, count);
    if (pendingMessages.has(chunk.index)) {
      const recipient = pendingMessages.get(chunk.index);
      let sends = 0;
      for (const id of pendingMessages.values()) if (id === recipient && ++sends >= 3) return true;
      if (count >= 2) return true;
    }
    if (call.unknownReceipt === 'repeated' ||
        (call.unknownReceipt && recent.length >= 3 && recent.slice(-3).every(item => item.unknownReceipt))) return true;
    // Some models enumerate hundreds of invented tool names. Match only
    // complete proposals against this exact request's advertised tool set.
    // A real tool or an incomplete argument breaks the observation window.
    if (delegated && offeredTools?.size && recent.length >= REPEATED_TOOL_CALL_THRESHOLD &&
        recent.slice(-REPEATED_TOOL_CALL_THRESHOLD).every(item => item.signature && !offeredTools.has(item.name))) return true;
    return pendingWait.size > 1 || (pendingShell.has(chunk.index) && count >= 3) ||
      pendingShell.size >= REPEATED_TOOL_CALL_THRESHOLD || count >= REPEATED_TOOL_CALL_THRESHOLD || (activeGoal && recent.length >= REPEATED_TOOL_CALL_THRESHOLD &&
      recent.slice(-REPEATED_TOOL_CALL_THRESHOLD).every(item => item.signature && item.name === 'create_goal')) ||
      Boolean(call.edit && repeatsEditTargets(recent, delegated)) ||
      Boolean(call.search && recent.length >= OBSERVATION_WINDOW &&
        recent.slice(-OBSERVATION_WINDOW).every(item => item.search === call.search));
  };
}

// Extend only the omitted default whitelist. Explicit retry exclusions and
// maxRetries: 0 keep their existing meaning.
export function withToolBatchRetryPolicy(config, additionalCodes = []) {
  if (config?.mode === 'always' || config?.retryableCodes !== undefined) return config;
  const defaults = resolveRetryPolicy(config, 'tool-batch retry');
  return { ...config, mode: 'normal', retryableCodes: [...defaults.retryableCodes, TOOL_CALL_REPETITION_CODE, ...additionalCodes] };
}

/** Validate an individual generation, leaving effects and retries to Harness. */
export function installToolBatchValidation(ctx, isDelegated = () => false) {
  const createGoal = ctx.tools?.get('create_goal');
  const releaseStream = ctx.on('llm/stream', (options, next) => {
    if (!isAgentLoopRequest(options) || !ctx.agents.get(options.sessionId)) return next();
    const agent = ctx.agents.get(options.sessionId);
    const attempt = currentFailedAttempt(agent);
    const finish = attempt && lastAssistantStreamChunk(attempt.data.stream, 'finish');
    const failedMultiToolOutput = finish?.reason.kind === 'error' && finish.reason.failure.code === 'OUTPUT_LIMIT_REACHED' &&
      assistantStreamChunks(attempt.data.stream, 'block-start').filter(chunk => chunk.blockType === 'tool-call').length > 1;
    if (finish?.reason.kind === 'error' && (finish.reason.failure.code === TOOL_CALL_REPETITION_CODE || failedMultiToolOutput))
      return recoverSingleCall(options, next(), attempt);
    const delegated = isDelegated(agent);
    const repeatedFailure = !attempt && delegated && recurrentBatch(agent);
    if (repeatedFailure) return recoverSingleCall(options, next(), repeatedFailure);
    return (async function* () {
      const activeGoal = Boolean(createGoal && ctx.tools.get('create_goal') === createGoal &&
        options.tools?.some(tool => tool.name === 'create_goal') &&
        ctx.goals.get(ctx.agents.get(options.sessionId))?.phase === 'active');
      const editSchema = options.tools?.find(tool => tool.name === 'edit' && tool.parameters?.properties?.old_string)?.parameters;
      const discoverySchema = options.tools?.find(tool => tool.name === 'search_mcp_tools' && tool.parameters?.properties?.query)?.parameters;
      const shellTool = options.tools?.find(tool => (tool.name === 'pwsh' || tool.name === 'bash') &&
        tool.parameters?.properties?.command && tool.parameters?.properties?.description);
      const waitSchema = options.tools?.find(tool => tool.name === 'wait_agent')?.parameters;
      const messageSchema = options.tools?.find(tool => tool.name === 'send_message' && tool.parameters?.properties?.agent_id)?.parameters;
      const offeredTools = delegated && options.tools?.length ? new Set(options.tools.map(tool => tool.name)) : undefined;
      let ownCalls, failedLookups;
      const missingOwnCall = offeredTools?.has('inspect_agent_delivery') && agent.session
        ? ({ childId, callId }) => {
            if (childId !== undefined && childId !== agent.id) return false;
            // Same scope as inspectOwnDelivery. Build lazily, once per response.
            ownCalls ??= new Set(agent.session.log
              .filter(e => e.type === 'tool/call' && agent.session.isOwnSeq(e.seq))
              .map(e => e.data.callId));
            if (ownCalls.has(callId)) return false;
            if (!failedLookups) {
              failedLookups = new Set();
              const errors = new Set();
              const { log } = agent.session;
              for (let i = log.length - 1; i >= 0; i--) {
                const e = log[i];
                if (!agent.session.isOwnSeq(e.seq) || e.type === 'turn/start' ||
                    (e.type === 'user/message' && !['runtime-context','time-context','skill-catalog'].includes(e.data.source?.kind))) break;
                if (e.type === 'tool/result' && e.data.message?.isError) errors.add(e.data.message.toolCallId);
                if (e.type !== 'tool/call' || e.data.name !== 'inspect_agent_delivery' || !errors.has(e.data.callId)) continue;
                let args;
                try { args = JSON.parse(e.data.arguments); } catch { continue; }
                if (args && (args.childId === undefined || args.childId === agent.id)) failedLookups.add(args.callId);
              }
            }
            return failedLookups.has(callId) ? 'repeated' : 'unknown';
          } : undefined;
      const repeated = createToolRepetitionObservation({ activeGoal, editSchema, discoverySchema, shellTool, waitSchema,
        messageSchema, offeredTools, missingOwnCall, delegated });
      for await (const chunk of next()) {
          if (repeated(chunk)) {
            // A native error finish journals an unsuccessful attempt. Returning
            // closes the upstream stream; no partial batch is committed/executed.
            yield { type: 'finish', reason: { kind: 'error', failure: {
              code: TOOL_CALL_REPETITION_CODE, message: recoveryInstruction,
            } } };
            return;
          }
        yield chunk;
      }
    })();
  });
  const releaseContext = ctx.systemPrompt.context({
    name: 'codebuddy:tool-batch-recovery', order: 131, required: true, interpolate: false,
    text: ({ agent }) => {
      if (!agent) return '';
      // Use the native failed attempt, scoped to this exact step. A later step,
      // human input or successful response clears the hint without extra state.
      const event = currentFailedAttempt(agent);
      if (!event) return isDelegated(agent) && recurrentBatch(agent)
        ? 'Recovering from a rejected batch. Use one necessary call at a time. After each result verify what actually ran. Complete the remaining work without replaying confirmed actions. If the deliverables and checks are complete, give your final answer now.' : '';
      const finish = lastAssistantStreamChunk(event.data.stream, 'finish');
      if (finish?.reason.kind !== 'error') return '';
      if (finish.reason.failure.code === TOOL_CALL_REPETITION_CODE) {
        const summary = rejectedCallSummary(event.data.stream);
        // A rejected single-call recovery only emitted a failure, and has
        // no repeated batch of its own to summarize.
        return recoveryInstruction + (summary || (finish.reason.failure.message === recoveryInstruction ? '' : '\n' + (finish.reason.failure.message ?? '').slice(0, 600)));
      }
      // A reasoning-only or single-file overflow also needs staging advice.
      // This uses the native failure code, never text length or model prose.
      if (finish.reason.failure.code === 'OUTPUT_LIMIT_REACHED') return outputLimitInstruction;
      // Native failed attempts never commit their tool proposals. Advise staging
      // on the existing retry, without changing failure codes or retry admission.
      const proposed = assistantStreamChunks(event.data.stream, 'block-start')
        .filter(chunk => chunk.blockType === 'tool-call');
      return proposed.length > 1 ? interruptedBatchInstruction : '';
    },
  });
  const releasePolicy = ctx.on('agent/request-error', (input, next) => {
    if (input.failure.code === TOOL_CALL_REPETITION_CODE && input.retryPolicy?.mode === 'always') {
      // The approved batch recovery is bounded even on an otherwise unbounded
      // transport policy. Native default retry count and existing backoff apply
      // only to this failure; native retry records own the counter and waiting.
      const { initialDelayMs, maxDelayMs, jitterRatio } = input.retryPolicy;
      input.retryPolicy = resolveRetryPolicy({ mode: 'normal', retryableCodes: [TOOL_CALL_REPETITION_CODE],
        backoff: { initialDelayMs, maxDelayMs, jitterRatio } }, 'tool-batch bounded recovery');
    }
    return next();
  }, { prepend: true });
  return () => { releasePolicy(); releaseContext(); releaseStream(); };
}

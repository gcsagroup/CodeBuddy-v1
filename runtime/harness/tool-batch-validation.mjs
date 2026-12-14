import { assembleAssistantStream, assistantStreamChunks, isAgentLoopRequest, lastAssistantStreamChunk, resolveRetryPolicy } from '@deepseek-ai/dsh-llm';
import { createHash } from 'node:crypto';
import { validateJsonSchemaValue } from '@deepseek-ai/dsh-tools';

export const REPEATED_TOOL_CALL_THRESHOLD = 8;
export const TOOL_CALL_REPETITION_CODE = 'TOOL_CALL_REPETITION';
export const SINGLE_CALL_RECOVERY_FINISH = 'codebuddy-single-call-recovery';
const recoveryInstruction = 'Your previous response repeated identical tool proposals before receiving their results. That entire batch was rejected BEFORE execution; none of its proposed calls ran. Earlier successful receipts remain valid. To recover this step, choose just the next necessary tool call, then wait for its result before deciding what to do next. Do not plan later dependent calls in this response. Continue ALL requested work from confirmed state; do not repeat already completed effects or claim that rejected proposals succeeded.';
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

// Only the retry after a native repetition failure can admit a single call.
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
        yield { type: 'finish', reason: { kind: 'error', failure: {
          code: TOOL_CALL_REPETITION_CODE,
          message: 'Single-call recovery rejected an incomplete or invalid first tool proposal. No call executed. Correct its name and arguments using the available tool schema.',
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
export function createToolRepetitionObservation() {
  const calls = new Map(), counts = new Map();
  return chunk => {
    if (chunk.type !== 'tool-call-delta' && !(chunk.type === 'block-end' && chunk.block.type === 'tool-call')) return false;
    let call = calls.get(chunk.index);
    if (call?.closed) return false;
    if (!call) calls.set(chunk.index, call = { args: '' });
    if (call.signature) {
      counts.set(call.signature, counts.get(call.signature) - 1);
      call.signature = undefined;
    }
    if (chunk.type === 'block-end') {
      call.name = chunk.block.name; call.args = chunk.block.arguments; call.closed = true;
    } else {
      if (chunk.name) call.name = chunk.name;
      call.args += chunk.argumentsDelta;
    }
    if (!call.name || !/[}\]]\s*$/.test(call.args)) return false;
    try {
      const json = JSON.stringify(canonical(JSON.parse(call.args)));
      call.signature = createHash('sha256').update(JSON.stringify([call.name, json])).digest('hex');
    } catch { return false; }
    const count = (counts.get(call.signature) ?? 0) + 1;
    counts.set(call.signature, count);
    return count >= REPEATED_TOOL_CALL_THRESHOLD;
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
export function installToolBatchValidation(ctx) {
  const releaseStream = ctx.on('llm/stream', (options, next) => {
    if (!isAgentLoopRequest(options) || !ctx.agents.get(options.sessionId)) return next();
    const attempt = currentFailedAttempt(ctx.agents.get(options.sessionId));
    const finish = attempt && lastAssistantStreamChunk(attempt.data.stream, 'finish');
    const failedMultiToolOutput = finish?.reason.kind === 'error' && finish.reason.failure.code === 'OUTPUT_LIMIT_REACHED' &&
      assistantStreamChunks(attempt.data.stream, 'block-start').filter(chunk => chunk.blockType === 'tool-call').length > 1;
    if (finish?.reason.kind === 'error' && (finish.reason.failure.code === TOOL_CALL_REPETITION_CODE || failedMultiToolOutput))
      return recoverSingleCall(options, next(), attempt);
    return (async function* () {
      const repeated = createToolRepetitionObservation();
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
      if (!event) return '';
      const finish = lastAssistantStreamChunk(event.data.stream, 'finish');
      if (finish?.reason.kind !== 'error') return '';
      if (finish.reason.failure.code === TOOL_CALL_REPETITION_CODE) return recoveryInstruction + rejectedCallSummary(event.data.stream);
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

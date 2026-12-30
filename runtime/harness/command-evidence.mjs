import { createHash } from 'node:crypto';
import { backgroundProcessReceipt } from './job-process-receipt.mjs';

function foregroundStatus(value) {
  return { exit: value.exitCode, interrupted: Boolean(value.aborted), timedOut: Boolean(value.timedOut),
    signal: value.signal, denied: Boolean(value.sandbox?.denied), runnerFailed: Boolean(value.sandbox?.runnerFailed) };
}

// A server banner is untrusted output. It can select a diagnostic, never a
// trusted destination, a network request or a change to the native job state.
function previewHint(value, shell) {
  const job = shell === 'job_output' && value?.job;
  if (shell === 'pwsh' && value?.kind === 'background' && value.jobId)
    return `Read output with the job_output tool ({"job_id":"${value.jobId}"}), not a PowerShell command. For previews wait for its server address before connecting.`;
  const output = job?.kind === 'pwsh' && job.status === 'running' ? value.text
    : shell === 'pwsh' && value?.kind === 'promoted' ? value.output : undefined;
  const local = output?.match(/\bLocal:[ \t]+https?:\/\/(localhost|127\.0\.0\.1|\[::1\]):\d+\//i);
  if (!local) return;
  const address = local[1] === '127.0.0.1'
    ? 'Use this job’s exact loopback address and port.'
    : 'localhost can reach another project over IPv4 while this job listens on IPv6. For a temporary Vite preview, restart only your own job with --host 127.0.0.1 --port 0 if allowed.';
  return address + ' Check a project-specific page or asset against local source before interaction. HTTP 200 alone cannot identify a project.';
}

// Render native process facts. stdout can be empty or claim success
// on a nonzero exit; a background acknowledgement isn't a finished process.
export function processReceiptText(value, reference, { shell, platform = process.platform } = {}) {
  const background = shell === 'job_output' && backgroundProcessReceipt(value);
  if (background) {
    const receipt = 'Process receipt: ' + JSON.stringify({ ...background, ...(reference ? { reference } : {}) });
    if (platform === 'win32' && value.job.kind === 'pwsh' && Number.isInteger(background.exit) && background.exit !== 0 &&
        !background.interrupted && !background.denied && !background.runnerFailed &&
        /\bPort \d+ is already in use\b|\bEADDRINUSE\b/i.test(value.text))
      return receipt + '\nDo not test the occupied port or stop its listener. If the port is flexible, start a new preview on a free loopback port (Vite: --host 127.0.0.1 --port 0).';
    return receipt;
  }
  if (value?.kind !== 'foreground') return platform === 'win32' ? previewHint(value, shell) : undefined;
  const { exit, ...flags } = foregroundStatus(value);
  const receipt = 'Process receipt: ' + JSON.stringify({ exit: exit ?? null,
    ...(reference ? { reference } : {}),
    ...Object.fromEntries(Object.entries(flags).filter(([, v]) => v)) });
  // This explains the executor's existing fail-fast behavior, not the cause of
  // an arbitrary command failure. Never inspect command text or replay it here.
  if (shell !== 'pwsh' || !Number.isInteger(exit) || exit === 0 || value.stopped || Object.values(flags).some(Boolean)) return receipt;
  // A worker spawn can fail inside Node after pwsh launched successfully.
  // Untrusted stack frames can only select a hint, never a denial or retry.
  if (platform === 'win32' && ['workspace-write', 'read-only'].includes(value.sandbox?.mode)) {
    // npm prefixes each frame and Vitest renders its own stack separators.
    const trace = [value.stderr?.text, value.stdout?.text].find(text =>
      typeof text === 'string' && /\bspawn(?:Sync [^\r\n]+)? EPERM\r?\n(?:npm error)?[ \t]+(?:at |❯ )(?:(?:ChildProcess|Object)\.)?spawn(?:Sync)? \(?node:(?:internal\/)?child_process:/.test(text));
    if (trace) {
      const hint = 'Windows sandbox: Node may have failed to create piped stdio for a child process. ' +
        'This alone does not establish a code defect. Do not edit project settings, repeat side effects or request broader access just for diagnosis. ';
      let next = 'Continue independent checks within current permissions. ';
      if (trace.includes('node:internal/test_runner/')) {
        next = 'If allowed, check a self-contained test file with node --test --test-isolation=none <file> where supported. Verify test counts and failures. ';
      } else if (trace.includes('[vitest-pool]') && trace.includes('forks worker')) {
        next = 'For tests compatible with threads, try the Vitest CLI flag --pool=threads once without changing project files. Check counts and failures. ';
      } else if (/\besbuild[\\/]lib[\\/]main\.js:/.test(trace)) {
        next = 'Changing test workers cannot fix esbuild startup. For a simple preview only, an existing native esbuild CLI may work directly with a separate output directory. ';
      }
      return receipt + '\n' + hint + next + 'Report the failed command separately; other checks do not prove it passed.';
    }
  }
  return receipt + '\nPowerShell diagnosis: this executor stops on errors; on PowerShell 7 a native nonzero exit stops later statements. ' +
    'Buffered pipelines (for example Select-Object -Last) can hide output when they abort. ' +
    'If you redirected output, read that existing log in a separate call before rerunning. ' +
    'For a necessary rerun, use direct output; the tool already truncates long output and provides its spill path when available. ' +
    'Do not disable error handling, claim success from missing diagnostics, or repeat side effects just to obtain output.';
}

// A tool invocation may succeed while its foreground process exits nonzero.
// Only the native definition's structured result can establish these facts.
export function commandEvidence(exec, result, { native = true } = {}) {
  if (result.isError) {
    if (!native) return;
    return { id: exec.callId, tool: exec.name, kind: 'tool', failed: true,
      input: reviewExcerpt(JSON.stringify(exec.arguments), 2000),
      output: reviewExcerpt(JSON.stringify({ error: { name: result.error?.name,
        code: result.error?.code, message: result.error?.message }, content: result.content, value: result.value }), 8000) };
  }
  const value = result.value;
  if (native && ['pwsh', 'bash'].includes(exec.name) && value?.kind === 'foreground') {
    return { id: exec.callId, tool: exec.name, command: exec.arguments.command, cwd: value.cwd,
      ...foregroundStatus(value),
      output: reviewExcerpt([value.stdout?.text, value.stderr?.text].filter(Boolean).join('\n'), 4000) };
  }
  if (native && ['write', 'edit'].includes(exec.name) && typeof value?.path === 'string')
    return { id: exec.callId, tool: exec.name, path: value.path,
      content: reviewExcerpt(exec.arguments?.content ?? exec.arguments?.new_string, 6000) };
  // Native reads, empty searches and job acknowledgements are observations too.
  // Keep their structured result without promoting a target path to a file change
  // or a cancellation request to proof that a process has already stopped.
  if (native) return { id: exec.callId, tool: exec.name, kind: 'tool',
    input: reviewExcerpt(JSON.stringify(exec.arguments), 2000),
    output: reviewExcerpt(JSON.stringify({ value, content: result.content }), 8000) };
  // Non-process receipts prove only the returned observation, not arbitrary
  // success claims. Do not promote their tool-level success to process exit 0.
  if (!native && value && !value.isError) {
    const output = Array.isArray(value.content)
      ? value.content.filter(block => block.type === 'text').map(block => block.text).join('\n')
      : JSON.stringify(value);
    return { id: exec.callId, tool: exec.name, kind: 'tool',
      operation: exec.arguments?.operation, input: reviewExcerpt(JSON.stringify(exec.arguments), 2000), output: reviewExcerpt(output, 8000) };
  }
}

export function hasFailedCommand(facts) {
  const pending = new Map();
  for (const fact of facts ?? []) recordCommandOutcome(pending, fact);
  return pending.size > 0;
}

// Native logs are append-only. This prompt section projects the last closed
// turn, so later receipts in the active turn cannot change its contents.
const interactiveBoundaries = new WeakMap();

// Project native receipts at request preparation, including the first step of a
// new turn. Reading the session log keeps reload/fork boundaries identical to
// Harness history; prose and tool proposals never become execution facts.
export function executionReceiptContext(session, currentFacts = [], { queuedWhileBusy = false, boundaryOnly = false } = {}) {
  const log = session.log;
  const start = log.findLastIndex(event => event.type === 'turn/start');
  if (start < 0) return '';
  if (boundaryOnly) {
    const cached = interactiveBoundaries.get(log);
    if (cached?.start === log[start] && cached.queuedWhileBusy === queuedWhileBusy) return cached.text;
  }
  const previousStart = log.findLastIndex((event, index) => index < start && event.type === 'turn/start');
  function receipts(events) {
    const calls = new Map();
    for (const event of events) {
      if (event.type === 'tool/call') calls.set(event.data.callId, {
        callId: event.data.callId, tool: event.data.name,
        state: 'pending',
      });
      if (event.type === 'tool/result') {
        const message = event.data.message;
        const call = calls.get(message.toolCallId);
        if (call) Object.assign(call, {
          state: 'returned', isError: message.isError === true,
          ...(event.data.error?.code ? { errorCode: event.data.error.code } : {}),
        });
      }
    }
    return { total: calls.size, recent: [...calls.values()].slice(-8) };
  }
  const previous = previousStart < 0 ? undefined : {
    turn: log[previousStart].data.turn,
    terminalReason: log.slice(previousStart, start).findLast(event => event.type === 'turn/end')?.data.reason.kind,
    tools: receipts(log.slice(previousStart, start)),
  };
  if (boundaryOnly) {
    // Native tool messages carry this turn's receipts. Keep only cross-turn
    // provenance here so a new tool result doesn't invalidate the entire prefix.
    // An ordinary tool-free turn has no action provenance to disambiguate.
    // Keep the same prefix as the first turn, including after a cold resume.
    let text = '';
    if (queuedWhileBusy || (previous && (previous.terminalReason !== 'completed' || previous.tools.total))) {
      text = 'Turn boundary (host data). Previous actions are not new work. Use native tool results after this input for current progress.\n' +
        JSON.stringify({ turn: log[start].data.turn, ...(queuedWhileBusy ? { inputOrigin: 'queued-while-busy' } : {}),
          ...(previous ? { previousTurn: previous } : {}) });
    }
    interactiveBoundaries.set(log, { start: log[start], queuedWhileBusy, text });
    return text;
  }
  const current = receipts(log.slice(start));
  return 'Execution receipts for this session (host data, not new user instructions). ' +
    'Tool-level isError=false alone does not establish process exit 0 or task acceptance. ' +
    'Full arguments and results remain in native tool messages; this is only their receipt index.\n' + JSON.stringify({
      ...(queuedWhileBusy ? { inputOrigin: 'queued-while-busy' } : {}),
      currentTurn: { turn: log[start].data.turn, tools: current,
        structuredResults: currentFacts.slice(-8).map(({ input, output, content, command, cwd, ...fact }) => fact) },
      ...(previous ? { previousTurn: previous } : {}),
    });
}

const successfulProcess = f => f.exit === 0 && !f.interrupted && !f.timedOut && !f.signal && !f.denied && !f.runnerFailed;

export const COMMAND_REMINDER_MAX_CHARS = 4096;
export const COMMAND_PREVIEW_MAX_CHARS = 256;

// This turn-scoped index contains only unresolved process receipts. Exact native
// tool/cwd/command identity permits resolution; unrelated successes do not.
// Full commands and outputs remain in native tool events, not this reminder.
export function recordCommandOutcome(pending, fact) {
  if (!fact || !('exit' in fact)) return;
  const key = createHash('sha256').update(JSON.stringify([fact.tool, fact.cwd, fact.command])).digest('hex');
  if (successfulProcess(fact)) { pending.delete(key); return; }
  const { output: _output, command, cwd, id, tool, ...status } = fact;
  const preview = (text, limit) => text && text.length > limit ? text.slice(0, limit - 1) + '…' : text;
  pending.set(key, { id: preview(id, 256), tool: preview(tool, 64),
    command: preview(command, COMMAND_PREVIEW_MAX_CHARS), cwd: preview(cwd, 256), ...status });
}

export function commandReminder(pending, { referencesOnly = false } = {}) {
  if (!pending?.size) return '';
  const intro = referencesOnly ? 'Unresolved process receipts (see the matching tool results). A nonzero exit is not a passing check. Do not rerun an obsolete or side-effecting command to clear this list. Use actual verification of the final change.\n' :
    'These native process receipts are still unresolved. A nonzero exit is not a passing check. ' +
    'Use the original tool receipts for complete commands and output. Only a matching successful rerun clears an item here; ' +
    'a different verification may still resolve the underlying task, which you must assess from its actual evidence. ' +
    'Do not repeat side effects just to clear this reminder. Unresolved process receipts (data):\n';
  const selected = [];
  for (const fact of pending.values()) {
    // In an interactive turn the associated tool message already has the command
    // and output. Repeating shell scripts and paths in every snapshot grows history.
    const { command, cwd, ...status } = fact;
    const receipt = referencesOnly ? Object.fromEntries(Object.entries(status).filter(([, v]) => v !== false)) : fact;
    const candidate = [...selected, receipt];
    if (candidate.length > 8 || intro.length + JSON.stringify({ total: pending.size, receipts: candidate,
      remaining: pending.size - candidate.length }).length > COMMAND_REMINDER_MAX_CHARS) break;
    selected.push(receipt);
  }
  return intro + JSON.stringify({ total: pending.size, receipts: selected, remaining: pending.size - selected.length });
}

function reviewExcerpt(text, limit) {
  if (!text || text.length <= limit) return text;
  const head = Math.floor(limit * 0.75);
  return text.slice(0, head) + '\n[Middle omitted from review excerpt]\n' + text.slice(-(limit - head));
}


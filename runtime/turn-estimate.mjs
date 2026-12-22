import { createLocalEvidence, estimateLocalScope, localOperationPhase, recordLocalOperation } from './vendor/dsh-progress/local-estimator.js';
import { localWorkFacts, localVerificationGrade } from './vendor/dsh-progress/local-work-evidence.js';
import { operationPhase, resultStatus } from './vendor/dsh-progress/progress-evidence.js';

// One ledger per prompt. The team board can be replaced mid-turn, so never
// substitute its (initially empty) completion ratio for the turn estimate.
export function turnEstimate(description) {
  const evidence = createLocalEvidence(description);
  const pending = new Map();
  let percent;
  return event => {
    if (event.internalControl || !event.sessionId || !event.id) return percent;
    if (event.type !== 'tool_call' && event.type !== 'tool_result') return percent;
    const key = event.sessionId + '\0' + event.id;
    if (event.type === 'tool_call') {
      const { name, arguments: args } = event;
      if (!name || pending.has(key)) return percent;
      const facts = localWorkFacts(name, args);
      const phase = facts.checkKey ? 'verify' :
        localOperationPhase(name, args, operationPhase(name, args), evidence.root.kind);
      pending.set(key, { ...facts, name, phase });
      return percent;
    }
    const call = pending.get(key);
    if (!call) return percent;
    pending.delete(key);
    // Only inspect a bounded tail for the plugin's command heuristics.
    const tail = Array.isArray(event.result)
      ? event.result.at(-1)?.text?.slice?.(-8192) ?? '' : '';
    const status = event.isError || event.executionFailed || event.error
      ? 'failed' : resultStatus(call.name, {}, tail);
    recordLocalOperation(evidence, {
      ...call, status, verification: localVerificationGrade(call, tail),
    });
    if (evidence.root.successes > 0) {
      const value = estimateLocalScope(evidence.root);
      if (Number.isFinite(value) && value > 0) percent = Math.max(1, Math.min(99, Math.round(value * 100)));
    }
    return percent;
  };
}

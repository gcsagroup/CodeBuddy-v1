import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { readFile, realpath, stat } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { appendPluginRecord, pluginRecordOf } from '@deepseek-ai/dsh-session';
import { deliveryEvidence, deliveryTurnBoundary } from './delivery-evidence.mjs';

const recordType = 'plugin:codebuddy/team-delivery';

function reviewPassed(receipt) {
  return receipt.verdict === 'passed' && Array.isArray(receipt.remaining_issues) && !receipt.remaining_issues.length &&
    receipt.coverage?.length > 0 && receipt.coverage.every(item => item.status === 'passed');
}

function implementationOwners(root, record) {
  const owners = new Set([record.ownerId]);
  // Ownership transfers do not erase responsibility for the same task.
  // This is deliberately a task-level boundary, not inferred file authorship.
  for (const event of root.session.log) {
    if (event.seq < (root.session.inheritedEventCount ?? 0) || event.type !== 'team/task' || event.data.teamId !== root.id) continue;
    const task = event.data.task;
    if (task.id === record.taskId && task.revision <= record.revision && task.status === 'in_progress' && task.ownerId)
      owners.add(task.ownerId);
  }
  return owners;
}

function hasIndependentCheck(root, record) {
  const owners = implementationOwners(root, record);
  return record.checks?.some(check => typeof check.sessionId === 'string' && !owners.has(check.sessionId)) === true;
}

function hasTaskVerification(root, record) {
  const owners = implementationOwners(root, record);
  return record.version === 4 && record.verifications?.length > 0 && record.verifications.every(verification =>
    verification.kind === 'task-verification' && reviewPassed(verification) &&
    verification.teamId === root.id && verification.taskId === record.taskId &&
    verification.revision === record.submissionRevision &&
    verification.reviewerId === verification.sessionId && !owners.has(verification.reviewerId) &&
    JSON.stringify(verification.artifacts) === JSON.stringify(record.artifacts) &&
    verification.checks?.length > 0 && verification.checks.every(check =>
      record.checks.some(saved => saved.sessionId === check.sessionId && saved.callId === check.callId)));
}

function requirementBoundary(root, taskId, revision) {
  let definition, boundary;
  for (const event of root.session.log) {
    if (event.seq < (root.session.inheritedEventCount ?? 0) || event.type !== 'team/task' || event.data.teamId !== root.id) continue;
    const task = event.data.task;
    if (task.id !== taskId || task.revision > revision) continue;
    // Compare recorded fields, not the meaning of their text. Claims, submits
    // and transfers do not create a second requirements version.
    const next = JSON.stringify([task.subject, task.description, task.blockedBy, task.writeScopes]);
    if (next !== definition) {
      definition = next;
      boundary = {revision:task.revision,time:event.time};
    }
  }
  return boundary;
}

function checksFollowRequirements(root, record) {
  const boundary = requirementBoundary(root, record.taskId, record.revision);
  return Number.isFinite(boundary?.time) && record.checks?.length > 0 &&
    record.checks.every(check => Number.isFinite(check.startedAt) && check.startedAt > boundary.time);
}

export function teamDeliveryRecord(root, taskId, revision, kind) {
  const log = root.session.log;
  return log.map(pluginRecordOf).findLast(record => {
    if (record?.type !== recordType || record.seq < (root.session.inheritedEventCount ?? 0) ||
        record.data.taskId !== taskId || record.data.revision !== revision || record.data.kind !== kind) return false;
    // V2 names the committed native event. Legacy proofs preceded that event;
    // only an adjacent matching commit can establish their correspondence.
    const committed = [2, 3, 4].includes(record.data.version);
    const seq = committed ? record.data.taskEventSeq : record.data.version === 1 ? record.seq + 1 : undefined;
    if (!Number.isSafeInteger(seq) || seq < 0 || committed && seq >= record.seq) return false;
    const event = log[seq], task = event?.data?.task;
    if (event?.type !== 'team/task' || event.data.teamId !== root.id || task?.id !== taskId || task.revision !== revision) return false;
    const status = kind === 'review-activity' ? 'pending' : ['acceptance', 'review-settlement'].includes(kind) ? 'completed' : 'in_progress';
    if (task.status !== status) return false;
    return kind === 'handoff' || task.ownerId === record.data.ownerId;
  })?.data;
}

// The progress panel keeps the most recent transfer after a new submission.
// Never attach prior evidence or use this projection for live task operations.
function showLastHandoffs(root, tasks) {
  const remaining = new Map(tasks.map(task => [task.id, task]));
  for (const task of tasks) task.handoff = null;
  const { log, inheritedEventCount = 0 } = root.session;
  for (let i = log.length - 1; i >= inheritedEventCount && remaining.size; i--) {
    const record = pluginRecordOf(log[i]);
    if (record?.type !== recordType || record.data.kind !== 'handoff') continue;
    const { taskId, revision, previousOwner, target, reason } = record.data;
    const task = remaining.get(taskId);
    if (!task || !Number.isSafeInteger(revision) || revision > task.revision) continue;
    const commit = record.data.version === 1 ? record.seq + 1 : record.data.taskEventSeq;
    if (commit < inheritedEventCount || teamDeliveryRecord(root, taskId, revision, 'handoff') !== record.data) continue;
    task.handoff = { revision, previousOwner, target, reason };
    remaining.delete(taskId);
  }
}

const artifactKey = path => process.platform === 'win32' ? path.toLowerCase() : path;

function artifactInputs(runtime, root, taskId, revision, files) {
  const inputs = new Map(files.map(file => [artifactKey(typeof file === 'string'
    ? resolve(runtime.workingDirectory.get(root.session), file) : file.path), file]));
  for (const event of root.session.log) {
    const record = pluginRecordOf(event);
    const saved = record?.data;
    if (record?.type !== recordType || saved.taskId !== taskId || saved.revision > revision ||
        !['submission', 'acceptance'].includes(saved.kind) ||
        teamDeliveryRecord(root, taskId, saved.revision, saved.kind) !== saved) continue;
    for (const artifact of saved.artifacts) {
      const key = artifactKey(artifact.path);
      // Historical membership authorizes recording absence, not a new typo.
      if (!inputs.has(key) || typeof inputs.get(key) === 'string') inputs.set(key, artifact);
    }
  }
  return [...inputs.values()];
}

async function artifactsAt(runtime, root, files) {
  const cwd = await realpath(runtime.workingDirectory.get(root.session));
  return Promise.all(files.map(async file => {
    const candidate = resolve(cwd, typeof file === 'string' ? file : file.path);
    let path, before;
    try { path = await realpath(candidate); before = await stat(path); }
    catch (error) {
      if (typeof file === 'string' || error.code !== 'ENOENT') throw error;
      path = candidate;
    }
    const local = relative(cwd, path);
    if (isAbsolute(local) || local === '..' || local.startsWith('..' + sep)) throw new Error('A Team artifact must belong to its workspace.');
    if (!before) return { path, absent: true, sha256: null, bytes: 0, modifiedAt: 0 };
    if (!before.isFile()) throw new Error('A Team artifact must be a regular file.');
    const content = await readFile(path);
    const after = await stat(path);
    if (before.size !== after.size || before.mtimeMs !== after.mtimeMs) throw new Error('The artifact changed while evidence was being captured.');
    return { path, sha256: createHash('sha256').update(content).digest('hex'), bytes: content.length, modifiedAt: after.mtimeMs };
  }));
}

async function sessionSnapshot(runtime, root, sessionId, signal, options = { limit: Infinity }) {
  const members = runtime.agentTeams.listMembers(root);
  if (sessionId !== root.id && !members.some(member => member.id === sessionId))
    throw new Error(`Verification requires an exact session ID in this Team, not a member name. Available identities: ${JSON.stringify(members.map(({ id, name }) => ({ sessionId: id, name })))}.`);
  const observation = await runtime.sessionQuery.observeSession(sessionId, { signal, projectionMode: 'none' });
  try {
    if (sessionId !== root.id && observation.header.parentSession !== root.id)
      throw new Error('Evidence must belong to this Team.');
    const events = observation.events.filter(event => event.seq >= observation.inheritedEventCount);
    return { sessionId, ...deliveryTurnBoundary(events),
      ...deliveryEvidence(events, 0, options) };
  } finally { observation[Symbol.dispose](); }
}
async function sessionEvidence(runtime, root, sessionId, signal) {
  return (await sessionSnapshot(runtime, root, sessionId, signal)).receipts;
}

function successfulProcess(receipt) {
  return receipt?.kind === 'process' && !receipt.isError && receipt.exit === 0 &&
    !receipt.interrupted && !receipt.timedOut && !receipt.denied && !receipt.runnerFailed;
}

function successfulCheck(receipt) {
  return successfulProcess(receipt) || receipt?.kind === 'browser-observation' &&
    !receipt.isError && typeof receipt.observationId === 'string' && receipt.observationId.length > 0 &&
    typeof receipt.tabId === 'string' && receipt.tabId.length > 0 &&
    typeof receipt.url === 'string' && /^https?:\/\//.test(receipt.url) &&
    ['controls', 'page'].includes(receipt.view) && Number.isSafeInteger(receipt.nodeCount) && receipt.nodeCount >= 0;
}

function predatesArtifacts(check, artifacts) {
  // Native calls use integer milliseconds; compare file times at that same
  // precision. Finishing after an edit cannot validate what a check read before it.
  return !Number.isFinite(check.startedAt) ||
    artifacts.some(file => check.startedAt < Math.floor(file.modifiedAt));
}

function assertArtifactCurrent(artifact, message) {
  if (artifact.absent) {
    try { statSync(artifact.path); }
    catch (error) { if (error.code === 'ENOENT') return; throw error; }
    throw new Error(message + ' A deleted artifact reappeared.');
  }
  const current = statSync(artifact.path);
  if (current.size !== artifact.bytes || current.mtimeMs !== artifact.modifiedAt ||
      createHash('sha256').update(readFileSync(artifact.path)).digest('hex') !== artifact.sha256)
    throw new Error(message);
}

function verificationError(reason, ref, receipts, artifacts, requirements) {
  const latestArtifactTime = Math.max(...artifacts.map(file => file.modifiedAt));
  const recent = receipts.filter(successfulCheck).slice(-3).map(receipt => ({
    sessionId: ref.sessionId, callId: receipt.callId, time: receipt.time, cwd: receipt.cwd,
    kind: receipt.kind, command: receipt.command?.slice(0, 120),
    commandTruncated: receipt.commandTruncated === true || receipt.command?.length > 120,
    ...(receipt.kind === 'browser-observation' ? { url: receipt.url, observationId: receipt.observationId } : {}),
    predatesArtifacts: predatesArtifacts(receipt, artifacts),
    ...(requirements ? {startedAt:receipt.startedAt,
      predatesRequirements:!Number.isFinite(receipt.startedAt) || receipt.startedAt <= requirements.time} : {}),
  }));
  const rejected = receipts.find(receipt => receipt.callId === ref.callId);
  const status = rejected ? { kind: rejected.kind, exit: rejected.exit, isError: rejected.isError,
    interrupted: rejected.interrupted, timedOut: rejected.timedOut, denied: rejected.denied, runnerFailed: rejected.runnerFailed } : { found: false };
  return new Error(`${reason} Rejected reference: ${JSON.stringify(ref)}; native status: ${JSON.stringify(status)}. Latest artifact time: ${latestArtifactTime}. Recent successful receipt references (freshness flags still apply): ${JSON.stringify(recent)}. These are lookup hints, not acceptance: inspect the actual observations/results and explicitly choose relevant fresh checks. Each supplied reference is checked: omit obsolete or unrelated references instead of mixing them with fresh ones. For a documentation-only submission, verify changed claims with a fresh targeted check; do not rerun unchanged application suites just to refresh their timestamps. Expected-failure probes are supplemental; a passed verdict still needs successful checks. No receipt was substituted and no task was accepted.`);
}

// Native Team's serialized transition is the single commit boundary. Proofs
// authorize only this exact request object; persisted records are evidence, not
// a second task state machine or an executable capability after restart.
export function installTeamDelivery(runtime, settingsFor) {
  const proofs = new WeakMap();
  const reviewCreations = new WeakMap();
  const reviewConversions = new WeakMap();
  async function taskReviews(root, taskId, signal) {
    const ids = new Set([root.id, ...runtime.agentTeams.listMembers(root).map(member => member.id)]);
    const reviews = await Promise.all([...ids].map(async sessionId =>
      (await sessionEvidence(runtime, root, sessionId, signal)).filter(receipt =>
        receipt.kind === 'task-verification' && !receipt.isError && receipt.teamId === root.id &&
        (taskId === undefined || receipt.taskId === taskId) && receipt.reviewerId === sessionId).map(receipt => ({sessionId, ...receipt}))));
    return reviews.flat();
  }
  function unresolvedReviews(reviews, verifications) {
    // Each reviewer's latest conclusion survives resubmission and ownership changes.
    // Another reviewer must explicitly recheck the rejected review, not silently omit it.
    const latest = new Map();
    for (const receipt of reviews) latest.set(receipt.sessionId, receipt);
    return [...latest.values()].filter(receipt => !reviewPassed(receipt) &&
      !verifications.some(verification => reviewPassed(verification) && verification.resolves?.some(ref =>
        ref.sessionId === receipt.sessionId && ref.callId === receipt.callId)));
  }
  const reviewActivity = (root, task) => {
    const candidate = root.session.log.map(pluginRecordOf).findLast(record => record?.type === recordType &&
      record.data.kind === 'review-activity' && record.data.taskId === task.id && record.data.revision <= task.revision);
    const record = candidate && teamDeliveryRecord(root, task.id, candidate.data.revision, 'review-activity');
    if (record?.version !== 2 || !Array.isArray(record.sources) || !record.sources.length ||
        record.sources.some(source => typeof source?.taskId !== 'string' || !source.taskId || source.taskId === task.id) ||
        new Set(record.sources.map(source => source.taskId)).size !== record.sources.length) return undefined;
    return record;
  };
  const validReviewSettlement = (root, activity, settlement) => {
    if (settlement?.version !== 2 || !Array.isArray(settlement.sources) || !settlement.sources.length ||
        settlement.sources.some(source => typeof source?.taskId !== 'string' || !source.taskId ||
          !Number.isSafeInteger(source.revision) || source.revision < 1) ||
        JSON.stringify(settlement.sources.map(source => source.taskId)) !== JSON.stringify(activity.sources.map(source => source.taskId))) return false;
    return settlement.sources.every(source => {
      const prior = root.session.log.findLast(event => event.seq >= (root.session.inheritedEventCount ?? 0) &&
        event.seq < settlement.taskEventSeq && event.type === 'team/task' && event.data.teamId === root.id && event.data.task.id === source.taskId);
      if (prior?.data.task.status !== 'completed' || prior.data.task.revision !== source.revision) return false;
      const acceptance = teamDeliveryRecord(root, source.taskId, source.revision, 'acceptance');
      return Boolean(acceptance && root.session.log.map(pluginRecordOf).some(record =>
        record?.type === recordType && record.data === acceptance && record.seq < settlement.taskEventSeq));
    });
  };
  const releaseCreated = runtime.on('codebuddy/team-task-created', ({ root, request, event }) => {
    const sources = reviewCreations.get(request);
    if (sources) appendPluginRecord(root.session, recordType, { version: 2, kind: 'review-activity',
      taskId: event.data.task.id, revision: 1, taskEventSeq: event.seq, sources });
  });
  const release = runtime.on('codebuddy/team-task-transition', async ({ caller, root, current, request }) => {
    if (settingsFor(root)?.teamCollaboration !== true) return;
    const activity = reviewActivity(root, current);
    const conversion = reviewConversions.get(request);
    if (conversion) {
      if (caller !== root || activity || current.status !== 'pending' || current.ownerId || current.writeScopes?.length)
        throw new Error('Only an unowned pending task with no declared delivery file scopes can become auxiliary review work.');
      if (root.session.log.some(event => {
        if (event.seq < (root.session.inheritedEventCount ?? 0)) return false;
        const record = pluginRecordOf(event);
        return record?.type === recordType && record.data.taskId === current.id &&
          ['submission', 'acceptance'].includes(record.data.kind) || event.type === 'team/task' &&
          event.data.teamId === root.id && event.data.task.id === current.id && event.data.task.status === 'completed';
      }))
        throw new Error('A task with submitted or accepted work cannot become auxiliary review work. Preserve its delivery and findings.');
      for (const source of conversion) {
        if (runtime.agentTeams.getTask(root, source.taskId).revision !== source.revision)
          throw new Error('Review sources changed during conversion. Read current submissions before retrying.');
      }
    }
    if (activity && ['edit', 'set_dependencies', 'submit'].includes(request.action))
      throw new Error('This generated review activity tracks its source tasks. Record team_task_verify on those sources; create an explicit delivery task for any required report artifact.');
    if (['edit', 'set_dependencies', 'reopen'].includes(request.action) && caller !== root)
      throw new Error('Ask the lead to change task requirements, dependencies or reopen accepted work.');
    if (['claim', 'reassign', 'submit', 'complete'].includes(request.action)) await assertDependencies(caller, current);
    if (request.action === 'release' && teamDeliveryRecord(root, current.id, current.revision, 'submission'))
      throw new Error('Cannot release a submitted task: that would discard its current submission and invalidate independent reviews. Keep the implementation owner assigned while another member uses team_task_verify, then the lead uses team_task_accept. Review does not require releasing or claiming the source task. For an actual implementation handoff, use team_task_reassign with a reason; for changed requirements, edit the task and resubmit. No task revision or evidence was changed.');
    if (request.action === 'release' && current.ownerId && runtime.jobs.list(current.ownerId).some(job => ['running', 'stopping'].includes(job.status)))
      throw new Error('Settle the task owner processes before releasing ownership.');
    if (!['submit', 'complete', 'reassign', 'delete'].includes(request.action)) return;
    const proof = proofs.get(request);
    if (!proof) throw new Error('Use the Team submission, acceptance or takeover operation with current evidence.');
    proof.signal.throwIfAborted();
    if (request.action === 'delete') {
      if (caller !== root || proof.kind !== 'cancellation')
        throw new Error('Only the lead can cancel an unstarted mistaken task.');
      if (typeof proof.reason !== 'string' || !proof.reason.trim())
        throw new Error('Provide a concrete cancellation reason for the task audit.');
      if (current.status !== 'pending' || current.ownerId || current.ownerName)
        throw new Error('Cancellation requires an unassigned pending task; active or completed work must retain its delivery evidence.');
      const hasWork = root.session.log.some(event => {
        if (!root.session.isOwnSeq(event.seq)) return false;
        if (event.type === 'team/task' && event.data.teamId === root.id && event.data.task.id === current.id) {
          const task = event.data.task;
          return Boolean(task.ownerId) || ['in_progress', 'completed'].includes(task.status);
        }
        const record = pluginRecordOf(event);
        return record?.type === recordType && record.data.taskId === current.id &&
          ['submission', 'acceptance', 'handoff', 'review-activity'].includes(record.data.kind);
      });
      if (hasWork || (await taskReviews(root, current.id, proof.signal)).length)
        throw new Error('Previously assigned, submitted or reviewed work cannot be cancelled. Preserve its history and resolve the actual work.');
      // Native Team checks dependents and the expected revision in this same
      // serialized transition, then persists a tombstone instead of erasing it.
      proof.record = { kind: 'cancellation', taskId: current.id, revision: current.revision + 1,
        reason: proof.reason, cancelledBy: caller.id };
      return;
    }
    if (request.action === 'submit') {
      if (current.ownerId !== caller.id || current.status !== 'in_progress') throw new Error('Only the current working owner can submit.');
      const artifacts = await artifactsAt(runtime, root, artifactInputs(runtime, root, current.id, current.revision, proof.artifacts));
      const receipts = await sessionEvidence(runtime, root, caller.id, proof.signal);
      proof.record = { kind: 'submission', taskId: current.id,
        revision: current.revision + 1, ownerId: caller.id, artifacts, receipts, summary: proof.summary };
      return;
    }
    if (caller !== root) throw new Error('Only the lead can accept delivery or transfer task ownership.');
    if (request.action === 'complete') {
      if (activity) {
        if (proof.kind !== 'review-settlement') throw new Error('Generated review activities settle automatically after their source tasks pass acceptance.');
        const sources = reviewSettlementSources(root, current, activity);
        proof.record = { kind: 'review-settlement', taskId: current.id,
          revision: current.revision + 1, ownerId: current.ownerId, sources };
        return;
      }
      const submission = teamDeliveryRecord(root, current.id, current.revision, 'submission');
      if (!submission || submission.ownerId !== current.ownerId) throw new Error('This task has no submission at its current revision.');
      const artifacts = await artifactsAt(runtime, root, artifactInputs(runtime, root, submission.taskId, submission.revision, submission.artifacts));
      if (JSON.stringify(artifacts) !== JSON.stringify(submission.artifacts)) throw new Error('Submitted artifacts changed; submit and verify the current version.');
      const references = proof.checks;
      if (!references?.length) throw new Error('Acceptance requires explicit checks referencing real verification receipts.');
      const checks = [], verifications = [];
      const requirements = requirementBoundary(root, current.id, current.revision);
      if (!Number.isFinite(requirements?.time)) throw new Error('The native task requirements history is unavailable; acceptance cannot be established.');
      for (const ref of references) {
        const receipts = await sessionEvidence(runtime, root, ref.sessionId, proof.signal);
        const receipt = receipts.find(receipt => receipt.callId === ref.callId);
        const latest = receipts.findLast(item => item.kind === 'task-verification' && item.taskId === current.id && item.revision === current.revision);
        if (!receipt || receipt !== latest || receipt.isError || receipt.teamId !== root.id ||
            receipt.reviewerId !== ref.sessionId || !reviewPassed(receipt)) {
          // Surface only a lookup hint. Never replace an explicit check or accept a mixed list.
          const lookup = `Read team_task_get for ${current.id} revision ${current.revision} and inspect its reviews before retrying.`;
          const message = 'Acceptance must reference team_task_verify for this exact task revision, not a process receipt. ' + lookup;
          if (!latest || latest.isError || latest.teamId !== root.id || latest.reviewerId !== ref.sessionId)
            throw new Error(message + ' If no current verification exists, ask an independent member to inspect the requirements and artifacts, run the affected checks and record a verdict with team_task_verify.');
          const reference = JSON.stringify({ sessionId: ref.sessionId, callId: latest.callId });
          if (!reviewPassed(latest))
            throw new Error(`${message} The reviewer's latest verification ${reference} did not pass (needs_work). Resolve its findings and obtain a current verification.`);
          if (JSON.stringify(latest.artifacts) !== JSON.stringify(artifacts))
            throw new Error('Verified artifacts changed; submit and verify the current version.');
          throw new Error(`${message} This reviewer's latest verification reference is ${reference}. Use only current verification references in checks; do not include their process calls or superseded reviews.`);
        }
        if (JSON.stringify(receipt.artifacts) !== JSON.stringify(artifacts))
          throw new Error('Verified artifacts changed; submit and verify the current version.');
        for (const check of receipt.checks ?? []) {
          if (!successfulCheck(check) || check.sessionId !== ref.sessionId ||
              !Number.isFinite(check.startedAt) || check.startedAt <= requirements.time ||
              predatesArtifacts(check, artifacts))
            throw new Error('The independent verification lacks successful checks after the current requirements and artifacts.');
          checks.push(check);
        }
        verifications.push({ sessionId: ref.sessionId, ...receipt });
      }
      const outstanding = unresolvedReviews(await taskReviews(root, current.id, proof.signal), verifications);
      if (outstanding.length) throw new Error('Unresolved independent reviews block acceptance. Recheck the findings and explicitly resolve their references: ' +
        JSON.stringify(outstanding.map(({sessionId, callId, revision, remaining_issues, coverage, review}) =>
          ({sessionId, callId, revision, remaining_issues, coverage, review}))));
      const candidate = { taskId: current.id, revision: current.revision, ownerId: submission.ownerId, checks };
      if (!hasIndependentCheck(root, candidate))
        throw new Error(`Acceptance requires an independent verification receipt from a Team member outside this task's implementation owners across handoffs: ${JSON.stringify([...implementationOwners(root, candidate)])}. Reassigning or resubmitting does not make a previous owner independent. Ask another existing member to check the current artifacts; owner checks are supplemental evidence.`);
      proof.signal.throwIfAborted();
      proof.record = { kind: 'acceptance', taskId: current.id,
        revision: current.revision + 1, submissionRevision: current.revision, ownerId: current.ownerId,
        artifacts, checks, verifications, review: proof.review };
      return;
    }
    if (request.action === 'reassign') {
      if (current.ownerId && current.ownerId !== root.id) {
        const previous = runtime.agents.get(current.ownerId);
        if (previous && (previous.status !== 'idle' || previous.inbox.nextTurn.length || previous.inbox.nextStep?.length))
          throw new Error('The previous member still has live or queued work. Interrupt and settle it before takeover.');
        const liveJobs = runtime.jobs.list(current.ownerId).filter(job => ['running', 'stopping'].includes(job.status));
        if (liveJobs.length) throw new Error('The previous member still owns running processes. Settle them before takeover.');
      }
      proof.record = { kind: 'handoff', taskId: current.id,
        revision: current.revision + 1, previousOwner: current.ownerId ?? null, target: request.owner, reason: proof.reason,
        previousEvidence: proof.previousEvidence ?? null,
        previousSubmission: teamDeliveryRecord(root, current.id, current.revision, 'submission') ?? null };
    }
  });
  const releaseCommitted = runtime.on('codebuddy/team-task-committed', ({ root, request, event }) => {
    const sources = reviewConversions.get(request);
    if (sources) appendPluginRecord(root.session, recordType, { version: 2, kind: 'review-activity',
      taskId: event.data.task.id, revision: event.data.task.revision, taskEventSeq: event.seq,
      sources: sources.map(({ taskId }) => ({ taskId })) });
    const record = proofs.get(request)?.record;
    if (record) appendPluginRecord(root.session, recordType, { version: record.kind === 'acceptance' ? 4 : 2, ...record, taskEventSeq: event.seq });
  });
  async function verify(caller, { task_id, expected_revision, checks: references, verdict, review, remaining_issues, coverage, resolves = [] }, signal) {
    signal.throwIfAborted();
    // Persist the negative conclusion instead of dropping the findings as an invalid
    // call, which would leave an earlier passing review eligible for acceptance.
    if (remaining_issues.length || coverage.some(item => item.status !== 'passed')) verdict = 'needs_work';
    const { root } = runtime.agentTeams.membership(caller);
    const task = runtime.agentTeams.getTask(caller, task_id);
    if (task.revision !== expected_revision) throw new Error('Task revision changed; read the current submission before verification.');
    const accepted = task.status === 'completed';
    const lateRejection = accepted && verdict === 'needs_work';
    const submission = teamDeliveryRecord(root, task.id, task.revision, accepted ? 'acceptance' : 'submission');
    if (!submission || (!accepted && task.status !== 'in_progress'))
      throw new Error('Verify a current submission or unchanged accepted revision. Changed work requires reopening and resubmission.');
    if (accepted && verdict === 'passed') assertAccepted(root, task);
    if (implementationOwners(root, submission).has(caller.id))
      throw new Error('Independent verification cannot be supplied by an implementation owner, including an owner before handoff.');
    const artifacts = await artifactsAt(runtime, root, artifactInputs(runtime, root, submission.taskId, submission.revision, submission.artifacts));
    if (JSON.stringify(artifacts) !== JSON.stringify(submission.artifacts)) throw new Error('Submitted artifacts changed; ask the owner to submit the current files.');
    const requirements = requirementBoundary(root, task.id, task.revision);
    const receipts = deliveryEvidence(caller.session.log, caller.session.inheritedEventCount ?? 0, { limit: Infinity }).receipts;
    const checks = [];
    for (const callId of references) {
      const ref = { sessionId: caller.id, callId };
      const receipt = receipts.find(item => item.callId === callId);
      if (!['process', 'browser-observation'].includes(receipt?.kind) || verdict === 'passed' && !successfulCheck(receipt))
        throw verificationError('A passed verification requires a successful native process receipt or a host browser observation from this reviewer.', ref, receipts, artifacts);
      if (!Number.isFinite(requirements?.time) || !Number.isFinite(receipt.startedAt) || receipt.startedAt <= requirements.time)
        throw verificationError('Verification predates the current task requirements.', ref, receipts, artifacts, requirements);
      if (predatesArtifacts(receipt, artifacts))
        throw verificationError('Verification predates the current artifacts.', ref, receipts, artifacts);
      if (artifacts.some(file => file.absent)) {
        const deletion = accepted ? teamDeliveryRecord(root, task.id, submission.submissionRevision, 'submission') : submission;
        const deletedAt = root.session.log[deletion?.taskEventSeq]?.time;
        if (!Number.isFinite(deletedAt) || receipt.startedAt <= deletedAt)
          throw verificationError('Verification predates the recorded artifact deletion.', ref, receipts, artifacts);
      }
      if (!receipt.cwd) throw new Error('Verification must execute in this Team workspace.');
      // A package-level check is still in the workspace. Resolve links before
      // checking containment so a nested symlink cannot admit outside evidence.
      const checkDirectory = relative(await realpath(runtime.workingDirectory.get(root.session)), await realpath(receipt.cwd));
      if (isAbsolute(checkDirectory) || checkDirectory === '..' || checkDirectory.startsWith('..' + sep))
        throw new Error('Verification must execute in this Team workspace.');
      checks.push({ sessionId: caller.id, ...receipt });
    }
    if (verdict === 'passed' && !checks.length) throw new Error('A passed verification requires actual checks.');
    if (resolves.length) {
      if (verdict !== 'passed') throw new Error('Only a current passed verification can resolve prior review findings.');
      const reviews = await taskReviews(root, task.id, signal);
      for (const ref of resolves) {
        if (!reviews.some(receipt => receipt.sessionId === ref.sessionId && receipt.callId === ref.callId &&
            !reviewPassed(receipt) && receipt.revision <= task.revision))
          throw new Error('Resolution must reference an actual rejected review of this task.');
      }
    }
    signal.throwIfAborted();
    if (runtime.agentTeams.getTask(caller, task.id).revision !== task.revision ||
        JSON.stringify(await artifactsAt(runtime, root, artifacts)) !== JSON.stringify(artifacts))
      throw new Error('Task or artifacts changed during verification; inspect the current submission.');
    // Reuse the native owner's CAS rather than a second acceptance-invalid flag.
    // Reopen before publishing the finding: interrupted publication leaves pending
    // work and cannot preserve a false completion. The lead still assigns repair.
    const reopened = lateRejection
      ? await runtime.agentTeams.updateTask(root, { taskId: task.id, expectedRevision: task.revision, action: 'reopen' })
      : undefined;
    return { kind: 'task-verification', teamId: root.id, taskId: task.id, revision: task.revision,
      reviewerId: caller.id, artifacts, checks, verdict, review, remaining_issues, coverage, resolves,
      ...(reopened ? { reopenedTask: { id: reopened.id, revision: reopened.revision, status: reopened.status } } : {}) };
  }
  async function command(caller, request, proof) {
    if (request.action === 'reassign') {
      const { root, role } = runtime.agentTeams.membership(caller);
      if (role !== 'lead') throw new Error('Only the lead can transfer task ownership.');
      const current = runtime.agentTeams.getTask(caller, request.taskId);
      if (current.revision !== request.expectedRevision) throw new Error('Task revision changed; read the current task before takeover.');
      if (!['pending', 'in_progress'].includes(current.status))
        throw new Error('Only pending or in-progress work can be taken over. Reopen completed work before transferring it.');
      await assertDependencies(caller, current);
      const previousId = runtime.agentTeams.listMembers(root).find(member => member.name === current.ownerName)?.id;
      if (previousId && previousId !== root.id) {
        // Native continuation disposal cancels the old activation and awaits its
        // resources. Do this outside the task transaction to avoid deadlocking a
        // member that was itself waiting to update the board.
        await runtime.subagents.drainChildren(root, [previousId]);
        proof.signal.throwIfAborted();
      }
      if (previousId) {
        // Capture after native settlement, including the last in-flight result.
        // Successful process output is diagnostic data, not a passing review.
        proof.previousEvidence = await sessionSnapshot(runtime, root, previousId, proof.signal,
          { limit: 32, includeProcessOutput: true });
      }
    }
    proofs.set(request, proof);
    try {
      const task = await runtime.agentTeams.updateTask(caller, request);
      if (request.action !== 'complete' || proof.kind === 'review-settlement') return task;
      // The source commit is already durable. A failed auxiliary CAS must not
      // turn it into a reported failed acceptance or replay the accepted work.
      const settlement = await reconcileReviews(caller, proof.signal);
      return { ...task, reviewSettlement: settlement };
    }
    finally { proofs.delete(request); }
  }
  function assertAccepted(root, task) {
    const activity = reviewActivity(root, task);
    if (activity) {
      const settlement = teamDeliveryRecord(root, task.id, task.revision, 'review-settlement');
      if (task.status !== 'completed' || !validReviewSettlement(root, activity, settlement))
        throw new Error(`Review activity ${task.id} has not settled.`);
      for (const { taskId, revision } of settlement.sources) {
        const source = runtime.agentTeams.getTask(root, taskId);
        if (reviewActivity(root, source)) throw new Error('A review activity cannot be a review source.');
        assertAccepted(root, source);
        if (source.revision !== revision)
          throw new Error(`Review activity ${task.id} belongs to an earlier source revision. Preserve its historical result; use the current source acceptance for the new delivery.`);
      }
      return;
    }
    const acceptance = teamDeliveryRecord(root, task.id, task.revision, 'acceptance');
    if (task.status !== 'completed' || !acceptance) throw new Error(`Task ${task.id} has not passed acceptance. Continue or report its actual blocker.`);
    if (!hasIndependentCheck(root, acceptance)) throw new Error(`Task ${task.id} lacks independent verification. Reopen and verify it with another Team member.`);
    if (!checksFollowRequirements(root, acceptance)) throw new Error(`Task ${task.id} lacks verification after its current task requirements. Reopen and verify it with another Team member.`);
    if (!hasTaskVerification(root, acceptance)) throw new Error(`Task ${task.id} lacks task-bound independent verification. Reopen, resubmit and use team_task_verify before acceptance.`);
    if (acceptance.checks.some(check => predatesArtifacts(check, acceptance.artifacts)))
      throw new Error(`Task ${task.id} lacks verification started after its current artifacts. Reopen and verify its current version.`);
    if (artifactInputs(runtime, root, task.id, task.revision, acceptance.artifacts).length !== acceptance.artifacts.length)
      throw new Error(`Task ${task.id} omitted earlier delivered artifacts. Reopen, resubmit and verify the complete delivery.`);
    for (const artifact of acceptance.artifacts)
      assertArtifactCurrent(artifact, `Task ${task.id} changed after acceptance. Reopen and verify its current version.`);
  }
  function reviewSettlementSources(root, task, activity) {
    const ownerId = task.ownerId ?? runtime.agentTeams.listMembers(root).find(member => member.name === task.ownerName)?.id;
    const reviewer = ownerId && runtime.agents.get(ownerId);
    if (ownerId !== root.id && reviewer &&
        (reviewer.status !== 'idle' || reviewer.inbox.nextTurn.length || reviewer.inbox.nextStep?.length))
      throw new Error('The review member still has live or queued work. Wait for its turn and inbox to settle; repeated messages keep it busy. Do not reopen accepted sources or repeat their checks to settle this auxiliary activity.');
    if (ownerId && runtime.jobs.list(ownerId).some(job => ['running', 'stopping'].includes(job.status)))
      throw new Error('The review member still owns running processes.');
    return activity.sources.map(({ taskId }) => {
      const source = runtime.agentTeams.getTask(root, taskId);
      assertAccepted(root, source);
      return { taskId, revision: source.revision };
    });
  }
  async function reconcileReviews(caller, signal = new AbortController().signal) {
    if (settingsFor(caller)?.teamCollaboration !== true) return { completed: [], pending: [] };
    const { root, role } = runtime.agentTeams.membership(caller);
    const result = { completed: [], pending: [] };
    if (role !== 'lead') return result;
    for (const task of runtime.agentTeams.listTasks(root)) {
      if (task.status !== 'in_progress' || !reviewActivity(root, task)) continue;
      try {
        await command(root, { taskId: task.id, expectedRevision: task.revision, action: 'complete' },
          { kind: 'review-settlement', signal });
        result.completed.push(task.id);
      } catch (error) { result.pending.push({ taskId: task.id, reason: error.message }); }
    }
    return result;
  }
  function view(caller, task) {
    const { root } = runtime.agentTeams.membership(caller);
    const submission = teamDeliveryRecord(root, task.id, task.revision, 'submission') ?? null;
    const acceptance = teamDeliveryRecord(root, task.id, task.revision, 'acceptance') ?? null;
    const evidence = submission ?? acceptance;
    // Acceptance does not erase implementation ownership or reviewer eligibility.
    const owners = evidence ? implementationOwners(root, evidence) : undefined;
    const identities = members(caller).map(({ id, name, slotId, displayName }) => ({
      sessionId: id, name, ...(slotId ? { slotId, displayName } : {}),
    }));
    const owner = identities.find(member => member.name === task.ownerName || member.sessionId === task.ownerId);
    return { ...task,
      ...(owner ? { owner } : {}),
      completionMode: reviewActivity(root, task) ? 'source-acceptance' : 'artifact-acceptance',
      ...(reviewActivity(root, task) ? { reviewActivity: reviewActivity(root, task),
        reviewSettlement: teamDeliveryRecord(root, task.id, task.revision, 'review-settlement') ?? null } : {}),
      submission,
      ...(owners ? { independentReviewers: members(caller)
        .filter(member => !owners.has(member.id) && !['failed', 'provisioning'].includes(member.status))
        .map(member => identities.find(identity => identity.sessionId === member.id)) } : {}),
      handoff: teamDeliveryRecord(root, task.id, task.revision, 'handoff') ?? null,
      acceptance };
  }
  async function currentView(caller, task, { reviews = false, reviewReceipts, signal } = {}) {
    const result = view(caller, task);
    if (result.reviewActivity) {
      const { root } = runtime.agentTeams.membership(caller);
      try { assertAccepted(root, task); result.reviewSettlementCurrent = true; }
      catch (error) {
        result.reviewSettlementCurrent = false;
        if (task.status === 'completed') {
          result.reviewSettlementPendingReason = error.message;
        } else try {
          reviewSettlementSources(root, task, result.reviewActivity);
          result.reviewSettlementPendingReason = task.status === 'in_progress'
            ? 'Sources are accepted and the reviewer is settled. Native reconciliation runs before the next lead step; no repeated review or source reopening is needed.'
            : 'Sources are accepted, but this auxiliary assignment is not in progress. Restore its existing assignment; do not reopen accepted sources or create another review.';
        } catch (error) { result.reviewSettlementPendingReason = error.message; }
      }
    }
    if (result.submission) {
      try {
        const { root } = runtime.agentTeams.membership(caller);
        result.submissionCurrent = JSON.stringify(await artifactsAt(runtime, root, artifactInputs(runtime, root, task.id, task.revision, result.submission.artifacts))) ===
          JSON.stringify(result.submission.artifacts);
      } catch { result.submissionCurrent = false; }
    }
    if (result.acceptance) {
      try {
        const { root } = runtime.agentTeams.membership(caller);
        result.acceptanceCurrent = hasTaskVerification(root, result.acceptance) && hasIndependentCheck(root, result.acceptance) && checksFollowRequirements(root, result.acceptance) &&
          result.acceptance.checks.every(check => !predatesArtifacts(check, result.acceptance.artifacts)) &&
          JSON.stringify(await artifactsAt(runtime, root, artifactInputs(runtime, root, task.id, task.revision, result.acceptance.artifacts))) === JSON.stringify(result.acceptance.artifacts);
      } catch { result.acceptanceCurrent = false; }
    }
    if (reviews || reviewReceipts) {
      const { root } = runtime.agentTeams.membership(caller);
      const all = reviewReceipts ?? await taskReviews(root, task.id, signal);
      const latest = [...new Map(all.map(review => [review.sessionId, review])).values()];
      const outstanding = unresolvedReviews(all, latest.filter(reviewPassed));
      // Expose actual review receipts before acceptance, so a missed inbox
      // message does not require another review. These are lookup candidates;
      // acceptance still validates every original receipt and unresolved finding.
      const record = result.submission ?? result.acceptance;
      result.reviews = latest.map(review => ({ ...review,
        current: Boolean(record && (result.submissionCurrent || result.acceptanceCurrent) &&
          review.revision === (result.acceptance?.submissionRevision ?? task.revision) &&
          JSON.stringify(review.artifacts) === JSON.stringify(record.artifacts)),
        unresolved: outstanding.some(item => item.callId === review.callId && item.sessionId === review.sessionId),
      }));
    }
    return result;
  }
  async function board(caller, { reviewIndex = false, forStatus = false, signal } = {}) {
    const { root } = runtime.agentTeams.membership(caller);
    const nativeTasks = runtime.agentTeams.listTasks(caller);
    const currentIds = new Set(goalTasks(root).map(task => task.id));
    const reviews = reviewIndex && nativeTasks.some(task => task.status !== 'completed')
      ? await taskReviews(root, undefined, signal) : [];
    const tasks = await Promise.all(nativeTasks.map(task => currentView(caller, task,
      reviewIndex && task.status !== 'completed' ? { reviewReceipts: reviews.filter(review => review.taskId === task.id) } : {})));
    for (const task of tasks) if (!currentIds.has(task.id)) task.historical = true;
    if (forStatus) showLastHandoffs(root, tasks);
    const latest = runtime.agentTeams.listTasks(caller);
    const stable = latest.length === tasks.length && tasks.every(task => latest.some(current => current.id === task.id && current.revision === task.revision));
    const recorded = new Set(), current = new Set(), accepted = new Set();
    for (const task of tasks) {
      if (task.historical) continue;
      const proof = task.acceptance ?? task.submission;
      for (const artifact of proof?.artifacts ?? []) {
        // Records already contain canonical workspace paths. A review may
        // reference an implementation artifact without creating another file.
        const key = process.platform === 'win32' ? artifact.path.toLowerCase() : artifact.path;
        recorded.add(key);
        if (artifact.absent) continue;
        if (task.acceptanceCurrent === true || task.submissionCurrent === true) current.add(key);
        if (task.acceptanceCurrent === true) accepted.add(key);
      }
    }
    return { tasks, delivery: {
      teamId: root.id, observedAt: new Date().toISOString(), taskRevisionsStable: stable, finalReview: goalReviewView(root),
      scope: 'Distinct files referenced by current-goal tasks, not a directory inventory or proof of complete requirement coverage. Historical tasks retain revisions sealed by a previous native completed goal or completed auxiliary reviews superseded by a newer independently accepted source. They do not require replay. Explicit current dependencies and reopened revisions remain in scope. Unsubmitted files are not counted. Current counts require unchanged evidence; a changed task board has unknown current counts. These observations do not accept tasks or complete the goal.',
      artifactCounts: { recorded: recorded.size, current: stable ? current.size : null, independentlyAccepted: stable ? accepted.size : null },
      tasksWithoutCurrentEvidence: stable ? tasks.filter(task => !task.historical && task.submissionCurrent !== true && task.acceptanceCurrent !== true && task.reviewSettlementCurrent !== true).map(task => task.id) : null,
    } };
  }
  function members(caller) {
    const { root } = runtime.agentTeams.membership(caller);
    return runtime.agentTeams.listMembers(caller).map(member => {
      const binding = settingsFor(root)?.agentMemberSource?.read(member.id);
      const live = runtime.agents.get(member.id);
      return { ...member,
        ...(live ? { pendingMessages: { nextTurn: live.inbox.nextTurn.length, nextStep: live.inbox.nextStep.length } } : {}),
        ...(binding ? { slotId: binding.slotId, displayName: binding.profile.name, model: binding.memberRequest.model } : {}) };
    });
  }
  async function assertDependencies(caller, task) {
    const { root } = runtime.agentTeams.membership(caller);
    for (const id of task.blockedBy) {
      const dependency = runtime.agentTeams.getTask(caller, id);
      if (reviewActivity(root, dependency)) { assertAccepted(root, dependency); continue; }
      const accepted = teamDeliveryRecord(root, id, dependency.revision, 'acceptance');
      if (dependency.status !== 'completed' || !accepted) throw new Error(`Dependency ${id} has not passed acceptance.`);
      if (!hasIndependentCheck(root, accepted)) throw new Error(`Dependency ${id} lacks independent verification; ask the lead to reopen and verify it.`);
      if (!checksFollowRequirements(root, accepted)) throw new Error(`Dependency ${id} lacks verification after its current task requirements; ask the lead to reopen and verify it.`);
      if (!hasTaskVerification(root, accepted)) throw new Error(`Dependency ${id} lacks task-bound independent verification. Reopen, resubmit and use team_task_verify before acceptance.`);
      if (accepted.checks.some(check => predatesArtifacts(check, accepted.artifacts)))
        throw new Error(`Dependency ${id} lacks verification started after its current artifacts. Reopen and verify its current version.`);
      const artifacts = await artifactsAt(runtime, root, artifactInputs(runtime, root, accepted.taskId, accepted.revision, accepted.artifacts));
      if (JSON.stringify(artifacts) !== JSON.stringify(accepted.artifacts))
        throw new Error(`Dependency ${id} changed after acceptance; ask the lead to reopen and verify it.`);
    }
  }
  async function prepareDispatch(caller, { taskId, reviewTasks, targetId, mode }, signal) {
    signal.throwIfAborted();
    if (mode === 'delivery' && taskId === undefined)
      throw new Error('Delivery review requires an explicit task_id for the required report. Omit mode for auxiliary verification.');
    const { root, role } = runtime.agentTeams.membership(caller);
    if (role !== 'lead') throw new Error('Only the lead can assign work or request independent review.');
    let task = taskId === undefined ? undefined : runtime.agentTeams.getTask(caller, taskId);
    if (task && (task.status !== 'pending' || task.ownerId))
      throw new Error('Dispatch requires an unowned pending task. Use the evidence-preserving takeover operation for existing implementation work.');
    if (reviewTasks?.length) {
      const sources = [];
      for (const id of reviewTasks) {
        if (id === taskId) throw new Error('A review task cannot review itself.');
        const source = runtime.agentTeams.getTask(caller, id);
        if (reviewActivity(root, source))
          throw new Error('Review the original source tasks, not their auxiliary review activity.');
        const record = teamDeliveryRecord(root, id, source.revision, source.status === 'completed' ? 'acceptance' : 'submission');
        if (!record) throw new Error(`Review source ${id} has no current submitted artifacts. Ask its owner to submit first; no review was dispatched.`);
        if (targetId && implementationOwners(root, { taskId: id, revision: source.revision, ownerId: source.ownerId }).has(targetId)) {
          const current = await currentView(caller, source, { signal });
          throw new Error(`The selected reviewer has owned implementation of ${id}. Choose an independent reviewer for each source separately; a member cannot review its own task in a mixed batch. Current native facts: ${JSON.stringify({
            taskId: id, revision: source.revision, status: source.status,
            acceptanceCurrent: current.acceptanceCurrent === true, independentReviewers: current.independentReviewers ?? [],
          })}. Reviewer selection failure does not require reopening, resubmitting or reassigning source tasks. Current accepted sources retain their existing verification; for final goal reconciliation use team_goal_verify. No task or evidence was changed.`);
        }
        const artifacts = await artifactsAt(runtime, root, artifactInputs(runtime, root, record.taskId, record.revision, record.artifacts));
        if (JSON.stringify(artifacts) !== JSON.stringify(record.artifacts))
          throw new Error(`Review source ${id} changed after submission. Ask its owner to submit the current files.`);
        // Reuse validated references without turning another reviewer's work
        // into this reviewer's own verification or weakening acceptance.
        const accepted = source.status === 'completed';
        if (accepted) assertAccepted(root, source);
        sources.push({ taskId: id, revision: source.revision, subject: source.subject,
          description: source.description, artifacts: artifacts.map(file => file.path),
          ...(accepted ? { currentAcceptance: { checks: record.checks.map(check =>
            ({ sessionId: check.sessionId, callId: check.callId })),
            verifications: record.verifications.map(check => ({ sessionId: check.sessionId, callId: check.callId })) } } : {}) });
      }
      // Review starts from submitted files, not from acceptance it must itself
      // supply. Keep unrelated prerequisites; native CAS owns every mutation.
      const blockedBy = task?.blockedBy.filter(id => !reviewTasks.includes(id)) ?? [];
      if (task) await assertDependencies(caller, { ...task, blockedBy });
      signal.throwIfAborted();
      for (const source of sources) if (runtime.agentTeams.getTask(caller, source.taskId).revision !== source.revision)
        throw new Error('Review sources changed during preparation. Read the current submissions before retrying.');
      // Retry the native assignment, not the review workload. The journal is
      // authoritative after restart; a completed review is never resurrected.
      const targetName = runtime.agentTeams.listMembers(root).find(member => member.id === targetId)?.name;
      if (!task && targetName) task = runtime.agentTeams.listTasks(root).find(candidate => {
        const activity = reviewActivity(root, candidate);
        return candidate.status === 'in_progress' && candidate.ownerName === targetName && activity &&
          activity.sources.length === sources.length &&
          activity.sources.every(source => sources.some(current => current.taskId === source.taskId));
      });
      if (!task) {
        const request = { subject: 'Independent review', blockedBy: [], writeScopes: [],
          description: 'Independently review the original goal/specifications and these sources. Read each source with team_task_get to obtain its canonical requirements, current files and review evidence; the references below are not a replacement for those requirements. Check full user workflows and failure recovery, not just suite counts. Reuse current acceptance evidence; run affected checks for gaps or changes. Record team_task_verify on sources and report references. This auxiliary activity settles with its sources; do not submit or recursively review it. Sources: ' + JSON.stringify(sources.map(({ description, ...source }) => source)) };
        reviewCreations.set(request, sources.map(({ taskId }) => ({ taskId })));
        try { task = await runtime.agentTeams.createTask(caller, request); }
        finally { reviewCreations.delete(request); }
      }
      else if (taskId !== undefined && mode === 'auxiliary') {
        const request = { taskId: task.id, expectedRevision: task.revision, action: 'set_dependencies', blockedBy };
        reviewConversions.set(request, sources);
        try { task = await runtime.agentTeams.updateTask(caller, request); }
        finally { reviewConversions.delete(request); }
      }
      else if (taskId !== undefined && blockedBy.length !== task.blockedBy.length) task = await runtime.agentTeams.updateTask(caller,
        { taskId: task.id, expectedRevision: task.revision, action: 'set_dependencies', blockedBy });
    }
    if (!task) throw new Error('Provide task_id for implementation or review_tasks for independent verification.');
    await assertDependencies(caller, task);
    signal.throwIfAborted();
    return task;
  }
  function goalReviewRecords(root, goalId) {
    return root.session.log.map(pluginRecordOf).filter(record => record?.type === recordType &&
      record.seq >= (root.session.inheritedEventCount ?? 0) && record.data.kind === 'goal-review' &&
      record.data.goalId === goalId).map(record => record.data);
  }
  function goalTasks(root) {
    const tasks = runtime.agentTeams.listTasks(root);
    const goal = runtime.goals?.get(root);
    const observed = new Map(), historical = new Map();
    // A native completed goal seals the task revisions it delivered. Later
    // goals may replace the same files without rewriting that historical work.
    // Derive this from the journal; never persist another goal/task owner.
    for (const event of root.session.log) {
      if (event.seq < (root.session.inheritedEventCount ?? 0)) continue;
      if (event.type === 'team/task' && event.data.teamId === root.id)
        observed.set(event.data.task.id, event.data.task);
      if (goal && event.type === 'goal/change' && event.data.operation === 'complete' && event.data.goal?.phase === 'complete' && event.data.goal.id !== goal.id)
        for (const task of observed.values()) if (task.status === 'completed') historical.set(task.id, task.revision);
    }
    // A completed auxiliary review describes the source revision it settled.
    // A later independently accepted source supersedes that activity; it does
    // not silently update the old receipt. Explicit dependencies below still
    // bring the original activity back into scope and require its own validity.
    for (const task of tasks) {
      const activity = reviewActivity(root, task);
      const settled = teamDeliveryRecord(root, task.id, task.revision, 'review-settlement');
      if (task.status !== 'completed' || !activity || !validReviewSettlement(root, activity, settled)) continue;
      try {
        let replaced = false;
        for (const source of settled.sources) {
          if (!teamDeliveryRecord(root, source.taskId, source.revision, 'acceptance')) throw new Error('Missing historical source acceptance.');
          const current = runtime.agentTeams.getTask(root, source.taskId);
          if (reviewActivity(root, current) || current.revision < source.revision) throw new Error('Invalid review source.');
          assertAccepted(root, current);
          replaced ||= current.revision > source.revision;
        }
        if (replaced) historical.set(task.id, task.revision);
      } catch { /* Unverified or missing sources retain the existing gate. */ }
    }
    const current = new Set(tasks.filter(task => task.status !== 'completed' || historical.get(task.id) !== task.revision).map(task => task.id));
    // Explicit dependencies/review sources still require current evidence,
    // including references to work delivered by a previous goal.
    const byId = new Map(tasks.map(task => [task.id, task]));
    for (const id of current) {
      const task = byId.get(id);
      if (!task) continue;
      for (const dependency of task.blockedBy ?? []) current.add(dependency);
      for (const source of reviewActivity(root, task)?.sources ?? []) current.add(source.taskId);
    }
    return tasks.filter(task => current.has(task.id));
  }
  const taskRevisions = root => goalTasks(root).map(({ id, revision }) => ({ id, revision }))
    .sort((a, b) => a.id.localeCompare(b.id));
  function outstandingGoalReviews(records, candidate) {
    const latest = new Map();
    for (const record of records) latest.set(record.reviewerId, record);
    if (candidate) latest.set(candidate.reviewerId, candidate);
    return [...latest.values()].filter(record => !reviewPassed(record) &&
      !candidate?.resolves?.some(ref => ref.sessionId === record.reviewerId && ref.callId === record.callId));
  }
  function assertGoalReviewed(root, expectedGoalRevision) {
    const goal = runtime.goals.get(root);
    if (!goal) throw new Error('A native goal is required for final workgroup review.');
    const records = goalReviewRecords(root, goal.id);
    const latest = records.at(-1);
    if (!latest || latest.version !== 1)
      throw new Error('Final project review is missing or unsupported. After all tasks pass, ask an existing non-lead member to reconcile the original goal, referenced requirements, final artifacts and actual evidence with team_goal_verify. Reuse current checks; do not recreate completed work.');
    const findings = outstandingGoalReviews(records, latest);
    if (!reviewPassed(latest) || findings.length)
      throw new Error('Final project review has unresolved findings: ' + JSON.stringify(findings.map(record => ({
        sessionId: record.reviewerId, callId: record.callId, remaining_issues: record.remaining_issues, coverage: record.coverage,
      }))));
    if (latest.reviewerId === root.id || !runtime.agentTeams.listMembers(root).some(member => member.id === latest.reviewerId))
      throw new Error('Final project review requires a current Team member other than the lead.');
    if (latest.goalRevision !== (expectedGoalRevision ?? goal.revision) || JSON.stringify(latest.tasks) !== JSON.stringify(taskRevisions(root)))
      throw new Error('The goal or task board changed after final review. Reconcile the current delivery and record team_goal_verify again; unchanged checks remain reusable.');
    for (const artifact of latest.requirements) assertArtifactCurrent(artifact, 'A referenced requirement changed after final review.');
    return latest;
  }
  function goalReviewView(root) {
    const goal = runtime.goals?.get(root);
    if (!goal) return null;
    const latest = goalReviewRecords(root, goal.id).at(-1);
    if (goal.phase !== 'active' && goal.phase !== 'complete') return { required: false, goalId: goal.id, phase: goal.phase,
      ...(latest ? { reference: { sessionId: latest.reviewerId, callId: latest.callId } } : {}) };
    try {
      const completed = goal.phase === 'complete' ? root.session.log.findLast(event =>
        event.seq >= (root.session.inheritedEventCount ?? 0) && event.type === 'goal/change' &&
        event.data.operation === 'complete' && event.data.goal?.id === goal.id) : undefined;
      if (goal.phase === 'complete' && (!completed || completed.data.goal.revision !== goal.revision))
        throw new Error('The completed goal was changed or has no native completion receipt. A follow-up delivery needs its own active native goal and current final review.');
      for (const task of goalTasks(root)) assertAccepted(root, task);
      const record = assertGoalReviewed(root, completed ? completed.data.goal.revision - 1 : goal.revision);
      return { current: true, reference: { sessionId: record.reviewerId, callId: record.callId },
        ...(completed ? { required: false, phase: goal.phase } : {}),
        goalId: goal.id, goalRevision: goal.revision, scope: 'Final semantic assessment; task acceptance and current artifacts remain separately required.' };
    } catch (error) {
      return { current: false, goalId: goal.id, goalRevision: goal.revision, reason: error.message,
        ...(latest ? { reference: { sessionId: latest.reviewerId, callId: latest.callId },
          verdict: latest.verdict, remaining_issues: latest.remaining_issues, coverage: latest.coverage } : {}) };
    }
  }
  async function verifyGoal(caller, { goal_id, expected_revision, requirements: files, verdict, review, remaining_issues, coverage, resolves = [] }, callId, signal) {
    signal.throwIfAborted();
    const { root, role } = runtime.agentTeams.membership(caller);
    if (role === 'lead' || caller.id === root.id)
      throw new Error('Ask an existing non-lead member for the final project review. This does not transfer implementation ownership or change its model.');
    const currentGoal = runtime.goals.get(root);
    if (!currentGoal || currentGoal.id !== goal_id || currentGoal.revision !== expected_revision || currentGoal.phase !== 'active')
      throw new Error('Read the current active native root goal before final review.');
    const goal = { id: currentGoal.id, revision: currentGoal.revision };
    if (remaining_issues.length || coverage.some(item => item.status !== 'passed')) verdict = 'needs_work';
    const tasks = goalTasks(root);
    if (!tasks.length) throw new Error('Create and deliver the project tasks before final review.');
    if (verdict === 'passed') for (const task of tasks) assertAccepted(root, task);
    const versions = taskRevisions(root);
    const records = goalReviewRecords(root, goal.id);
    const paths = new Set(files.map(file => resolve(runtime.workingDirectory.get(root.session), file)));
    for (const record of records) if (record.version === 1 && record.goalRevision === goal.revision)
      for (const artifact of record.requirements) paths.add(artifact.path);
    let requirements;
    try {
      requirements = await artifactsAt(runtime, root, [...paths]);
    } catch (error) {
      signal.throwIfAborted();
      throw new Error('Cannot read a requirements specification file. requirements must list existing workspace file paths, for example ["TASK.md","SPEC.md"], not requirement sentences. Put prose in coverage[].requirement. No final review was recorded; correct the file references without rerunning unchanged checks. ' + error.message, { cause: error });
    }
    for (const ref of resolves) {
      if (verdict !== 'passed' || !records.some(record => record.version === 1 && record.reviewerId === ref.sessionId &&
          record.callId === ref.callId && !reviewPassed(record)))
        throw new Error('Resolve only actual negative final reviews of this goal after rechecking their findings.');
    }
    const record = { version: 1, kind: 'goal-review', goalId: goal.id, goalRevision: goal.revision,
      reviewerId: caller.id, callId, tasks: versions, requirements, verdict, review, remaining_issues, coverage, resolves };
    const outstanding = outstandingGoalReviews(records, record);
    if (verdict === 'passed' && outstanding.length)
      throw new Error('Recheck and explicitly resolve outstanding final review findings: ' + JSON.stringify(outstanding.map(item => ({
        sessionId: item.reviewerId, callId: item.callId, remaining_issues: item.remaining_issues, coverage: item.coverage,
      }))));
    signal.throwIfAborted();
    const current = runtime.goals.get(root);
    if (current?.id !== goal.id || current.revision !== goal.revision || current.phase !== 'active' ||
        JSON.stringify(versions) !== JSON.stringify(taskRevisions(root)))
      throw new Error('The goal or task board changed during final review. Inspect current evidence before retrying.');
    if (verdict === 'passed') for (const task of goalTasks(root)) assertAccepted(root, task);
    for (const artifact of requirements) assertArtifactCurrent(artifact, 'A referenced requirement changed during final review.');
    // This is a committed assessment, not a second Goal status. Native Goals
    // still owns completion and rechecks task/file validity at that boundary.
    appendPluginRecord(root.session, recordType, record);
    return { ...record, reference: { sessionId: caller.id, callId } };
  }
  function assertGoalComplete(agent) {
    assertComplete(agent);
    if (settingsFor(agent)?.teamCollaboration !== true) return;
    assertGoalReviewed(runtime.agentTeams.membership(agent).root);
  }

  function assertComplete(agent) {
    if (settingsFor(agent)?.teamCollaboration !== true) return;
    const { root, role } = runtime.agentTeams.membership(agent);
    if (role !== 'lead') throw new Error('Only the lead can close the workgroup goal.');
    const tasks = goalTasks(root);
    if (!tasks.length) throw new Error('Create and verify the workgroup tasks before completing its goal.');
    for (const task of tasks) assertAccepted(root, task);
    for (const member of runtime.agentTeams.listMembers(root)) {
      if (member.id !== root.id) {
        const active = runtime.agents.get(member.id);
        if (active && (active.status !== 'idle' || active.inbox.nextTurn.length || active.inbox.nextStep?.length))
          throw new Error(`Team members still have live or queued work. Pending member: ${JSON.stringify({ sessionId: member.id, name: member.name, status: active.status, nextTurn: active.inbox.nextTurn.length, nextStep: active.inbox.nextStep?.length ?? 0 })}. Collect its actual results before completing. Interrupting a turn does not clear its pending inbox.`);
      }
      if (runtime.jobs.list(member.id).some(job => ['running', 'stopping'].includes(job.status)))
        throw new Error('The Team still owns running processes. Settle them before completing.');
    }
  }
  return { command, verify, verifyGoal, view: currentView, board, snapshot: view, members, assertComplete, assertGoalComplete, assertDependencies, prepareDispatch, reconcileReviews,
    dispose() { releaseCreated(); releaseCommitted(); release(); } };
}

import { AcpTransportError } from '../../acp/createWebSocketStream';
import {
  clearAgentDraftRecovery,
  readAgentDraftRecovery,
  writeAgentDraftRecovery,
} from './agentDraftRecoveryStorage';
import {
  teamRequest,
  type AgentConfigurationDraft,
  type AgentDraftReference,
  type AgentDraftSaveResult,
  type AgentDraftUpdateReceipt,
  type AgentProfile,
} from './agentApi';

export type DraftQuery = {
  roleNames?: Record<string, string>;
  draft: AgentConfigurationDraft;
  result?: AgentDraftSaveResult;
  updateResult?: AgentDraftUpdateReceipt;
};
export type DraftOperation = {
  action: 'apply-draft' | 'update-draft';
  body: Record<string, unknown>;
  profile: AgentProfile;
  result?: AgentDraftSaveResult | AgentDraftUpdateReceipt;
};
type Operation = DraftOperation;
export type DraftReview = DraftQuery & {
  operation?: Operation;
  inflight?: Promise<Operation>;
  local?: { draft: AgentConfigurationDraft; profile: AgentProfile };
  localPreserved?: boolean;
  localSequence?: number;
  recovered?: boolean;
  closed?: boolean;
  cleanupFailed?: boolean;
  closing?: Promise<void>;
};
// The renderer caches local intent; the Host owns configuration and receipts.
const reviews = new Map<string, DraftReview>();
const reads = new Map<string, Promise<DraftReview>>();
export class DraftReviewError extends Error {
  constructor(readonly reason: 'source' | 'unavailable' | 'recovery') {
    super(reason);
  }
}
export const draftReferenceKey = (ref: AgentDraftReference) =>
  JSON.stringify([ref.source.sessionId, ref.source.callId, ref.id]);
export function draftReference(search: string): AgentDraftReference | undefined {
  const query = new URLSearchParams(search),
    id = query.get('candidateId'),
    sessionId = query.get('sessionId'),
    callId = query.get('candidateCallId');
  return id && sessionId && callId ? { id, source: { sessionId, callId } } : undefined;
}
export function assertDraftSource(ref: AgentDraftReference, draft: AgentConfigurationDraft) {
  if (
    draft.id !== ref.id ||
    draft.sessionId !== ref.source.sessionId ||
    draft.origin?.callId !== ref.source.callId
  )
    throw new DraftReviewError('source');
}
export function readDraftReview(ref: AgentDraftReference): Promise<DraftReview> {
  const key = draftReferenceKey(ref),
    pending = reads.get(key);
  if (pending) return pending;
  const loading = loadDraftReview(ref).finally(() => {
    reads.delete(key);
  });
  reads.set(key, loading);
  return loading;
}
async function loadDraftReview(ref: AgentDraftReference): Promise<DraftReview> {
  const key = draftReferenceKey(ref),
    closing = reviews.get(key)?.closing;
  if (closing) await closing;
  const previous = reviews.get(key);
  if (previous?.inflight) await previous.inflight.catch(() => undefined);
  const recovery = previous ? undefined : await readAgentDraftRecovery(ref);
  const operation = previous?.operation ?? recovery?.operation;
  const value = await teamRequest<DraftQuery>('draft', {
    id: ref.id,
    source: ref.source,
    ...(operation ? { operationId: operation.body.operationId } : {}),
  });
  assertDraftSource(ref, value.draft);
  if (previous?.closing) await previous.closing;
  const entry: DraftReview = reviews.get(key) ?? {
    ...value,
    ...(!previous && recovery
      ? {
          local: { draft: recovery.draft, profile: recovery.profile },
          localPreserved: true,
          operation,
          recovered: true,
        }
      : {}),
  };
  Object.assign(entry, value);
  // A newer draft is independent of the receipt of our frozen operation.
  if (entry.operation && !entry.operation.result) {
    const result =
      entry.operation.action === 'apply-draft'
        ? value.draft.status === 'applied' &&
          value.draft.operationId === entry.operation.body.operationId
          ? value.result
          : undefined
        : value.updateResult;
    if (result) entry.operation.result = result;
  }
  reviews.set(key, entry);
  if (entry.operation?.result || (!entry.local && !entry.operation)) entry.closed = false;
  if (entry.operation?.result) await finishDraftReview(ref, entry);
  if (entry.draft.status === 'pending' && !draftOperationUnknown(entry)) entry.closed = false;
  return entry;
}
async function preserveDraftReview(ref: AgentDraftReference, entry: DraftReview) {
  const operation = draftOperationUnknown(entry) ? entry.operation : undefined;
  await writeAgentDraftRecovery({
    version: 1,
    reference: ref,
    draft: entry.local?.draft ?? entry.draft,
    profile: operation?.profile ?? entry.local?.profile ?? entry.draft.profiles[0],
    operation,
  });
}
export async function rememberDraftEdit(
  ref: AgentDraftReference,
  entry: DraftReview,
  profile: AgentProfile
) {
  if (entry.closed || draftOperationUnknown(entry) || entry.draft.status !== 'pending') return;
  if (
    (!entry.local || entry.localPreserved) &&
    JSON.stringify(entry.local?.profile ?? entry.draft.profiles[0]) === JSON.stringify(profile)
  )
    return;
  if (entry.operation?.result) entry.operation = undefined;
  entry.local = {
    draft: entry.local?.draft ?? structuredClone(entry.draft),
    profile: structuredClone(profile),
  };
  entry.localPreserved = false;
  const sequence = (entry.localSequence = (entry.localSequence ?? 0) + 1);
  await preserveDraftReview(ref, entry);
  if (entry.localSequence === sequence) entry.localPreserved = true;
}
async function finishDraftReview(ref: AgentDraftReference, entry: DraftReview) {
  entry.closed = true;
  try {
    await clearAgentDraftRecovery(ref);
    entry.local = undefined;
    entry.cleanupFailed = false;
  } catch {
    // The Host result remains confirmed even when local cleanup is unavailable.
    entry.cleanupFailed = true;
  }
}
export function cancelDraftReview(ref: AgentDraftReference, entry: DraftReview): Promise<void> {
  if (entry.closing) return entry.closing;
  const closing = (async () => {
    if (entry.inflight) await entry.inflight.catch(() => undefined);
    if (draftOperationUnknown(entry)) return;
    entry.closed = true;
    try {
      await clearAgentDraftRecovery(ref);
      entry.local = undefined;
      reviews.delete(draftReferenceKey(ref));
    } catch (cause) {
      entry.closed = false;
      throw cause;
    }
  })();
  entry.closing = closing;
  void closing.then(
    () => {
      entry.closing = undefined;
    },
    () => {
      entry.closing = undefined;
    }
  );
  return closing;
}
const publicFields = ['name', 'description', 'avatar', 'prompt', 'skills', 'disabledSkills', 'inference', 'tags'] as const;
export function draftChanges(before: AgentProfile, after: AgentProfile) {
  const changes = Object.fromEntries(
    publicFields
      .filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]))
      .map((key) => [
        key,
        after[key] === undefined ? (key === 'inference' ? null : key === 'description' ? '' : []) : after[key],
      ])
  );
  if (after.capabilityModes?.mcpServers === 'selected' &&
      (before.capabilityModes?.mcpServers !== 'selected' ||
       JSON.stringify(before.mcpServers) !== JSON.stringify(after.mcpServers))) {
    changes.mcpSelection = after.mcpServers;
  }
  return changes;
}
export function draftOperationUnknown(entry?: DraftReview) {
  return Boolean(entry?.operation && !entry.operation.result);
}
export async function submitDraftReview(
  ref: AgentDraftReference,
  entry: DraftReview,
  action: Operation['action'],
  profile: AgentProfile
): Promise<Operation> {
  // A terminal candidate is authoritative even when our own receipt is absent.
  // Keep the frozen command for inspection, without replaying or replacing it.
  if (entry.draft.status !== 'pending') throw new DraftReviewError('unavailable');
  if (entry.inflight) return entry.inflight;
  const retryingUnknown = draftOperationUnknown(entry);
  if (!entry.operation || entry.operation.result) {
    if (entry.draft.teams.length || entry.draft.profiles.length !== 1)
      throw new DraftReviewError('unavailable');
    const base = entry.local?.draft ?? entry.draft;
    if (base.revision !== entry.draft.revision) throw new DraftReviewError('unavailable');
    const body = {
      id: ref.id,
      source: ref.source,
      expectedRevision: base.revision,
      operationId: crypto.randomUUID(),
      ...(action === 'apply-draft'
        ? { profiles: [structuredClone(profile)], teams: [] }
        : { changes: draftChanges(base.profiles[0], profile) }),
    };
    entry.operation = { action, body, profile: structuredClone(profile) };
  }
  const operation = entry.operation;
  reviews.set(draftReferenceKey(ref), entry);
  const pending = (async () => {
    try {
      try {
        await preserveDraftReview(ref, entry);
      } catch {
        if (!retryingUnknown) entry.operation = undefined;
        throw new DraftReviewError('recovery');
      }
      operation.result = await teamRequest<AgentDraftSaveResult | AgentDraftUpdateReceipt>(
        operation.action,
        operation.body
      );
      await finishDraftReview(ref, entry);
      return operation;
    } catch (cause) {
      const rejected =
        cause && typeof cause === 'object' && 'code' in cause && cause.code === -32602;
      if (
        rejected ||
        (!retryingUnknown &&
          cause instanceof AcpTransportError &&
          cause.dispatchState === 'not_sent')
      ) {
        entry.operation = undefined;
        entry.local = {
          draft: entry.local?.draft ?? structuredClone(entry.draft),
          profile: operation.profile,
        };
        entry.localPreserved = false;
        try {
          await preserveDraftReview(ref, entry);
          entry.localPreserved = true;
        } catch {
          entry.operation = operation;
          throw new DraftReviewError('recovery');
        }
      }
      if (rejected) {
        let latest: AgentConfigurationDraft | undefined;
        try {
          const value = await teamRequest<DraftQuery>('draft', { id: ref.id, source: ref.source });
          assertDraftSource(ref, value.draft);
          latest = value.draft;
        } catch {
          // A failed status check cannot replace the original rejection.
        }
        // Explain a confirmed conflict without rebasing the user's unsaved edits.
        if (latest && (latest.revision !== entry.draft.revision || latest.status !== 'pending'))
          throw new DraftReviewError('unavailable');
      }
      throw cause;
    } finally {
      entry.inflight = undefined;
    }
  })();
  entry.inflight = pending;
  return pending;
}

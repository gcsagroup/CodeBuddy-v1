import { beforeEach, expect, it, vi } from 'vitest';
import { mockAgentRecoveryStorage } from '../../test/agentRecoveryStorage';
import type { AgentDraftReference, AgentProfile } from './agentApi';
import { draftChanges, draftOperationUnknown, readDraftReview, submitDraftReview } from './agentDraftReview';

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('./agentApi', () => ({ teamRequest: request }));
beforeEach(() => { mockAgentRecoveryStorage(); });
const profile: AgentProfile = {
  name: 'Window A edits',
  avatar: 'app-logo',
  prompt: 'Review code.',
  skills: [],
  tools: [],
  mcpServers: [],
};

it('distinguishes clearing inherited MCP services from leaving them unchanged', () => {
  const selected = { ...profile, capabilityModes: { mcpServers: 'selected' as const } };
  expect(draftChanges(profile, selected)).toEqual({ mcpSelection: [] });
  expect(draftChanges(selected, selected)).toEqual({});
  expect(draftChanges(selected, { ...selected, mcpServers: ['charts'] })).toEqual({ mcpSelection: ['charts'] });
});

it('explains a confirmed revision conflict without rebasing or discarding the local edit', async () => {
  const ref: AgentDraftReference = { id: 'revision-conflict', source: { sessionId: 'root-conflict', callId: 'create-conflict' } };
  const draft = { id: ref.id, revision: 1, status: 'pending', sessionId: ref.source.sessionId,
    origin: { callId: ref.source.callId }, profiles: [profile], teams: [] };
  request.mockResolvedValueOnce({ draft });
  const entry = await readDraftReview(ref);
  const edit = { ...profile, name: 'Keep my unsaved name' };
  request.mockImplementation(async (action: string) => {
    if (action === 'draft') return { draft: { ...draft, revision: 2, profiles: [{ ...profile, name: 'Other window' }] } };
    throw Object.assign(Error('opaque server rejection'), { code: -32602 });
  });
  await expect(submitDraftReview(ref, entry, 'apply-draft', edit)).rejects.toMatchObject({ reason: 'unavailable' });
  expect(entry.draft.revision).toBe(1);
  expect(entry.draft.profiles[0]).toEqual(profile);
  expect(edit.name).toBe('Keep my unsaved name');
  expect(entry.operation).toBeUndefined();
  expect(request).toHaveBeenLastCalledWith('draft', { id: ref.id, source: ref.source });
});

it('keeps a same-revision validation error distinct from a revision conflict', async () => {
  const ref: AgentDraftReference = { id: 'validation-error', source: { sessionId: 'root-validation', callId: 'create-validation' } };
  const draft = { id: ref.id, revision: 1, status: 'pending', sessionId: ref.source.sessionId,
    origin: { callId: ref.source.callId }, profiles: [profile], teams: [] };
  request.mockResolvedValueOnce({ draft });
  const entry = await readDraftReview(ref), rejection = Object.assign(Error('unavailable skill reference'), { code: -32602 });
  request.mockImplementation(async (action: string) => {
    if (action === 'draft') return { draft };
    throw rejection;
  });
  await expect(submitDraftReview(ref, entry, 'apply-draft', profile)).rejects.toBe(rejection);
  expect(entry.operation).toBeUndefined();
});

it.each(['applied', 'discarded'] as const)(
  'keeps A unresolved and blocks replay after another window makes the draft %s',
  async (status) => {
    const ref: AgentDraftReference = {
      id: `cross-window-${status}`,
      source: { sessionId: 'root-a', callId: 'native-create' },
    };
    const draft = {
      id: ref.id,
      revision: 1,
      status: 'pending',
      sessionId: ref.source.sessionId,
      origin: { callId: ref.source.callId },
      profiles: [profile],
      teams: [],
    };
    request.mockImplementation(async (action: string) => {
      if (action === 'draft') return { draft };
      throw Error('ACK lost');
    });
    const original = await readDraftReview(ref);
    await expect(submitDraftReview(ref, original, 'apply-draft', profile)).rejects.toThrow(
      'ACK lost'
    );
    const frozen = structuredClone(original.operation);
    request.mockClear();
    request.mockResolvedValue({
      draft: { ...draft, revision: 2, status, operationId: 'other-window-operation' },
      ...(status === 'applied'
        ? {
            result: {
              profiles: [{ ...profile, name: 'Window B saved', id: 'saved-b', revision: 1 }],
              teams: [],
            },
          }
        : {}),
    });
    const reopened = await readDraftReview(ref);
    expect(reopened.draft.status).toBe(status);
    expect(draftOperationUnknown(reopened)).toBe(true);
    expect(reopened.operation).toEqual(frozen);
    expect(request).toHaveBeenCalledWith('draft', {
      id: ref.id,
      source: ref.source,
      operationId: frozen!.body.operationId,
    });
    await expect(submitDraftReview(ref, reopened, 'apply-draft', profile)).rejects.toThrow(
      'unavailable'
    );
    expect(request.mock.calls.map(([action]) => action)).toEqual(['draft']);
    expect(reopened.operation).toEqual(frozen);
  }
);

it('recovers an apply receipt only when the stored operationId matches the frozen command', async () => {
  const ref: AgentDraftReference = {
    id: 'own-operation',
    source: { sessionId: 'root-own', callId: 'native-own' },
  };
  const draft = {
    id: ref.id,
    revision: 1,
    status: 'pending',
    sessionId: ref.source.sessionId,
    origin: { callId: ref.source.callId },
    profiles: [profile],
    teams: [],
  };
  request.mockImplementation(async (action: string) => {
    if (action === 'draft') return { draft };
    throw Error('ACK lost');
  });
  const original = await readDraftReview(ref);
  await expect(submitDraftReview(ref, original, 'apply-draft', profile)).rejects.toThrow(
    'ACK lost'
  );
  const result = { profiles: [{ ...profile, id: 'saved-own', revision: 1 }], teams: [] };
  request.mockResolvedValue({
    draft: {
      ...draft,
      revision: 2,
      status: 'applied',
      operationId: original.operation!.body.operationId,
    },
    result,
  });
  const reopened = await readDraftReview(ref);
  expect(draftOperationUnknown(reopened)).toBe(false);
  expect(reopened.operation?.result).toEqual(result);
});

it('keeps a same-operation missing-receipt anomaly unresolved without inventing another writer or retrying', async () => {
  const ref: AgentDraftReference = {
    id: 'same-operation-missing-receipt',
    source: { sessionId: 'root-anomaly', callId: 'native-anomaly' },
  };
  const draft = {
    id: ref.id,
    revision: 1,
    status: 'pending',
    sessionId: ref.source.sessionId,
    origin: { callId: ref.source.callId },
    profiles: [profile],
    teams: [],
  };
  request.mockImplementation(async (action: string) => {
    if (action === 'draft') return { draft };
    throw Error('ACK lost');
  });
  const original = await readDraftReview(ref);
  await expect(submitDraftReview(ref, original, 'apply-draft', profile)).rejects.toThrow(
    'ACK lost'
  );
  const frozen = structuredClone(original.operation);
  request.mockResolvedValue({
    draft: { ...draft, revision: 2, status: 'applied', operationId: frozen!.body.operationId },
  });
  const reopened = await readDraftReview(ref);
  expect(draftOperationUnknown(reopened)).toBe(true);
  await expect(submitDraftReview(ref, reopened, 'apply-draft', profile)).rejects.toThrow(
    'unavailable'
  );
  expect(reopened.operation).toEqual(frozen);
});

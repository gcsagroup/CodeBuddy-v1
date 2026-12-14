import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { DraftRequest } from '../../drafts/types';
import type { AgentConfigurationDraft, AgentDraftReference, AgentProfile } from './agentApi';
const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('./agentApi', () => ({ teamRequest: request }));
const reference: AgentDraftReference = {
  id: 'recovery-candidate',
  source: { sessionId: 'recovery-chat', callId: 'native-create' },
};
const profile: AgentProfile = {
  id: 'recovery-profile',
  revision: 0,
  name: 'Original',
  avatar: 'app-logo',
  prompt: 'Read the actual code.',
  skills: [],
  tools: [],
  mcpServers: [],
};
const draft: AgentConfigurationDraft = {
  id: reference.id,
  revision: 1,
  status: 'pending',
  createdAt: '2026-12-11',
  sessionId: reference.source.sessionId,
  origin: { callId: reference.source.callId },
  profiles: [profile],
  teams: [],
};
const edited = { ...profile, name: 'Keep this manual edit' };
const records = new Map<string, string>();
let previousStorage: typeof window.electron.newTaskDraft;
beforeEach(() => {
  vi.resetModules();
  request.mockReset();
  records.clear();
  previousStorage = window.electron.newTaskDraft;
  window.electron.newTaskDraft = vi.fn(async (input: DraftRequest) => {
    if (!input.key) return {};
    if (input.action === 'read') return { [input.key]: { text: records.get(input.key) } };
    records.set(input.key, input.action === 'clear' ? '' : (input.patch.text ?? ''));
    return {};
  });
});
afterEach(() => {
  window.electron.newTaskDraft = previousStorage;
});
const reloadRendererModule = async () => {
  vi.resetModules();
  return import('./agentDraftReview');
};

it('restores a new manual edit after an earlier update was already confirmed', async () => {
  let updated = false;
  request.mockImplementation(async (action) => {
    if (action === 'draft')
      return { draft: updated ? { ...draft, revision: 2, profiles: [edited] } : draft };
    updated = true;
    return {
      candidateId: draft.id,
      revision: 2,
      status: 'pending',
      source: reference.source,
      changedFields: ['name'],
    };
  });
  const first = await reloadRendererModule(),
    entry = await first.readDraftReview(reference);
  await first.submitDraftReview(reference, entry, 'update-draft', edited);
  const reopened = await first.readDraftReview(reference);
  await first.rememberDraftEdit(reference, reopened, { ...edited, name: 'A new unsaved edit' });
  expect((await first.readDraftReview(reference)).local?.profile.name).toBe('A new unsaved edit');
  const fresh = await reloadRendererModule(),
    restored = await fresh.readDraftReview(reference);
  expect(restored.local?.profile.name).toBe('A new unsaved edit');
  expect(fresh.draftOperationUnknown(restored)).toBe(false);
});
it.each(['rejected', 'not_sent'] as const)(
  'does not resurrect a known unexecuted operation after restart (%s)',
  async (failure) => {
    const module = await reloadRendererModule();
    const { AcpTransportError } = await import('../../acp/createWebSocketStream');
    request.mockImplementation(async (action) => {
      if (action === 'draft') return { draft };
      throw failure === 'rejected'
        ? Object.assign(Error('Confirmed refusal'), { code: -32602 })
        : new AcpTransportError('Offline before dispatch', 'not_sent');
    });
    const entry = await module.readDraftReview(reference);
    await expect(
      module.submitDraftReview(reference, entry, 'apply-draft', edited)
    ).rejects.toThrow();
    const fresh = await reloadRendererModule(),
      restored = await fresh.readDraftReview(reference);
    expect(fresh.draftOperationUnknown(restored)).toBe(false);
    expect(restored.local?.profile).toEqual(edited);
  }
);
it('waits for cancellation cleanup before another read can reopen the same recovery bucket', async () => {
  request.mockResolvedValue({ draft });
  const module = await reloadRendererModule(),
    entry = await module.readDraftReview(reference);
  await module.rememberDraftEdit(reference, entry, edited);
  const storage = window.electron.newTaskDraft;
  let release!: () => void;
  const clearing = new Promise<void>((resolve) => {
    release = resolve;
  });
  window.electron.newTaskDraft = vi.fn(async (input) => {
    if (input.action === 'clear') await clearing;
    return storage(input);
  });
  const cancel = module.cancelDraftReview(reference, entry);
  let readFinished = false;
  const reopen = module.readDraftReview(reference).then((value) => {
    readFinished = true;
    return value;
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(readFinished).toBe(false);
  release();
  await cancel;
  expect((await reopen).local).toBeUndefined();
});
it('coalesces overlapping first reads so a late load cannot hide a persisted edit', async () => {
  let release!: () => void,
    reads = 0;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  request.mockImplementation(async () => {
    reads++;
    await gate;
    return { draft };
  });
  const module = await reloadRendererModule();
  const first = module.readDraftReview(reference),
    second = module.readDraftReview(reference);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(reads).toBe(1);
  release();
  const entries = await Promise.all([first, second]);
  await module.rememberDraftEdit(reference, entries[1], edited);
  expect((await module.readDraftReview(reference)).local?.profile).toEqual(edited);
});
it.each(['disk', 'not_sent'] as const)(
  'keeps the original uncertain command frozen when a retry fails before dispatch (%s)',
  async (failure) => {
    const module = await reloadRendererModule();
    const { AcpTransportError } = await import('../../acp/createWebSocketStream');
    request.mockImplementation(async (action) => {
      if (action === 'draft') return { draft };
      throw new AcpTransportError('Reply lost', 'unknown');
    });
    const entry = await module.readDraftReview(reference);
    await expect(
      module.submitDraftReview(reference, entry, 'apply-draft', edited)
    ).rejects.toThrow();
    const originalId = entry.operation!.body.operationId;
    if (failure === 'disk') {
      window.electron.newTaskDraft = vi.fn(async () => {
        throw Error('Disk unavailable');
      });
    } else {
      request.mockImplementation(async (action) => {
        if (action === 'draft') return { draft };
        throw new AcpTransportError('Offline on retry', 'not_sent');
      });
    }
    await expect(
      module.submitDraftReview(reference, entry, 'apply-draft', edited)
    ).rejects.toThrow();
    expect(module.draftOperationUnknown(entry)).toBe(true);
    expect(entry.operation?.body.operationId).toBe(originalId);
  }
);

it('restores an uncertain frozen command after a renderer restart and retries its original content', async () => {
  request.mockImplementation(async (action) => {
    if (action === 'draft') return { draft };
    throw Error('Socket closed before reply');
  });
  const first = await reloadRendererModule(),
    entry = await first.readDraftReview(reference);
  await expect(first.submitDraftReview(reference, entry, 'apply-draft', edited)).rejects.toThrow();
  const originalId = entry.operation!.body.operationId;
  const fresh = await reloadRendererModule(),
    restored = await fresh.readDraftReview(reference);
  expect(fresh.draftOperationUnknown(restored)).toBe(true);
  expect(restored.operation?.body.operationId).toBe(originalId);
  expect(restored.operation?.profile).toEqual(edited);
  request.mockImplementation(async (action, body) =>
    action === 'draft'
      ? { draft }
      : { profiles: body.profiles.map((p: AgentProfile) => ({ ...p, revision: 1 })), teams: [] }
  );
  const confirmed = await fresh.submitDraftReview(reference, restored, 'apply-draft', {
    ...edited,
    name: 'Do not silently replace the frozen content',
  });
  expect(confirmed.result).toMatchObject({ profiles: [{ name: edited.name }] });
  expect(confirmed.body.operationId).toBe(originalId);
});

it('does not send a save whose frozen recovery record failed to reach the disk writer', async () => {
  let writes = 0;
  request.mockImplementation(async (action) => {
    if (action === 'draft') return { draft };
    writes++;
    return { profiles: [edited], teams: [] };
  });
  const module = await reloadRendererModule(),
    entry = await module.readDraftReview(reference);
  window.electron.newTaskDraft = vi.fn(async (input) => {
    if (input.action === 'update') throw Error('Disk full');
    return {};
  });
  await expect(
    module.submitDraftReview(reference, entry, 'apply-draft', edited)
  ).rejects.toMatchObject({ reason: 'recovery' });
  expect(writes).toBe(0);
  expect(module.draftOperationUnknown(entry)).toBe(false);
});

it('keeps a confirmed Host save successful when local cleanup fails and recovers its own receipt after restart', async () => {
  let applied = false,
    operationId: unknown,
    writes = 0;
  const result = { profiles: [{ ...edited, revision: 1 }], teams: [] };
  request.mockImplementation(async (action, body) => {
    if (action === 'draft')
      return {
        draft: applied ? { ...draft, status: 'applied', revision: 2, operationId } : draft,
        ...(applied ? { result } : {}),
      };
    writes++;
    applied = true;
    operationId = body.operationId;
    return result;
  });
  const storage = window.electron.newTaskDraft;
  window.electron.newTaskDraft = vi.fn(async (input) => {
    if (input.action === 'clear') throw Error('Cleanup temporarily unavailable');
    return storage(input);
  });
  const first = await reloadRendererModule(),
    entry = await first.readDraftReview(reference);
  await expect(
    first.submitDraftReview(reference, entry, 'apply-draft', edited)
  ).resolves.toMatchObject({ result });
  const fresh = await reloadRendererModule(),
    restored = await fresh.readDraftReview(reference);
  expect(restored.operation?.body.operationId).toBe(operationId);
  expect(restored.operation?.result).toEqual(result);
  expect(fresh.draftOperationUnknown(restored)).toBe(false);
  await expect(
    fresh.submitDraftReview(reference, restored, 'apply-draft', edited)
  ).rejects.toMatchObject({ reason: 'unavailable' });
  expect(writes).toBe(1);
});

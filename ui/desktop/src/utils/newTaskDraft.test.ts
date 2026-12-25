import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DraftSnapshot } from '../drafts/types';
import {
  initializeNewTaskDrafts,
  readNewTaskDraft,
  readReviewDraft,
  updateReviewDraft,
  updateNewTaskDraft,
  clearNewTaskDraft,
  getDraftRevision,
  hasDraftStorageError,
  loadSessionDraft,
  retainSessionDraft,
  waitForDraftTextPersistence,
} from './newTaskDraft';

describe('draft persistence boundary', () => {
  afterEach(() => {
    delete (window.electron as Partial<typeof window.electron>).newTaskDraft;
  });
  it('hydrates before use, restores attachments, and sends only changed fields', async () => {
    window.electron.newTaskDraft = vi.fn().mockResolvedValue({
      codepro: {
        text: 'saved',
        images: [{ id: 'image', dataUrl: 'data:image/png;base64,YQ==', isLoading: false }],
        files: [],
      },
    });
    await initializeNewTaskDrafts();
    expect(readNewTaskDraft('codepro').images).toHaveLength(1);
    updateNewTaskDraft('codepro', { text: 'edited' });
    updateNewTaskDraft('codepro', { text: 'edited' });
    expect(window.electron.newTaskDraft).toHaveBeenCalledTimes(2);
    expect(window.electron.newTaskDraft).toHaveBeenLastCalledWith({
      action: 'update',
      key: 'codepro',
      patch: { text: 'edited' },
    });
    clearNewTaskDraft('codepro');
    expect(readNewTaskDraft('codepro')).toEqual({});
  });
  it('does not overwrite a corrupt draft after restore failure', async () => {
    window.electron.newTaskDraft = vi.fn().mockRejectedValue(new Error('corrupt'));
    await initializeNewTaskDrafts();
    updateNewTaskDraft('codepro', { text: 'new' });
    expect(window.electron.newTaskDraft).toHaveBeenCalledTimes(1);
    expect(hasDraftStorageError()).toBe(true);
    window.electron.newTaskDraft = vi.fn().mockResolvedValue({});
    await initializeNewTaskDrafts();
  });
  it('confirms a route text only after its own write acknowledgement and keeps failures recoverable', async () => {
    window.electron.newTaskDraft = vi.fn().mockResolvedValue({});
    await initializeNewTaskDrafts();
    let finish!: (value: DraftSnapshot) => void;
    vi.mocked(window.electron.newTaskDraft).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    updateNewTaskDraft('codepro', { text: 'delivered text' });
    const confirmed = vi.fn();
    const pending = waitForDraftTextPersistence('codepro').then(confirmed);
    await Promise.resolve();
    expect(confirmed).not.toHaveBeenCalled();
    finish({}); await pending;
    expect(confirmed).toHaveBeenCalledWith(true);
    vi.mocked(window.electron.newTaskDraft).mockRejectedValueOnce(new Error('disk failure'));
    updateNewTaskDraft('codepro', { text: 'not saved yet' });
    expect(await waitForDraftTextPersistence('codepro')).toBe(false);
    expect(readNewTaskDraft('codepro').text).toBe('not saved yet');
    updateNewTaskDraft('codepro', { text: 'retry saved' });
    expect(await waitForDraftTextPersistence('codepro')).toBe(true);
    delete (window.electron as Partial<typeof window.electron>).newTaskDraft;
    expect(await waitForDraftTextPersistence('codepro')).toBe(false);
  });
  it('does not reuse a confirmed receipt after a text edit without IPC', async () => {
    window.electron.newTaskDraft = vi.fn().mockResolvedValue({});
    await initializeNewTaskDrafts();
    updateNewTaskDraft('codepro', { text: 'confirmed before disconnect' });
    expect(await waitForDraftTextPersistence('codepro')).toBe(true);
    delete (window.electron as Partial<typeof window.electron>).newTaskDraft;
    updateNewTaskDraft('codepro', { text: 'unsent while disconnected' });
    window.electron.newTaskDraft = vi.fn().mockResolvedValue({});
    expect(await waitForDraftTextPersistence('codepro')).toBe(false);
    expect(readNewTaskDraft('codepro').text).toBe('unsent while disconnected');
  });
  it('does not hide an attachment save error when a later text save succeeds', async () => {
    window.electron.newTaskDraft = vi.fn().mockResolvedValue({});
    await initializeNewTaskDrafts();
    vi.mocked(window.electron.newTaskDraft).mockRejectedValueOnce(new Error('disk'));
    updateNewTaskDraft('codepro', { files: [] });
    await Promise.resolve();
    updateNewTaskDraft('codepro', { text: 'still typing' });
    await Promise.resolve();
    expect(hasDraftStorageError()).toBe(true);
    updateNewTaskDraft('codepro', { files: [] });
    await Promise.resolve();
    expect(hasDraftStorageError()).toBe(false);
  });

  it('keeps edits if draft storage is unavailable and still releases clean restored drafts', async () => {
    const noIpc = 'session:temporary-without-ipc';
    const release = retainSessionDraft(noIpc);
    updateNewTaskDraft(noIpc, { text: 'unsaved local text' });
    release();
    const noStore = 'session:temporary-after-restore-failure';
    window.electron.newTaskDraft = async request => {
      if (request.action !== 'read' || !request.key) throw new Error('storage unavailable');
      return { [request.key]: { text: request.key } };
    };
    await initializeNewTaskDrafts();
    const releaseSecond = retainSessionDraft(noStore);
    updateNewTaskDraft(noStore, { text: 'unsaved text after restore failure' });
    releaseSecond();
    try {
      for (let i = 0; i < 16; i++) await loadSessionDraft(`session:readable-draft-${i}`);
      expect(readNewTaskDraft('session:readable-draft-0')).toEqual({});
      expect(readNewTaskDraft(noIpc).text).toBe('unsaved local text');
      expect(readNewTaskDraft(noStore).text).toBe('unsaved text after restore failure');
      window.electron.newTaskDraft = vi.fn().mockResolvedValue({});
      await initializeNewTaskDrafts();
      retainSessionDraft(noStore)();
      for (let i = 0; i < 16; i++) await loadSessionDraft(`session:restored-draft-${i}`);
      expect(readNewTaskDraft(noStore).text).toBe('unsaved text after restore failure');
    } finally {
      window.electron.newTaskDraft = vi.fn().mockResolvedValue({});
      await initializeNewTaskDrafts();
      clearNewTaskDraft(noIpc);
      clearNewTaskDraft(noStore);
    }
  });

  it('releases old drafts, keeps held revisions and unfinished writes, and restores evicted attachments', async () => {
    const pinned = 'session:pending-accept';
    const pending = 'session:pending-save';
    const large = 'session:large-attachment';
    let finishWrite!: () => void;
    const write = new Promise<object>(resolve => { finishWrite = () => resolve({}); });
    const dataUrl = 'data:image/png;base64,' + 'A'.repeat(5 * 1024 * 1024);
    window.electron.newTaskDraft = async request => {
      if (request.action === 'update' && request.key === pending) return write;
      if (request.action !== 'read' || !request.key) return {};
      return { [request.key]: { text: request.key, ...(request.key === large
        ? { images: [{ id: 'image', dataUrl, isLoading: false }] }
        : {}) } };
    };
    await initializeNewTaskDrafts();
    const release = retainSessionDraft(pinned);
    try {
      await loadSessionDraft(pinned);
      updateNewTaskDraft(pinned, { text: 'keep this revision' });
      const revision = getDraftRevision(pinned);
      updateNewTaskDraft(pending, { text: 'save in progress' });
      const old = 'session:closed-first';
      await loadSessionDraft(old);
      const review = { sessionId: old, id: 'pending' };
      updateReviewDraft(review, '保留审阅意见');
      for (let i = 0; i < 24; i++) await loadSessionDraft(`session:idle-${i}`);
      expect(readNewTaskDraft(old)).toEqual({});
      expect(readNewTaskDraft('session:idle-23').text).toBe('session:idle-23');
      expect(readNewTaskDraft(pending).text).toBe('save in progress');
      expect(getDraftRevision(pinned)).toBe(revision);
      const closeLarge = retainSessionDraft(large);
      await loadSessionDraft(large);
      expect(readNewTaskDraft(large).images?.[0].dataUrl).toBe(dataUrl);
      closeLarge();
      expect(readNewTaskDraft(large)).toEqual({});
      expect(readReviewDraft(review)).toBe('保留审阅意见');
      expect(readNewTaskDraft('session:idle-23').text).toBe('session:idle-23');
      const reopen = retainSessionDraft(large);
      await loadSessionDraft(large);
      expect(readNewTaskDraft(large).images?.[0].dataUrl).toBe(dataUrl);
      reopen();
      expect(readNewTaskDraft(pinned).text).toBe('keep this revision');
    } finally {
      finishWrite();
      await write;
      release();
    }
  });
  it.each(['update', 'clear'] as const)('does not confirm a superseded text receipt when a newer %s is pending', async (action) => {
    window.electron.newTaskDraft = vi.fn().mockResolvedValue({});
    await initializeNewTaskDrafts();
    let finishFirst!: (value: DraftSnapshot) => void;
    let finishLatest!: (value: DraftSnapshot) => void;
    vi.mocked(window.electron.newTaskDraft)
      .mockImplementationOnce(() => new Promise(resolve => { finishFirst = resolve; }))
      .mockImplementationOnce(() => new Promise(resolve => { finishLatest = resolve; }));
    updateNewTaskDraft('codepro', { text: 'first' });
    const first = waitForDraftTextPersistence('codepro');
    if (action === 'clear') clearNewTaskDraft('codepro');
    else updateNewTaskDraft('codepro', { text: 'latest' });
    finishFirst({});
    expect(await first).toBe(false);
    finishLatest({});
    expect(await waitForDraftTextPersistence('codepro')).toBe(true);
  });
  it('invalidates old receipts as soon as restoration starts', async () => {
    window.electron.newTaskDraft = vi.fn().mockResolvedValue({});
    await initializeNewTaskDrafts();
    updateNewTaskDraft('codepro', { text: 'before restore' });
    expect(await waitForDraftTextPersistence('codepro')).toBe(true);
    let finishRestore!: (value: DraftSnapshot) => void;
    vi.mocked(window.electron.newTaskDraft).mockImplementationOnce(() => new Promise(resolve => { finishRestore = resolve; }));
    const restore = initializeNewTaskDrafts();
    expect(await waitForDraftTextPersistence('codepro')).toBe(false);
    finishRestore({ codepro: { text: 'restored' } }); await restore;
    expect(await waitForDraftTextPersistence('codepro')).toBe(false);
  });
});

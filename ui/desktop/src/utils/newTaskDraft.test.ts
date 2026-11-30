import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DraftSnapshot } from '../drafts/types';
import {
  initializeNewTaskDrafts,
  readNewTaskDraft,
  updateNewTaskDraft,
  clearNewTaskDraft,
  hasDraftStorageError,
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

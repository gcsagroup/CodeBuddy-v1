import { useEffect, useState, useSyncExternalStore } from 'react';
import { z } from 'zod';
import type { GitStatus } from '../acp/git';
import { projectPathIdentity } from '../utils/projectSessions';
import {
  hasDraftTextError, isSessionDraftLoaded, loadSessionDraft, readNewTaskDraft,
  retainSessionDraft, subscribeDraftStorage, updateNewTaskDraft,
} from '../utils/newTaskDraft';

const commitDraft = z.object({ head: z.string().optional(), text: z.string() });

export function useCommitDraft(sessionId: string, status?: GitStatus, head?: string) {
  // A different HEAD on the same branch is recoverable, not a new draft slot.
  const key = sessionId && status?.repositoryRoot && status.branch && !status.detached
    ? `git-commit:${JSON.stringify([sessionId, projectPathIdentity(status.repositoryRoot), status.branch])}` as const
    : undefined;
  const [checking, setChecking] = useState(false);
  const [failed, setFailed] = useState<string>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!key) return;
    const release = retainSessionDraft(key);
    let active = true;
    setFailed(undefined);
    const reload = async () => {
      setChecking(true);
      try {
        await loadSessionDraft(key);
        if (active) setFailed(undefined);
      } catch {
        if (active) setFailed(key);
      } finally {
        if (active) setChecking(false);
      }
    };
    reload();
    window.addEventListener('focus', reload);
    return () => {
      active = false;
      window.removeEventListener('focus', reload);
      release();
    };
  }, [key, retry]);

  const raw = useSyncExternalStore(subscribeDraftStorage, () =>
    key && !isSessionDraftLoaded(key)
      ? undefined : (key && readNewTaskDraft(key).text) ?? '');
  const unsaved = useSyncExternalStore(subscribeDraftStorage, () => !!key && hasDraftTextError(key));
  let saved;
  try {
    if (raw) saved = commitDraft.parse(JSON.parse(raw));
  } catch {
    // A malformed entry must never populate the commit box.
  }
  const corrupt = !!raw && !saved;
  const unreadable = !!key && (failed === key || corrupt);
  const recoverable = saved && saved.head !== head ? saved.text : '';
  const editMessage = (text: string) => {
    if (!key || raw === undefined || (recoverable && text && text !== recoverable)) return;
    const value = text ? JSON.stringify({ head, text }) : '';
    updateNewTaskDraft(key, { text: value }, raw);
  };
  return {
    message: saved && saved.head === head ? saved.text : '',
    recoverable,
    loading: checking || raw === undefined,
    unreadable,
    corrupt,
    unsaved,
    retry: () => setRetry(n => n + 1),
    editMessage,
    committed: () => editMessage(''),
  };
}

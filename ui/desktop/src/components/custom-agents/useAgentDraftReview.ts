import { useEffect, useRef, useState } from 'react';
import { AppEvents } from '../../constants/events';
import {
  DraftReviewError,
  cancelDraftReview,
  draftChanges,
  draftOperationUnknown,
  draftReferenceKey,
  readDraftReview,
  rememberDraftEdit,
  submitDraftReview,
  type DraftReview,
} from './agentDraftReview';
import type { AgentDraftReference, AgentProfile } from './agentApi';
import { useAgentText } from './agentMessages';
import { AgentDraftRecoveryError } from './agentDraftRecoveryStorage';
import { AcpTransportError } from '../../acp/createWebSocketStream';

export function useAgentDraftReview(
  reference: AgentDraftReference | undefined,
  open: (profile: AgentProfile) => void,
  saved: () => void,
  profile?: AgentProfile
) {
  const text = useAgentText();
  const errorMessage = (cause: unknown) =>
    cause instanceof AgentDraftRecoveryError ||
    (cause instanceof DraftReviewError && cause.reason === 'recovery')
      ? text('draftRecoveryFailed')
      : cause instanceof AcpTransportError
        ? text('draftStatusUnavailable')
        : cause instanceof DraftReviewError
          ? text(cause.reason === 'source' ? 'draftSourceMismatch' : 'draftUnavailable')
          : cause instanceof Error
            ? cause.message
            : String(cause);
  const [review, setReview] = useState<DraftReview>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [unknown, setUnknown] = useState(false);
  const [localState, setLocalState] = useState<'saving' | 'saved' | 'error'>();
  const [reload, setReload] = useState(0);
  const localSequence = useRef(0);
  const callbacks = useRef({ open, saved, errorMessage });
  callbacks.current = { open, saved, errorMessage };
  const generation = useRef(0),
    active = useRef<number | undefined>(undefined);
  const key = reference ? draftReferenceKey(reference) : '';
  useEffect(() => {
    const current = ++generation.current;
    setReview(undefined);
    setError('');
    setUnknown(false);
    setLocalState(undefined);
    setBusy(Boolean(reference));
    if (reference)
      void readDraftReview(reference)
        .then((entry) => {
          if (current !== generation.current) return;
          setReview(entry);
          setUnknown(draftOperationUnknown(entry));
          if (
            (entry.draft.status !== 'applied' || draftOperationUnknown(entry)) &&
            (entry.draft.status === 'pending' ||
              draftOperationUnknown(entry) ||
              entry.local ||
              entry.result) &&
            !entry.draft.teams.length &&
            entry.draft.profiles.length === 1
          )
            callbacks.current.open(
              structuredClone(
                entry.operation && !entry.operation.result
                  ? entry.operation.profile
                  : (entry.local?.profile ??
                      (entry.draft.status === 'applied' ? entry.result?.profiles[0] : undefined) ??
                      entry.draft.profiles[0])
              )
            );
        })
        .catch((cause) => {
          if (current === generation.current) setError(callbacks.current.errorMessage(cause));
        })
        .finally(() => {
          if (current === generation.current) setBusy(false);
        });
    return () => {
      generation.current = current + 1;
    };
    // The stable source key owns this request, not callback/form changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, reload]);
  useEffect(() => {
    if (
      !reference ||
      !review ||
      !profile ||
      review.draft.status !== 'pending' ||
      profile.id !== review.draft.profiles[0]?.id ||
      draftOperationUnknown(review) ||
      review.closed
    )
      return;
    const current = generation.current,
      sequence = ++localSequence.current;
    setLocalState('saving');
    void rememberDraftEdit(reference, review, profile).then(
      () => {
        if (current === generation.current && sequence === localSequence.current)
          setLocalState(review.local ? 'saved' : undefined);
      },
      () => {
        if (current === generation.current && sequence === localSequence.current)
          setLocalState('error');
      }
    );
    // The candidate and current form own these writes, not callback identities.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, review, profile]);
  async function cancel() {
    if (!reference || !review) return true;
    const current = generation.current;
    setBusy(true);
    try {
      await cancelDraftReview(reference, review);
      return current === generation.current;
    } catch (cause) {
      if (current === generation.current) setError(callbacks.current.errorMessage(cause));
      return false;
    } finally {
      if (current === generation.current) setBusy(false);
    }
  }
  async function submit(
    action: 'apply-draft' | 'update-draft',
    profile: AgentProfile
  ): Promise<'apply-draft' | 'update-draft' | undefined> {
    if (
      !reference ||
      !review ||
      review.draft.status !== 'pending' ||
      active.current === generation.current
    )
      return undefined;
    const current = generation.current;
    active.current = current;
    setBusy(true);
    setError('');
    try {
      if (
        action === 'update-draft' &&
        !draftOperationUnknown(review) &&
        !Object.keys(draftChanges(review.draft.profiles[0], profile)).length
      )
        return 'update-draft';
      const result = await submitDraftReview(reference, review, action, profile);
      if (result.action === 'apply-draft') {
        window.dispatchEvent(new Event(AppEvents.AGENT_PROFILES_CHANGED));
      }
      if (current !== generation.current) return undefined;
      if (result.action === 'apply-draft') callbacks.current.saved();
      setUnknown(false);
      if (result.action === 'apply-draft')
        setReview({ ...review, draft: { ...review.draft, status: 'applied' } });
      return result.action;
    } catch (cause) {
      if (current === generation.current) {
        setUnknown(draftOperationUnknown(review));
        setError(callbacks.current.errorMessage(cause));
      }
      return undefined;
    } finally {
      if (active.current === current) active.current = undefined;
      if (current === generation.current) setBusy(false);
    }
  }
  const terminalUnknown = unknown && Boolean(review && review.draft.status !== 'pending');
  const readOnly = unknown || Boolean(review && review.draft.status !== 'pending');
  return {
    review,
    busy,
    error,
    unknown,
    terminalUnknown,
    readOnly,
    localState,
    submit,
    cancel,
    refresh: () => setReload((value) => value + 1),
  };
}

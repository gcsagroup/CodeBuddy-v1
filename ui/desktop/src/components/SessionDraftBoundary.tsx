import { useEffect, useState, type ReactNode } from 'react';
import { useIntl } from '../i18n';
import { ChatInputCard } from './ChatInputCard';
import { isSessionDraftLoaded, loadSessionDraft, retainSessionDraft } from '../utils/newTaskDraft';

export function SessionDraftBoundary({ draftKey, children, onStop, reviewing }: {
  draftKey: `session:${string}`;
  children: ReactNode;
  reviewing?: boolean;
  onStop?: () => void;
}) {
  const intl = useIntl();
  const [state, setState] = useState<'loading' | 'ready' | 'error'>(() =>
    isSessionDraftLoaded(draftKey) ? 'ready' : 'loading');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    const release = retainSessionDraft(draftKey);
    if (isSessionDraftLoaded(draftKey)) {
      setState('ready');
      return release;
    }
    setState('loading');
    void loadSessionDraft(draftKey).then(
      () => { if (active) setState('ready'); },
      () => { if (active) setState('error'); },
    );
    return () => { active = false; release(); };
  }, [draftKey, attempt]);
  if (state === 'ready') return children;
  if (reviewing) return null;
  // Match the empty composer (one input line and its toolbar) and reserve the
  // stats row with padding so it cannot collapse with the parent margin.
  return <div className="pb-8">
    <ChatInputCard role="status" className="shell-composer flex items-center text-sm text-text-muted">
      <div className="flex min-h-[calc(max(38px,2.375rem)+2.75rem)] items-center">
        {state === 'loading'
          ? <span className="sr-only">{intl.formatMessage({ id: 'sessionDraft.restoring', defaultMessage: 'Restoring draft…' })}</span>
          : intl.formatMessage({ id: 'sessionDraft.restoreFailed', defaultMessage: 'Draft could not be restored. Retry before editing to protect the saved content.' })}
        {state === 'error' && <button className="ml-3 underline" onClick={() => setAttempt(value => value + 1)}>
          {intl.formatMessage({ id: 'sessionDraft.retry', defaultMessage: 'Retry' })}
        </button>}
        {onStop && <button className="ml-3 underline" onClick={onStop}>
          {intl.formatMessage({ id: 'sessionDraft.stop', defaultMessage: 'Stop' })}
        </button>}
      </div>
    </ChatInputCard>
  </div>;
}

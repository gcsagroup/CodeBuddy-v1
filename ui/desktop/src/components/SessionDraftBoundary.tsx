import { useEffect, useState, type ReactNode } from 'react';
import { useIntl } from '../i18n';
import { loadSessionDraft, retainSessionDraft } from '../utils/newTaskDraft';

export function SessionDraftBoundary({ draftKey, children, onStop }: {
  draftKey: `session:${string}`;
  children: ReactNode;
  onStop?: () => void;
}) {
  const intl = useIntl();
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    const release = retainSessionDraft(draftKey);
    setState('loading');
    void loadSessionDraft(draftKey).then(
      () => { if (active) setState('ready'); },
      () => { if (active) setState('error'); },
    );
    return () => { active = false; release(); };
  }, [draftKey, attempt]);
  if (state === 'ready') return children;
  return <div role="status" className="rounded-xl border p-4 text-sm text-text-muted">
    {state === 'loading'
      ? intl.formatMessage({ id: 'sessionDraft.restoring', defaultMessage: 'Restoring draft…' })
      : intl.formatMessage({ id: 'sessionDraft.restoreFailed', defaultMessage: 'Draft could not be restored. Retry before editing to protect the saved content.' })}
    {state === 'error' && <button className="ml-3 underline" onClick={() => setAttempt(value => value + 1)}>
      {intl.formatMessage({ id: 'sessionDraft.retry', defaultMessage: 'Retry' })}
    </button>}
    {onStop && <button className="ml-3 underline" onClick={onStop}>
      {intl.formatMessage({ id: 'sessionDraft.stop', defaultMessage: 'Stop' })}
    </button>}
  </div>;
}

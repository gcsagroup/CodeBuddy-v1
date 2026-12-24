import { useEffect, useRef } from 'react';
import { useIntl } from '../../i18n';
import { setNextChatAgent, type NextChatAgent } from '../../utils/nextChatAgent';

export interface PendingSelection {
  choice: NextChatAgent;
  name: string;
  example?: string;
}

// The host allowed a separate task. Keep this choice local until the user confirms.
export function NewTaskOffer({
  selection,
  busy,
  onStart,
}: {
  selection: PendingSelection;
  busy: boolean;
  onStart: (example?: string) => void;
}) {
  const intl = useIntl();
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!busy) button.current?.focus();
  }, [busy, selection]);
  return (
    <div className="mb-3 space-y-2 rounded-lg border border-border-primary p-3 text-sm">
      <p role="alert" className="[overflow-wrap:anywhere]">
        {intl.formatMessage({ id: 'newTaskOffer.usingNameRequiresANewTaskThe', defaultMessage: 'Using “{name}” requires a new task. The current conversation keeps its members, messages and reviews.' }, { name: selection.name })}
      </p>
      <button
        type="button"
        ref={button}
        disabled={busy}
        className="text-left font-medium underline focus-visible:outline-2 focus-visible:outline-text-primary"
        onClick={() => {
          setNextChatAgent(selection.choice, selection.name);
          onStart(selection.example);
        }}
      >
        {intl.formatMessage({ id: 'newTaskOffer.startANewTaskWithThisSelection', defaultMessage: 'Start a new task with this selection' })}
      </button>
    </div>
  );
}

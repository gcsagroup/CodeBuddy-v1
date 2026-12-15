import { MessageSquarePlus } from 'lucide-react';
import { useState } from 'react';
import { useIntl } from '../../../i18n';
import { followUpMessages } from '../../followUpMessages';
import { useFollowUpMode, type FollowUpMode } from '../../../hooks/useFollowUpMode';
import { ChatPreferenceSwitch } from './ChatPreferenceSwitch';

export function FollowUpSettings() {
  const intl = useIntl();
  const preference = useFollowUpMode();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const mode = preference.mode;

  async function save(next: FollowUpMode) {
    if (saving || next === mode) return;
    setSaving(true);
    setError(false);
    try {
      // The main process saves first and broadcasts the authoritative value.
      await window.electron.setSetting('followUpMode', next);
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <ChatPreferenceSwitch
        icon={MessageSquarePlus}
        status={preference.ready ? intl.formatMessage(followUpMessages[mode]) : undefined}
        title={intl.formatMessage(followUpMessages.title)}
        description={intl.formatMessage(followUpMessages.description)}
        checked={preference.ready && mode === 'steer'}
        disabled={!preference.ready}
        busy={saving}
        onChange={(checked) => void save(checked ? 'steer' : 'queue')}
      />
      {preference.error && (
        <p role="alert" className="mt-2 text-sm text-red-500">
          {intl.formatMessage(followUpMessages.loadFailed)}{' '}
          <button type="button" className="underline" onClick={preference.reload}>
            {intl.formatMessage(followUpMessages.retry)}
          </button>
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-500">
          {intl.formatMessage(followUpMessages.failed)}
        </p>
      )}
    </>
  );
}

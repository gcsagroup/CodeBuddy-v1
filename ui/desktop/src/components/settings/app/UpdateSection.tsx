import { useEffect, useState } from 'react';
import { Button } from '../../ui/button';
import { defineMessages, useIntl } from '../../../i18n';
import type { UpdateChannel, UpdateState } from '../../../update/types';
import { subscribeProductUpdates } from '../../../update/subscribe';

const messages = defineMessages({
  preferences: { id: 'productUpdate.preferences', defaultMessage: 'Update preferences and diagnostics' },
  notes: { id: 'productUpdate.notes', defaultMessage: 'What’s new' },
  automatic: { id: 'productUpdate.automatic', defaultMessage: 'Automatically check for updates' },
  waiting: { id: 'productUpdate.waiting', defaultMessage: 'Waiting for the automatic update check.' },
  disabled: { id: 'productUpdate.disabled', defaultMessage: 'Automatic checks are off. You can still check manually.' },
  networkBlocked: { id: 'productUpdate.networkBlocked', defaultMessage: 'Network access is not allowed. Use Check for updates to allow access.' },
  lastChecked: { id: 'productUpdate.lastChecked', defaultMessage: 'Last check: {time}' },
  nextCheck: { id: 'productUpdate.nextCheck', defaultMessage: 'Next automatic check: {time}' },
  check: { id: 'productUpdate.check', defaultMessage: 'Check for updates' },
  download: { id: 'productUpdate.download', defaultMessage: 'Download update' },
  install: { id: 'productUpdate.install', defaultMessage: 'Restart and update' },
  cancel: { id: 'productUpdate.cancel', defaultMessage: 'Cancel download' },
  channel: { id: 'productUpdate.channel', defaultMessage: 'Update channel' },
  stable: { id: 'productUpdate.stable', defaultMessage: 'Stable releases' },
  preview: { id: 'productUpdate.preview', defaultMessage: 'Preview releases' },
  version: { id: 'productUpdate.version', defaultMessage: 'Current version: {version}' },
  idle: {
    id: 'productUpdate.idle',
    defaultMessage: 'Use your connected GitHub account to check for updates.',
  },
  checking: { id: 'productUpdate.checking', defaultMessage: 'Checking for updates…' },
  available: { id: 'productUpdate.available', defaultMessage: 'Version {version} is available.' },
  downloading: {
    id: 'productUpdate.downloading',
    defaultMessage: 'Downloading and verifying… {percent}%',
  },
  ready: {
    id: 'productUpdate.ready',
    defaultMessage: 'Update downloaded. Keep working, or restart when ready. Restarting will stop running tasks; saved chats, settings and files will be retained.',
  },
  installing: {
    id: 'productUpdate.installing',
    defaultMessage: 'Preparing to update. After confirmation, stopping tasks and saving records may take a moment…',
  },
  current: {
    id: 'productUpdate.current',
    defaultMessage: 'No newer compatible release is available in this channel.',
  },
  failed: {
    id: 'productUpdate.failed',
    defaultMessage: 'Update request failed. Please try again.',
  },
});

export default function UpdateSection({ compact = false }: { compact?: boolean }) {
  const intl = useIntl();
  const [state, setState] = useState<UpdateState>({
    phase: 'idle',
    channel: 'preview',
    currentVersion: window.electron.getVersion(),
  });
  const [automatic, setAutomatic] = useState<boolean | undefined>();
  const [localError, setLocalError] = useState('');
  const busy = ['checking', 'downloading', 'installing'].includes(state.phase);
  useEffect(() => {
    let mounted = true;
    const failed = () => { if (mounted) setLocalError(intl.formatMessage(messages.failed)); };
    const unsubscribe = subscribeProductUpdates(setState, failed);
    void window.electron.getSetting('automaticUpdateChecks').then(value => {
      if (mounted) setAutomatic(value !== false);
    }).catch(failed);
    return () => {
      mounted = false;
      unsubscribe?.();
    };
  }, [intl]);
  const run = async (action: () => Promise<UpdateState>) => {
    setLocalError('');
    try {
      setState(await action());
    } catch {
      setLocalError(intl.formatMessage(messages.failed));
    }
  };
  const check = async (channel = state.channel) => {
    if (!await window.electron.requestNetworkAccess()) return;
    void run(() => window.electron.checkForUpdates(channel));
  };
  const message =
    state.phase === 'error'
      ? ''
      : intl.formatMessage(
          state.phase === 'idle'
            ? state.checkStatus === 'success'
              ? messages.current
              : messages.idle
            : messages[state.phase],
          { version: state.version, percent: state.percent ?? 0 }
        );
  return (
    <div className="space-y-3 py-4">
      <p>{intl.formatMessage(messages.version, { version: state.currentVersion })}</p>
      <details open={compact ? undefined : true}>
      <summary className="cursor-pointer text-sm text-text-secondary">{intl.formatMessage(messages.preferences)}</summary>
      <div className="space-y-3 pt-3">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={automatic === true} disabled={automatic === undefined}
          onChange={async event => {
            const enabled = event.target.checked;
            setAutomatic(undefined);
            try { await window.electron.setSetting('automaticUpdateChecks', enabled); setAutomatic(enabled); }
            catch { setAutomatic(!enabled); setLocalError(intl.formatMessage(messages.failed)); }
          }} />
        {intl.formatMessage(messages.automatic)}
      </label>
      <label className="flex items-center gap-3 text-sm">
        {intl.formatMessage(messages.channel)}
        <select
          aria-label={intl.formatMessage(messages.channel)}
          className="rounded border bg-background-primary p-2"
          disabled={busy}
          value={state.channel}
          onChange={(event) => check(event.target.value as UpdateChannel)}
        >
          <option value="stable">{intl.formatMessage(messages.stable)}</option>
          <option value="preview">{intl.formatMessage(messages.preview)}</option>
        </select>
      </label>
      {state.lastCheckedAt && <p className="text-xs text-text-secondary">{intl.formatMessage(messages.lastChecked, { time: new Date(state.lastCheckedAt).toLocaleString() })}</p>}
      {automatic !== false && state.nextCheckAt && <p className="text-xs text-text-secondary">{intl.formatMessage(messages.nextCheck, { time: new Date(state.nextCheckAt).toLocaleString() })}</p>}
      </div></details>
      <p role="status" className="text-sm text-text-secondary">
        {['available', 'downloading', 'ready', 'installing', 'checking'].includes(state.phase) ? message
          : state.checkStatus === 'checking' && state.phase === 'idle' ? intl.formatMessage(messages.checking)
          : state.checkStatus === 'network-blocked' ? intl.formatMessage(messages.networkBlocked)
          : automatic === false ? intl.formatMessage(messages.disabled)
          : state.checkStatus === 'waiting' ? intl.formatMessage(messages.waiting) : message}
      </p>
      {(state.error || state.checkError || localError) && (
        <p role="alert" className="text-sm text-red-600">
          {state.error || state.checkError || localError}
        </p>
      )}
      {state.phase === 'downloading' && (
        <progress className="w-full" max={100} value={state.percent ?? 0} />
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => check()}>
          {intl.formatMessage(messages.check)}
        </Button>
        {(state.phase === 'available' || (state.phase === 'error' && state.version)) && (
          <Button size="sm" onClick={() => void run(() => window.electron.downloadUpdate())}>
            {intl.formatMessage(messages.download)}
          </Button>
        )}
        {state.phase === 'ready' && (
          <Button size="sm" onClick={() => void run(() => window.electron.installUpdate())}>
            {intl.formatMessage(messages.install)}
          </Button>
        )}
        {state.phase === 'downloading' && (
          <Button variant="secondary" size="sm" onClick={() => void window.electron.cancelUpdate()}>
            {intl.formatMessage(messages.cancel)}
          </Button>
        )}
      </div>
      {state.notes && (
        <details open={compact ? undefined : true} className="text-sm text-text-secondary">
          <summary className="cursor-pointer">{intl.formatMessage(messages.notes)}</summary>
          <div className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap">{state.notes}</div>
        </details>
      )}
    </div>
  );
}

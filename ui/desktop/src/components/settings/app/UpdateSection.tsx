import { useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Switch } from '../../ui/switch';
import '../../ui/disclosure.css';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '../../ui/dropdown-menu';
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
  const [savingAutomatic, setSavingAutomatic] = useState(false);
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
  const preferences = (
    <>
      <div className="flex min-h-14 items-center justify-between gap-4 border-t border-border-primary py-3">
        <div className="space-y-1">
          <span>{intl.formatMessage(messages.automatic)}</span>
          {automatic && state.nextCheckAt && (
            <p className="text-xs text-text-secondary">
              {intl.formatMessage(messages.nextCheck, { time: new Date(state.nextCheckAt).toLocaleString() })}
            </p>
          )}
        </div>
        <Switch
          aria-label={intl.formatMessage(messages.automatic)}
          checked={automatic === true}
          disabled={automatic === undefined}
          busy={savingAutomatic}
          onCheckedChange={async (enabled) => {
            setSavingAutomatic(true);
            setAutomatic(enabled);
            try {
              await window.electron.setSetting('automaticUpdateChecks', enabled);
            } catch {
              setAutomatic(!enabled);
              setLocalError(intl.formatMessage(messages.failed));
            } finally {
              setSavingAutomatic(false);
            }
          }}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-primary py-3">
        <span>{intl.formatMessage(messages.channel)}</span>
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={intl.formatMessage(messages.channel)}
            disabled={busy}
            className="cbd-field settings-picker ml-auto flex max-w-full items-center justify-between gap-3"
          >
            <span className="truncate">{intl.formatMessage(messages[state.channel])}</span>
            <ChevronDown className="size-4 shrink-0" aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="settings-picker-menu general-picker-menu">
            <DropdownMenuRadioGroup value={state.channel} onValueChange={(value) => check(value as UpdateChannel)}>
              <DropdownMenuRadioItem value="stable">{intl.formatMessage(messages.stable)}</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="preview">{intl.formatMessage(messages.preview)}</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </>
  );
  const summaryClass = 'flex cursor-pointer list-none items-center justify-between gap-2 rounded-sm py-3 text-text-secondary hover:text-text-primary focus-visible:outline-2 focus-visible:outline-action [&::-webkit-details-marker]:hidden';
  const arrow = <ChevronDown aria-hidden className="size-4 shrink-0" />;
  return (
    <div className="text-sm">
      <div className="flex flex-wrap items-center gap-3 pb-3">
        <div className="min-w-0 flex-[1_1_14rem] space-y-1">
          <p>{intl.formatMessage(messages.version, { version: state.currentVersion })}</p>
          <p role="status" className="text-xs leading-relaxed text-text-secondary">
            {['available', 'downloading', 'ready', 'installing', 'checking'].includes(state.phase) ? message
              : state.checkStatus === 'checking' && state.phase === 'idle' ? intl.formatMessage(messages.checking)
              : state.checkStatus === 'network-blocked' ? intl.formatMessage(messages.networkBlocked)
              : automatic === false ? intl.formatMessage(messages.disabled)
              : state.checkStatus === 'waiting' ? intl.formatMessage(messages.waiting) : message}
          </p>
          {state.lastCheckedAt && (
            <p className="text-xs text-text-secondary">
              {intl.formatMessage(messages.lastChecked, { time: new Date(state.lastCheckedAt).toLocaleString() })}
            </p>
          )}
        </div>
        <div className="ml-auto flex flex-wrap justify-end gap-2">
          <Button variant="outline" size="sm" disabled={busy} onClick={() => check()}>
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
      </div>
      {(state.error || state.checkError || localError) && (
        <p role="alert" className="pb-3 text-sm text-red-600">
          {state.error || state.checkError || localError}
        </p>
      )}
      {state.phase === 'downloading' && (
        <progress className="w-full accent-action" max={100} value={state.percent ?? 0} />
      )}
      {state.notes && (
        <details open={!compact} className="codepro-disclosure settings-disclosure border-t border-border-primary text-text-secondary">
          <summary className={summaryClass}>{intl.formatMessage(messages.notes)}{arrow}</summary>
          <div className="max-h-48 overflow-auto whitespace-pre-wrap pb-3">{state.notes}</div>
        </details>
      )}
      {compact ? (
        <details className="codepro-disclosure settings-disclosure border-t border-border-primary">
          <summary className={summaryClass}>{intl.formatMessage(messages.preferences)}{arrow}</summary>
          {preferences}
        </details>
      ) : preferences}
    </div>
  );
}

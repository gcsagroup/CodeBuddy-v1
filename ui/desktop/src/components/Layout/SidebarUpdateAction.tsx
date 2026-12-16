import { Download, RotateCw, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import { useEffect, useState } from 'react';
import { defineMessages, useIntl } from '../../i18n';
import { subscribeProductUpdates } from '../../update/subscribe';
import type { UpdateState } from '../../update/types';

const messages = defineMessages({
  download: { id: 'productUpdate.sidebarDownload', defaultMessage: 'Download update' },
  restart: { id: 'productUpdate.sidebarRestart', defaultMessage: 'Ready to restart' },
  available: { id: 'productUpdate.available', defaultMessage: 'Version {version} is available.' },
  downloading: { id: 'productUpdate.downloading', defaultMessage: 'Downloading and verifying… {percent}%' },
  details: { id: 'productUpdate.details', defaultMessage: 'View update' },
  dismiss: { id: 'productUpdate.dismiss', defaultMessage: 'Dismiss update notification' },
});

export function SidebarUpdateAction({ openUpdate, onAvailability }: { openUpdate: () => void; onAvailability?: (available: boolean) => void }) {
  const intl = useIntl();
  const [state, setState] = useState<UpdateState>();
  const [notice, setNotice] = useState<string>();
  useEffect(() => subscribeProductUpdates(setState), []);
  useEffect(() => {
    onAvailability?.(state?.phase === 'available' || state?.phase === 'ready');
  }, [onAvailability, state?.phase]);
  useEffect(() => {
    const recover = () => { void window.electron.recoverUpdateCheck?.().catch(() => {}); };
    window.addEventListener('online', recover);
    return () => window.removeEventListener('online', recover);
  }, []);
  useEffect(() => {
    if (state?.phase !== 'available' || !state.version) return;
    const key = `codebuddy:update-notified:${state.version}`;
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, '1');
    } catch { /* Storage denial must not break the persistent download action. */ }
    setNotice(state.version);
  }, [state?.phase, state?.version]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(undefined), 6000);
    return () => clearTimeout(timer);
  }, [notice]);

  if (!state?.version) return null;
  const { phase, percent = 0, version } = state;
  const available = phase === 'available' || phase === 'error';
  if (!available && phase !== 'downloading' && phase !== 'ready') return null;
  const label = phase === 'ready' ? intl.formatMessage(messages.restart)
    : phase === 'downloading' ? `${percent}%` : intl.formatMessage(messages.download);
  const title = phase === 'downloading' ? intl.formatMessage(messages.downloading, { percent })
    : `${label} · ${intl.formatMessage(messages.available, { version })}`;
  const Icon = phase === 'ready' ? RotateCw : Download;
  // Share the notification stack without changing the navigation button's layout.
  const noticeHost = document.querySelector('.model-connection-panels');
  return (
    <>{notice && createPortal(<div role="status" className={`${noticeHost ? '' : 'fixed right-5 top-24 z-[100]'} flex max-w-sm items-center gap-3 rounded-xl border border-border-primary bg-background-primary p-4 text-sm text-text-primary shadow-lg`}>
      <Download className="size-4 shrink-0" aria-hidden="true" />
      <button type="button" onClick={() => { setNotice(undefined); openUpdate(); }}>
        {intl.formatMessage(messages.available, { version: notice })} {intl.formatMessage(messages.details)}
      </button>
      <button type="button" aria-label={intl.formatMessage(messages.dismiss)} onClick={() => setNotice(undefined)}><X className="size-4" /></button>
    </div>, noticeHost ?? document.body)}<button type="button" title={title} aria-label={title} onClick={openUpdate}
      className={`no-drag inline-flex max-w-[65%] shrink-0 items-center gap-1 rounded-full border px-2 py-1 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 ${
        available
          ? 'border-emerald-600 bg-emerald-700 text-white shadow-[0_0_8px_rgba(16,185,129,0.45)] hover:bg-emerald-800'
          : 'border-border-primary bg-background-secondary text-text-primary'
      }`}>
      <Icon aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="truncate">{label}</span>
    </button></>
  );
}

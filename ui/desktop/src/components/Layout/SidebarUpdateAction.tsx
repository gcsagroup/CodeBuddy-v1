import { Download, RotateCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { defineMessages, useIntl } from '../../i18n';
import { subscribeProductUpdates } from '../../update/subscribe';
import type { UpdateState } from '../../update/types';

const messages = defineMessages({
  download: { id: 'productUpdate.sidebarDownload', defaultMessage: 'Download update' },
  restart: { id: 'productUpdate.sidebarRestart', defaultMessage: 'Ready to restart' },
  available: { id: 'productUpdate.available', defaultMessage: 'Version {version} is available.' },
  downloading: { id: 'productUpdate.downloading', defaultMessage: 'Downloading and verifying… {percent}%' },
});

export function SidebarUpdateAction({ openUpdate }: { openUpdate: () => void }) {
  const intl = useIntl();
  const [state, setState] = useState<UpdateState>();
  const pending = useRef(false);
  useEffect(() => subscribeProductUpdates(setState), []);

  if (!state?.version) return null;
  const { phase, percent = 0, version } = state;
  const available = phase === 'available' || phase === 'error';
  if (!available && phase !== 'downloading' && phase !== 'ready') return null;
  const label = phase === 'ready' ? intl.formatMessage(messages.restart)
    : phase === 'downloading' ? `${percent}%` : intl.formatMessage(messages.download);
  const title = phase === 'downloading' ? intl.formatMessage(messages.downloading, { percent })
    : `${label} · ${intl.formatMessage(messages.available, { version })}`;
  const activate = async () => {
    if (!available) return openUpdate();
    if (pending.current) return;
    pending.current = true;
    try {
      const result = await window.electron.downloadUpdate();
      if (result.phase === 'error') openUpdate();
    } catch {
      openUpdate();
    } finally {
      pending.current = false;
    }
  };
  const Icon = phase === 'ready' ? RotateCw : Download;
  return (
    <button type="button" title={title} aria-label={title} onClick={() => void activate()}
      className={`no-drag inline-flex max-w-[65%] shrink-0 items-center gap-1 rounded-full border px-2 py-1 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 ${
        available
          ? 'border-emerald-600 bg-emerald-700 text-white shadow-[0_0_8px_rgba(16,185,129,0.45)] hover:bg-emerald-800'
          : 'border-border-primary bg-background-secondary text-text-primary'
      }`}>
      <Icon aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="truncate">{label}</span>
    </button>
  );
}

import { useEffect, useState, type ReactNode } from 'react';
import { defineMessages, useIntl } from './i18n';
import './styles/startup-loader.css';

const i18n = defineMessages({
  loading: {
    id: 'suspenseLoader.loading',
    defaultMessage: 'Loading...',
  },
});

export default function SuspenseLoader({ label, action }: { label?: string; action?: ReactNode } = {}) {
  const intl = useIntl();
  const [slow, setSlow] = useState(false);
  const canConfigure = Boolean(action);
  useEffect(() => {
    if (!canConfigure) return;
    const timer = window.setTimeout(() => setSlow(true), 8000);
    return () => window.clearTimeout(timer);
  }, [canConfigure]);

  return (
    <div className="startup-loader">
      <div className="startup-loader__content" role="status" aria-live="polite" aria-atomic="true">
        <svg className="startup-loader__mark" viewBox="0 0 40 40" aria-hidden="true">
          <g opacity=".18"><path /><path /></g>
          <g className="startup-loader__ink"><path pathLength="1" /><path pathLength="1" /></g>
        </svg>
        <span className="sr-only">{label ?? intl.formatMessage(i18n.loading)}</span>
        {slow && <div className="startup-loader__help">{action}</div>}
      </div>
    </div>
  );
}

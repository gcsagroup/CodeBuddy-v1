import BottomMenuAlertPopover from './BottomMenuAlertPopover';
import { Alert } from '../alerts';
import { useIntl } from '../../i18n';

import type { RequestBudget } from '../../types/chat';

interface ContextWindowIndicatorProps {
  showLabel?: boolean;
  recorded?: boolean;
  requestBudget?: RequestBudget;
  totalTokens?: number;
  tokenLimit: number;
  pressureThreshold?: number;
  alerts: Alert[];
  usageSource?: 'provider_actual' | 'local_estimate' | 'streaming_estimate';
  capacitySource?: 'service' | 'catalog' | 'configured' | 'fallback';
}

const getProgressColor = (percentage: number): string => {
  if (percentage <= 75) return 'text-text-primary/70 group-hover/context-usage:text-text-primary';
  if (percentage <= 90) return 'text-orange-500';
  return 'text-red-500';
};

export function ContextWindowIndicator({
  showLabel = false,
  recorded = false,
  requestBudget,
  totalTokens,
  tokenLimit,
  alerts,
  usageSource,
  capacitySource,
}: ContextWindowIndicatorProps) {
  const intl = useIntl();
  const { locale } = intl;
  const estimated = usageSource === 'local_estimate' || usageSource === 'streaming_estimate';
  const title = [
    requestBudget && intl.formatMessage({ id: 'contextHint.preflight', defaultMessage: 'Last request preflight ({source}) — input {input}, output cap {output}, window {window}' }, {
      source: requestBudget.source === 'vllm-tokenizer' ? intl.formatMessage({ id: 'contextHint.server', defaultMessage: 'server count' }) : intl.formatMessage({ id: 'contextHint.local', defaultMessage: 'local estimate' }),
      input: requestBudget.input, output: requestBudget.output, window: requestBudget.window,
    }),
    usageSource === 'streaming_estimate'
      ? intl.formatMessage({ id: 'contextHint.liveEstimate', defaultMessage: 'Live generation estimate; auto-compaction is checked between steps' })
      : estimated
        ? intl.formatMessage({ id: 'contextHint.sessionEstimate', defaultMessage: 'Session estimate. Input and output budgets are checked for the selected model when sending' })
        : intl.formatMessage({ id: 'contextHint.usage', defaultMessage: 'Context usage' }),
    !tokenLimit
      ? intl.formatMessage({ id: 'contextHint.pending', defaultMessage: 'Capacity pending' })
      : capacitySource === 'fallback'
        ? intl.formatMessage({ id: 'contextHint.fallback', defaultMessage: 'Capacity unconfirmed; default budget. Configure it in model settings' })
        : capacitySource === 'configured'
          ? intl.formatMessage({ id: 'contextHint.configured', defaultMessage: 'Capacity: configured' })
          : capacitySource === 'service'
            ? intl.formatMessage({ id: 'contextHint.service', defaultMessage: 'Capacity: reported by service' })
            : capacitySource === 'catalog'
              ? intl.formatMessage({ id: 'contextHint.catalog', defaultMessage: 'Capacity: CodeBuddy catalog; deployment may use a lower limit' })
              : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const usageKnown = totalTokens !== undefined && Number.isFinite(totalTokens) && totalTokens >= 0;
  const capacityKnown = Number.isFinite(tokenLimit) && tokenLimit > 0;
  const percentage =
    usageKnown && capacityKnown ? Math.round((totalTokens / tokenLimit) * 100) : undefined;
  const fill = Math.min(100, Math.max(0, percentage ?? 0));
  const unknown = intl.formatMessage({ id: 'contextHint.unknown', defaultMessage: 'Unknown' });
  const counts = `${usageKnown ? Math.round(totalTokens).toLocaleString(locale) : unknown} / ${capacityKnown ? Math.round(tokenLimit).toLocaleString(locale) : unknown}`;
  const formatK = (value: number) =>
    `${(value / 1000).toLocaleString(locale, { maximumFractionDigits: 1 })}k`;
  const compactCounts = `${usageKnown ? formatK(totalTokens) : unknown} / ${capacityKnown ? formatK(tokenLimit) : unknown}`;
  const label = `${intl.formatMessage({ id: 'contextHint.usage', defaultMessage: 'Context usage' })}: ${counts}${percentage === undefined ? '' : ` (${percentage}%)`}`;
  const colorClass = getProgressColor(percentage ?? 0);

  return (
    <div
      className="flex shrink-0 items-center"
      data-testid="context-window-indicator"
      style={showLabel && percentage === undefined ? { visibility: 'hidden' } : undefined}
    >
      <BottomMenuAlertPopover
        alerts={alerts}
        triggerLabel={label}
        triggerDescription={recorded && percentage !== undefined
          ? intl.formatMessage({ id: 'contextHint.recorded', defaultMessage: 'Last recorded usage: {value}%' }, { value: percentage })
          : title}
        showIndicator={false}
        triggerClassName={showLabel ? 'min-h-7 gap-1.5 rounded-md px-2 text-xs text-text-secondary tabular-nums hover:bg-background-secondary focus-visible:outline focus-visible:outline-2' : 'size-8 justify-center rounded-full p-0 hover:bg-background-secondary focus-visible:outline focus-visible:outline-2'}
        preview={
          <>
            {percentage !== undefined && (
              <p className="mb-1 tabular-nums">
                {recorded
                  ? intl.formatMessage({ id: 'contextHint.recorded', defaultMessage: 'Last recorded usage: {value}%' }, { value: percentage })
                  : intl.formatMessage({ id: 'contextHint.used', defaultMessage: '{value}% used' }, { value: percentage })}
              </p>
            )}
            <p className="font-medium tabular-nums">{compactCounts}</p>
          </>
        }
      >
        <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" className={colorClass}>
          <circle
            cx="10"
            cy="10"
            r="7"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            className="opacity-20"
          />
          {percentage !== undefined && (
            <circle
              cx="10"
              cy="10"
              r="7"
              fill="none"
              stroke="currentColor"
              strokeWidth="3"
              pathLength="100"
              strokeDasharray={`${fill} 100`}
              transform="rotate(-90 10 10)"
              className="transition-[stroke-dasharray] duration-150 motion-reduce:transition-none"
            />
          )}
        </svg>
        {showLabel && (
          <span>
            {intl.formatMessage({ id: 'contextHint.label', defaultMessage: 'Context' })}{' '}
            {percentage === undefined ? <span aria-hidden="true" className="inline-block w-[2.5ch]" /> : `${percentage}%`}
          </span>
        )}
      </BottomMenuAlertPopover>
    </div>
  );
}

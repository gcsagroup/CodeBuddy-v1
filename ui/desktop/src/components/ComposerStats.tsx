import { memo, type ReactNode } from 'react';
import { Database, Gauge } from 'lucide-react';
import { defineMessages, useIntl } from '../i18n';
import type { TokenState } from '../types/chat';
import { formatTokensPerSecond, tokensPerSecond } from '../utils/usageFormatting';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/Tooltip';

const labels = defineMessages({
  live: { id: 'composerStats.live', defaultMessage: 'Current generation speed' },
  previous: { id: 'composerStats.previous', defaultMessage: 'Last sampled generation speed' },
  liveDetail: { id: 'composerStats.liveDetail', defaultMessage: 'Output tokens received per second over the latest sample of this request.' },
  speed: { id: 'composerStats.speed', defaultMessage: 'Average generation speed' },
  speedDetail: { id: 'composerStats.speedDetail', defaultMessage: 'Session average from completed model requests. Excludes first-token wait and tool execution; updates when a request completes.' },
  speedUnknown: { id: 'composerStats.speedUnknown', defaultMessage: 'Waiting for a completed request with token and timing data.' },
  cache: { id: 'composerStats.cache', defaultMessage: 'Cache hit' },
  cacheUnavailable: { id: 'composerStats.cacheUnavailable', defaultMessage: 'Not reported' },
  cacheDetail: { id: 'composerStats.cacheDetail', defaultMessage: 'This chat: {cached} of {prompt} input tokens read from cache.' },
  cacheUnknown: { id: 'composerStats.cacheUnknown', defaultMessage: 'No cache data for this chat yet.' },
});

// DSH shows whole percentages, adding precision only to distinguish a near-hit from 100%.
function sessionCachePercent(cached: number, prompt: number) {
  const missed = prompt - cached;
  if (!missed) return '100';
  const rounded = Math.round(100 * cached / prompt);
  if (rounded < 100) return String(rounded);
  let scale = 10;
  let places = 1;
  while (200 * missed * scale <= prompt) {
    scale *= 10;
    places++;
  }
  const loss = Math.ceil(100 * missed * scale / prompt - 0.5);
  return '99.' + '9'.repeat(places - 1) + (10 - loss);
}

// Messages arrive more often than the displayed counters change.
const StatPill = memo(function StatPill({ label, detail, icon: Icon, value }: {
  label: string;
  detail: string;
  icon: typeof Gauge;
  value: string;
}) {
  return (
    <Tooltip delayDuration={150} disableHoverableContent>
      <TooltipTrigger asChild>
        <button type="button" aria-label={label}
          className="inline-flex min-h-7 items-center gap-1.5 rounded-md px-2 tabular-nums hover:bg-background-secondary focus-visible:outline focus-visible:outline-2">
          <Icon size={14} aria-hidden="true" /><span>{value}</span>
        </button>
      </TooltipTrigger>
      <TooltipContent arrowClassName="opacity-0" sideOffset={0} collisionPadding={12}
        className="max-w-56 whitespace-pre-line rounded-lg bg-background-secondary px-3 py-2.5 text-center text-xs text-text-primary shadow-lg">{detail}</TooltipContent>
    </Tooltip>
  );
});

export function ComposerStats({ pending, stats, liveSpeed, lastSampledSpeed, children }: {
  pending?: boolean;
  stats?: TokenState['sessionStats'];
  liveSpeed?: TokenState['liveSpeed'];
  lastSampledSpeed?: TokenState['lastSampledSpeed'];
  children: ReactNode;
}) {
  const intl = useIntl();
  const hasLiveRate = liveSpeed?.rate != null;
  const sample = hasLiveRate ? liveSpeed : lastSampledSpeed;
  const speed = sample?.rate ?? tokensPerSecond(stats?.decodeTokens, stats?.decodeMs);
  const speedLabel = hasLiveRate ? labels.live : sample ? labels.previous : labels.speed;
  const speedDetail = hasLiveRate ? labels.liveDetail : sample ? labels.previous : speed === null ? labels.speedUnknown : labels.speedDetail;
  const { cacheReadTokens, promptTokens } = stats ?? {};
  const cache = cacheReadTokens != null && promptTokens ? { cached: cacheReadTokens, prompt: promptTokens } : null;
  const cacheLabel = intl.formatMessage(labels.cache);
  return (
    <div data-testid="composer-stats" style={pending ? { visibility: 'hidden' } : undefined}
      className="flex flex-wrap items-center justify-center gap-x-1 gap-y-0.5 px-1 pt-1 text-xs text-text-secondary">
      <StatPill
        icon={Gauge}
        label={intl.formatMessage(speedLabel)}
        detail={intl.formatMessage(speedDetail)}
        value={`${speed === null ? '—' : formatTokensPerSecond(speed)} tok/s`}
      />
      <StatPill
        icon={Database}
        label={cacheLabel}
        detail={!cache ? intl.formatMessage(labels.cacheUnknown) : intl.formatMessage(labels.cacheDetail, {
          cached: intl.formatNumber(cache.cached), prompt: intl.formatNumber(cache.prompt),
        })}
        value={`${cacheLabel} ${cache ? `${sessionCachePercent(cache.cached, cache.prompt)}%` : intl.formatMessage(labels.cacheUnavailable)}`}
      />
      {children}
    </div>
  );
}

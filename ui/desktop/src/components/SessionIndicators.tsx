import { AlertCircle, CircleDot, MessageCircleQuestionMark, ShieldAlert } from 'lucide-react';
import React from 'react';
import { defineMessages, useIntl } from '../i18n';
import AnimatedIcons from './AnimatedIcons';

const i18n = defineMessages({
  error: {
    id: 'sessionIndicators.error',
    defaultMessage: 'Session encountered an error',
  },
  streaming: {
    id: 'sessionIndicators.streaming',
    defaultMessage: 'Streaming',
  },
  newActivity: {
    id: 'sessionIndicators.newActivity',
    defaultMessage: 'Has new activity',
  },
});

interface SessionIndicatorsProps {
  isStopping?: boolean;
  isStreaming: boolean;
  hasUnread: boolean;
  hasError: boolean;
  awaitingReply?: boolean;
  pendingPermission?: boolean;
}

/**
 * Visual indicators for session status (priority order: stopping > approval > reply > error > streaming > unread)
 */
export const SessionIndicators = React.memo<SessionIndicatorsProps>(
  ({ isStreaming, isStopping, hasUnread, hasError, awaitingReply, pendingPermission }) => {
    const intl = useIntl();
    const errorLabel = intl.formatMessage(i18n.error);
    const streamingLabel = intl.formatMessage(i18n.streaming);
    const unreadLabel = intl.formatMessage(i18n.newActivity);

    if (isStopping) return (
      <span role="status" className="shrink-0 text-xs text-text-secondary">
        {intl.formatMessage({ id: 'runAdvice.stopping', defaultMessage: 'Stopping…' })}
      </span>
    );
    if (pendingPermission || awaitingReply) {
      const Icon = pendingPermission ? ShieldAlert : MessageCircleQuestionMark;
      const tone = pendingPermission
        ? 'bg-[#E2E8FF] text-[#344BBE] dark:bg-[#29345E] dark:text-[#C3CEFF]'
        : 'bg-[#DDF3EF] text-[#11675D] dark:bg-[#153F3B] dark:text-[#9EE8DA]';
      const label = pendingPermission
        ? intl.formatMessage({ id: 'navigationPanel.pendingPermission', defaultMessage: 'Awaiting approval' })
        : intl.formatMessage({ id: 'sessionIndicators.awaitingReply', defaultMessage: 'Awaiting reply' });
      return (
        <span role="status" aria-label={label} className={`inline-flex max-w-[60%] shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium ${tone}`}>
          <Icon aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="truncate">{label}</span>
        </span>
      );
    }

    if (hasError) {
      return (
        <div
          className="flex items-center gap-1"
          role="img"
          aria-label={errorLabel}
          title={errorLabel}
        >
          <AlertCircle className="w-3.5 h-3.5 text-red-500" aria-hidden="true" />
        </div>
      );
    }

    if (isStreaming) {
      return (
        <div
          className="flex items-center gap-1"
          role="img"
          aria-label={streamingLabel}
          title={streamingLabel}
        >
          <AnimatedIcons variant="waiting" />
        </div>
      );
    }

    if (hasUnread) {
      return (
        <div
          className="flex items-center gap-1"
          role="img"
          aria-label={unreadLabel}
          title={unreadLabel}
        >
          <CircleDot className="h-3.5 w-3.5 text-green-600" aria-hidden="true" />
        </div>
      );
    }

    return null;
  }
);

SessionIndicators.displayName = 'SessionIndicators';

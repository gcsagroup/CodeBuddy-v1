import { useIntl } from '../i18n';
import './conversation-loading.css';

export default function ConversationLoading({ refreshing = false }: { refreshing?: boolean }) {
  const intl = useIntl();
  return (
    <div
      data-testid="conversation-loading"
      className="conversation-loading absolute inset-0 z-20 pointer-events-none"
      data-refreshing={refreshing}
    >
      <span role="status" className="sr-only">
        {intl.formatMessage({
          id: 'loadingGoose.loadingConversation',
          defaultMessage: 'Loading conversation…',
        })}
      </span>
    </div>
  );
}

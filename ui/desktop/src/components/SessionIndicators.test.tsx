import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { IntlTestWrapper } from '../i18n/test-utils';
import { SessionIndicators } from './SessionIndicators';

describe('SessionIndicators', () => {
  it('shows a single actionable status instead of the running spinner', () => {
    const view = render(<IntlTestWrapper>
      <SessionIndicators isStreaming pendingPermission awaitingReply hasUnread hasError={false} />
    </IntlTestWrapper>);
    expect(screen.getByRole('status')).toHaveTextContent('Awaiting approval');
    expect(screen.queryByLabelText('Streaming')).toBeNull();
    view.rerender(<IntlTestWrapper>
      <SessionIndicators isStreaming awaitingReply hasUnread hasError={false} />
    </IntlTestWrapper>);
    expect(screen.getByRole('status')).toHaveTextContent('Awaiting reply');
  });

  it('replaces the running spinner while cancellation is awaiting settlement', () => {
    render(<IntlTestWrapper>
      <SessionIndicators isStreaming isStopping hasUnread={false} hasError={false} />
    </IntlTestWrapper>);
    expect(screen.getByRole('status')).toHaveTextContent('Stopping…');
    expect(screen.queryByLabelText('Streaming')).toBeNull();
  });
  it('uses a distinct named icon and tooltip for unread activity', () => {
    const { container } = render(
      <IntlTestWrapper>
        <SessionIndicators isStreaming={false} hasUnread hasError={false} />
      </IntlTestWrapper>
    );

    expect(screen.getByLabelText('Has new activity')).toHaveAttribute('title', 'Has new activity');
    expect(container.querySelector('.lucide-circle-dot')).toBeInTheDocument();
  });

  it('gives error and streaming icons matching accessible names and tooltips', () => {
    const view = render(
      <IntlTestWrapper>
        <SessionIndicators isStreaming hasUnread={false} hasError={false} />
      </IntlTestWrapper>
    );
    expect(screen.getByLabelText('Streaming')).toHaveAttribute('title', 'Streaming');
    expect(view.container.querySelector('.activity-dots')).not.toBeInTheDocument();
    expect(view.container.querySelector('.conversation-loading-spinner')).toBeInTheDocument();

    view.rerender(
      <IntlTestWrapper>
        <SessionIndicators isStreaming={false} hasUnread={false} hasError />
      </IntlTestWrapper>
    );
    expect(screen.getByLabelText('Session encountered an error')).toHaveAttribute(
      'title',
      'Session encountered an error'
    );
  });
});

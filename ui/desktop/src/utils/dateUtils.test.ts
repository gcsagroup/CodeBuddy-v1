import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SessionListItem } from '../acp/sessions';
import { groupSessionsByDate } from './dateUtils';

function session(id: string, updatedAt: string): SessionListItem {
  return { id, updatedAt } as SessionListItem;
}

describe('groupSessionsByDate', () => {
  afterEach(() => vi.useRealTimers());

  it('formats relative and calendar date headings with the active locale', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-05T12:00:00'));

    const groups = groupSessionsByDate(
      [session('yesterday', '2026-09-04T10:00:00'), session('older', '2026-09-03T10:00:00')],
      'zh-CN'
    );

    expect(groups.map((group) => group.label)).toEqual([
      new Intl.RelativeTimeFormat('zh-CN', { numeric: 'auto' }).format(-1, 'day'),
      new Intl.DateTimeFormat('zh-CN', {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
      }).format(new Date('2026-09-03T00:00:00')),
    ]);
  });

  it('groups by the local day of last activity and preserves row order within each day', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T12:00:00'));
    const sessions = [
      session('previous-year', '2025-12-30T23:59:59'),
      { ...session('edited-later', '2026-01-01T08:00:00'), lastMessageAt: '2025-12-31T23:59:59' },
      session('new-year', '2026-01-01T00:00:00'),
      session('same-day', '2025-12-31T08:00:00'),
    ];

    const groups = groupSessionsByDate(sessions, 'en-US');

    expect(groups.map(group => group.label)).toEqual(['today', 'yesterday', 'December 30, 2025']);
    expect(groups.map(group => group.sessions.map(row => row.id))).toEqual([
      ['new-year'], ['edited-later', 'same-day'], ['previous-year'],
    ]);
  });
});

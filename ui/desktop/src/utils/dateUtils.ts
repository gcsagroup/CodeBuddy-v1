import type { SessionListItem } from '../acp/sessions';
import { currentLocale } from '../i18n';

export interface DateGroup {
  label: string;
  sessions: SessionListItem[];
  date: Date;
}

export function sessionActivityAt(session: SessionListItem): string {
  return session.lastMessageAt ?? session.updatedAt;
}

export function groupSessionsByDate(
  sessions: SessionListItem[],
  locale: string = currentLocale
): DateGroup[] {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);

  const groups = new Map<number, DateGroup>();
  let relative: Intl.RelativeTimeFormat | undefined;
  let thisYear: Intl.DateTimeFormat | undefined;
  let otherYears: Intl.DateTimeFormat | undefined;

  for (const session of sessions) {
    const date = new Date(sessionActivityAt(session));
    const day = date.setHours(0, 0, 0, 0);
    const existing = groups.get(day);
    if (existing) {
      existing.sessions.push(session);
      continue;
    }

    let label: string;
    if (day === today.getTime() || day === yesterday.getTime()) {
      relative ??= new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
      label = relative.format(day === today.getTime() ? 0 : -1, 'day');
    } else if (date.getFullYear() === today.getFullYear()) {
      thisYear ??= new Intl.DateTimeFormat(locale, { weekday: 'long', month: 'long', day: 'numeric' });
      label = thisYear.format(date);
    } else {
      otherYears ??= new Intl.DateTimeFormat(locale, { month: 'long', day: 'numeric', year: 'numeric' });
      label = otherYears.format(date);
    }
    groups.set(day, { label, date, sessions: [session] });
  }

  return [...groups.values()].sort((a, b) => b.date.getTime() - a.date.getTime());
}

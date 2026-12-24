import type { ContactHistory } from './registration-campaigns';

export type EmailDateFilter = 'all' | 'today' | 'last7' | 'never';
export type RecentEmailExclusion = 'none' | 'today' | 'last7';
export type EmailDateSort = 'registration' | 'newest' | 'oldest';

// Sydney calendar days, including today plus the preceding six days.
// UTC date arithmetic on the calendar key avoids daylight-saving changes.
export function sydneyEmailDay(value: string | Date): number | null {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-AU', {
    timeZone: 'Australia/Sydney', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const part = (kind: string) => Number(parts.find(item => item.type === kind)?.value);
  return Date.UTC(part('year'), part('month') - 1, part('day')) / 86400000;
}

export function matchesEmailDates(history: ContactHistory | undefined, filter: EmailDateFilter, exclude: RecentEmailExclusion, now: Date): boolean {
  if (filter === 'all' && exclude === 'none') return true;
  // Unavailable or undated send records cannot establish "not emailed recently".
  if (!history || history.error) return false;
  const today = sydneyEmailDay(now)!;
  const sent = history.sentAt ? sydneyEmailDay(history.sentAt) : null;
  if (history.emailed && sent === null) return false;
  const emailedToday = history.emailed && sent === today;
  const emailedLast7 = history.emailed && sent !== null && sent >= today - 6 && sent <= today;
  if (exclude === 'today' && emailedToday) return false;
  if (exclude === 'last7' && emailedLast7) return false;
  if (filter === 'today') return emailedToday;
  if (filter === 'last7') return emailedLast7;
  if (filter === 'never') return !history.emailed;
  return true;
}

export function compareEmailDates(a: ContactHistory | undefined, b: ContactHistory | undefined, sort: EmailDateSort): number {
  if (sort === 'registration') return 0;
  const time = (history?: ContactHistory) => history?.emailed && history.sentAt ? Date.parse(history.sentAt) : NaN;
  const left = time(a);
  const right = time(b);
  if (!Number.isFinite(left)) return Number.isFinite(right) ? 1 : 0;
  if (!Number.isFinite(right)) return -1;
  return sort === 'newest' ? right - left : left - right;
}

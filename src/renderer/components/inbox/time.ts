import { vi } from '../../i18n/vi';

export function relativeTime(iso: string | null, now = Date.now()): string {
  if (!iso) return '';
  const min = Math.floor((now - new Date(iso).getTime()) / 60_000);
  if (min < 1) return vi.inbox.justNow;
  if (min < 60) return vi.inbox.minutesAgo(min);
  if (min < 24 * 60) return vi.inbox.hoursAgo(Math.floor(min / 60));
  return vi.inbox.daysAgo(Math.floor(min / (24 * 60)));
}

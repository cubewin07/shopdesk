import { vi } from '../../i18n/vi';

/** Minutes stay quiet and hours turn red: with most of the list in red, none of it said anything. */
export const WAITING_URGENT_MINUTES = 60;

export function relativeTime(iso: string | null, now = Date.now()): string {
  if (!iso) return '';
  const min = Math.floor((now - new Date(iso).getTime()) / 60_000);
  if (min < 1) return vi.inbox.justNow;
  if (min < 60) return vi.inbox.minutesAgo(min);
  if (min < 24 * 60) return vi.inbox.hoursAgo(Math.floor(min / 60));
  return vi.inbox.daysAgo(Math.floor(min / (24 * 60)));
}

/** Waiting timer label for unanswered buyer conversations; escalates to urgent (lacquer) at an hour. */
export function waitingStatus(iso: string | null, now = Date.now()): { text: string; urgent: boolean } {
  if (!iso) return { text: vi.inbox.rowStatus.needsReply, urgent: false };
  const elapsed = now - new Date(iso).getTime();
  if (Number.isNaN(elapsed)) return { text: vi.inbox.rowStatus.needsReply, urgent: false };
  const min = Math.max(0, Math.floor(elapsed / 60_000));
  const urgent = min >= WAITING_URGENT_MINUTES;
  const t = vi.inbox.rowStatus;
  if (min < 1) return { text: t.waitingUnderMinute, urgent };
  if (min < 60) return { text: t.waitingMinutes(min), urgent };
  if (min < 24 * 60) return { text: t.waitingHours(Math.floor(min / 60)), urgent };
  return { text: t.waitingDays(Math.floor(min / (24 * 60))), urgent };
}

export function dayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

/** Local calendar day label for thread separators: Hôm nay, Hôm qua, or dd/MM. */
export function dayLabel(iso: string, now = Date.now()): string {
  const d = new Date(iso);
  const msgDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const n = new Date(now);
  const today = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime();
  const yesterday = new Date(n.getFullYear(), n.getMonth(), n.getDate() - 1).getTime();
  if (msgDay === today) return vi.inbox.thread.today;
  if (msgDay === yesterday) return vi.inbox.thread.yesterday;
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
}

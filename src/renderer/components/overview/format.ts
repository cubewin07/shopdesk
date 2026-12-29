const VN = 'Asia/Ho_Chi_Minh';
const int = new Intl.NumberFormat('vi-VN');
const oneDecimal = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });

export const formatCount = (n: number): string => int.format(n);
export const formatVnd = (n: number): string => `${int.format(Math.round(n))} ₫`;

/** A share from 0 to 1: "5%", "0,4%", "99,7%". Decimals only where whole numbers would hide a small share, or a small rest: 100% is all of it. */
export function formatPct(share: number): string {
  if (share >= 0.995 && share < 1) return `${oneDecimal.format(Math.floor(share * 1000) / 10)}%`;
  return `${share < 0.1 ? oneDecimal.format(share * 100) : int.format(Math.round(share * 100))}%`;
}

/** For axes and tight columns: "850k", "9,2 tr", "1,3 tỷ". */
export function formatShort(n: number): string {
  if (n < 0) return `-${formatShort(-n)}`;
  if (n >= 1e9) return `${oneDecimal.format(n / 1e9)} tỷ`;
  if (n >= 1e6) return `${oneDecimal.format(n / 1e6)} tr`;
  if (n >= 1e3) return `${int.format(Math.round(n / 1e3))}k`;
  return int.format(n);
}

const MINUTE = 60_000;
/** How long somebody waited: "dưới 1 phút", "6 phút", "1 giờ 20 phút", "2 ngày". */
export function formatWait(ms: number): string {
  const minutes = Math.round(ms / MINUTE);
  if (minutes < 1) return 'dưới 1 phút';
  if (minutes < 60) return `${minutes} phút`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} giờ${minutes % 60 ? ` ${minutes % 60} phút` : ''}`;
  return `${oneDecimal.format(minutes / (24 * 60))} ngày`;
}

/** Statistics are in Vietnam time, whatever the computer's clock. */
export const vnHour = (iso: string): number => (new Date(iso).getUTCHours() + 7) % 24;
export const vnDate = (iso: string): string => {
  const d = new Date(Date.parse(iso) + 7 * 3_600_000);
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};
const vnDay = (t: number) => {
  const d = new Date(t + 7 * 3_600_000);
  return { day: d.getUTCDate(), month: d.getUTCMonth() + 1, year: d.getUTCFullYear() };
};
export const vnMonth = (iso: string): number => vnDay(Date.parse(iso)).month;
/** The days from `from` until `to` (exclusive), as short as they can be said: "1 đến 29/11". The year only when it isn't `now`'s. */
export function vnRange(from: string, to: string, now: string): string {
  const a = vnDay(Date.parse(from));
  const b = vnDay(Date.parse(to) - 1);
  const thisYear = vnDay(Date.parse(now)).year;
  const last = `${b.day}/${b.month}${b.year === thisYear ? '' : `/${b.year}`}`;
  if (a.year !== b.year) return `${a.day}/${a.month}/${a.year} đến ${b.day}/${b.month}/${b.year}`;
  if (a.month !== b.month) return `${a.day}/${a.month} đến ${last}`;
  return a.day === b.day ? last : `${a.day} đến ${last}`;
}
export const vnLongDate = (iso: string): string => new Date(iso).toLocaleDateString('vi-VN', { timeZone: VN, weekday: 'long', day: 'numeric', month: 'numeric' });
export const vnTime = (iso: string): string => new Date(iso).toLocaleTimeString('vi-VN', { timeZone: VN, hour: '2-digit', minute: '2-digit' });

export type Change = { direction: 'up' | 'down' | 'same'; pct: string } | { direction: 'new' };

export function change(now: number, before: number): Change {
  if (before === 0) return now === 0 ? { direction: 'same', pct: '0%' } : { direction: 'new' };
  const pct = Math.round(((now - before) / before) * 100);
  return { direction: pct > 0 ? 'up' : pct < 0 ? 'down' : 'same', pct: `${int.format(Math.abs(pct))}%` };
}

/** The top of the chart's axis and its middle line, in round numbers: 1, 2, 3, 4, 5, 6, 8 or 10 times a power of ten. */
export function axisTop(max: number): number {
  if (max <= 0) return 0;
  const pow = 10 ** Math.floor(Math.log10(max));
  return [1, 2, 3, 4, 5, 6, 8, 10].find((m) => m * pow >= max)! * pow;
}

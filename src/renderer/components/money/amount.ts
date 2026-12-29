import { vi } from '../../i18n/vi';

const t = vi.money.amount;
/** No pan costs less than this: a smaller number is one typed without its "k". */
const SMALLEST = 1000;
const UNITS: Record<string, number> = { k: 1e3, nghìn: 1e3, ngàn: 1e3, tr: 1e6, triệu: 1e6 };

/** An amount as the owner types it: "95000", "95.000", "95k", "1,5tr". What has two readings is an error. */
export function readAmount(text: string): { amount: number } | { error: string } {
  const s = text.normalize('NFC').toLowerCase().replace(/[₫đ]\s*$/, '').replace(/\s+/g, '');
  const short = /^(\d+)(?:[.,](\d{1,2}))?(k|nghìn|ngàn|tr|triệu)$/.exec(s);
  if (short) return { amount: Math.round(Number(`${short[1]}.${short[2] ?? 0}`) * UNITS[short[3]!]!) };
  if (!/^(\d+|\d{1,3}(\.\d{3})+|\d{1,3}(,\d{3})+)$/.test(s)) return { error: t.invalid };
  const amount = Number(s.replace(/[.,]/g, ''));
  return amount > 0 && amount < SMALLEST ? { error: t.tooSmall(amount) } : { amount };
}

import type { CostChange, CostInput, CostPriceChange } from '../../../core/finance/types';
import { ALWAYS } from '../../../core/finance/types';
import { vi } from '../../i18n/vi';

const t = vi.money.log;
const money = (n: number): string => `${new Intl.NumberFormat('vi-VN').format(n)} ₫`;
export const longDay = (d: string): string => d.split('-').reverse().join('/');
const monthOf = (d: string): string => longDay(d.slice(0, 7));

function describe(c: CostInput): string[] {
  const owner = c.platform ? vi.platform[c.platform] : c.shopId ? '' : vi.money.costs.shared;
  return [vi.money.costKinds[c.kind], c.spread === 'month' ? t.month(monthOf(c.onDay)) : t.day(longDay(c.onDay)), owner, c.note ?? ''];
}

/** "200.000 ₫ → 250.000 ₫ · Quảng cáo · ngày 10/12/2026 · Shopee": what changed says both values. */
function costText({ was, is }: CostChange): string {
  if (!was || !is) return [money((is ?? was)!.amount), ...describe((is ?? was)!)].filter(Boolean).join(' · ');
  const before = [money(was.amount), ...describe(was)];
  const moved = was.shopId !== is.shopId && Boolean(was.shopId && is.shopId);
  return [money(is.amount), ...describe(is)]
    .map((now, i) => (now === before[i] ? (i === 3 && moved ? t.otherShop : now) : `${before[i] || (i === 3 ? t.oneShop : t.nothing)} → ${now || (i === 3 ? t.oneShop : t.nothing)}`))
    .filter(Boolean)
    .join(' · ');
}

function priceText({ item, was, is, from }: CostPriceChange): string {
  const values = [was === undefined ? null : was === null ? t.unknown : money(was), is === undefined ? null : money(is)].filter((v) => v !== null);
  return [values.join(' → '), from === ALWAYS ? t.always : t.from(longDay(from)), item].join(' · ');
}

/** A change to a cost or a cost price in plain words, or null when the details are about something else. */
export function moneyDetails(details: unknown): string | null {
  if (typeof details !== 'object' || details === null) return null;
  const d = details as { cost?: CostChange; costPrice?: CostPriceChange };
  if (d.cost && (d.cost.was || d.cost.is)) return costText(d.cost);
  if (d.costPrice && typeof d.costPrice.item === 'string') return priceText(d.costPrice);
  return null;
}

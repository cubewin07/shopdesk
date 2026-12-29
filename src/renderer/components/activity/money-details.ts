import { ALWAYS, type CostChange, type CostInput, type CostPriceChange } from '../../../core/finance/types';
import { goodsTotal, type SaleChange, type SaleNote, type StockChange } from '../../../core/store-sales/types';
import { vi } from '../../i18n/vi';
import { longDay } from '../money/cost-item';
import { formatCount, formatVnd } from '../overview/format';

const t = vi.money.log;
const monthOf = (d: string): string => longDay(d.slice(0, 7));

function describe(c: CostInput): string[] {
  const owner = c.platform ? vi.platform[c.platform] : c.shopId ? '' : vi.money.costs.shared;
  return [vi.money.costKinds[c.kind], c.spread === 'month' ? t.month(monthOf(c.onDay)) : t.day(longDay(c.onDay)), owner, c.note ?? ''];
}

/** "200.000 ₫ → 250.000 ₫ · Quảng cáo · ngày 10/12/2026 · Shopee": what changed says both values. */
function costText({ was, is }: CostChange): string {
  if (!was || !is) return [formatVnd((is ?? was)!.amount), ...describe((is ?? was)!)].filter(Boolean).join(' · ');
  const before = [formatVnd(was.amount), ...describe(was)];
  const moved = was.shopId !== is.shopId && Boolean(was.shopId && is.shopId);
  return [formatVnd(is.amount), ...describe(is)]
    .map((now, i) => (now === before[i] ? (i === 3 && moved ? t.otherShop : now) : `${before[i] || (i === 3 ? t.oneShop : t.nothing)} → ${now || (i === 3 ? t.oneShop : t.nothing)}`))
    .filter(Boolean)
    .join(' · ');
}

function priceText({ item, was, is, from }: CostPriceChange): string {
  const values = [was === undefined ? null : was === null ? t.unknown : formatVnd(was), is === undefined ? null : formatVnd(is)].filter((v) => v !== null);
  return [values.join(' → '), from === ALWAYS ? t.always : t.from(longDay(from)), item].join(' · ');
}

const s = vi.store.log;
const NAMED_ITEMS = 2;
function saleText(n: SaleNote): string {
  const items = n.items.slice(0, NAMED_ITEMS).map((i) => `${i.name}${i.variant ? ` (${i.variant})` : ''} × ${i.quantity}`);
  const more = n.items.length - items.length;
  return [formatVnd(goodsTotal(n.items) - n.discount), items.join(', ') + (more > 0 ? ` ${s.more(more)}` : ''), n.discount > 0 && s.discount(formatVnd(n.discount)), vi.store.payments[n.payment].toLocaleLowerCase('vi')].filter(Boolean).join(' · ');
}
const counted = (n: number | null, none: string): string => (n === null ? none : formatCount(n));

/** A change to a cost, a cost price, a sale over the counter or the store's stock in plain words, or null when the details are about something else. */
export function moneyDetails(details: unknown): string | null {
  if (typeof details !== 'object' || details === null) return null;
  const d = details as { cost?: CostChange; costPrice?: CostPriceChange; sale?: SaleChange; stock?: StockChange };
  if (d.cost && (d.cost.was || d.cost.is)) return costText(d.cost);
  if (d.costPrice && typeof d.costPrice.item === 'string') return priceText(d.costPrice);
  if (d.sale && typeof d.sale.id === 'string') return `${d.sale.id}: ${[d.sale.was, d.sale.is].filter((n) => n !== undefined).map(saleText).join(' → ')}`;
  if (d.stock && typeof d.stock.item === 'string') return `${d.stock.item}: ${counted(d.stock.was, s.notCounted)} → ${counted(d.stock.is, s.stopped)}`;
  return null;
}

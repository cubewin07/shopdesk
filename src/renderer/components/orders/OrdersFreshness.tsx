import { useEffect, useState } from 'react';
import { isOnline, type Shop } from '../../../core/domain';
import { ORDERS_STALE_MS } from '../../../core/stats/shop-sync-store';
import { vi } from '../../i18n/vi';
import { useOrderReads } from '../../state/useOrders';
import { shopLabel } from '../shop-display';
import { formatWhen } from './format';

/** Says how current the orders are, so orders that stopped arriving never look like a quiet day. */
export function OrdersFreshness({ shops: every }: { shops: Shop[] }) {
  // The store's sales are typed in here: they are never late.
  const shops = every.filter(isOnline);
  const reads = useOrderReads();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  if (!reads || shops.length === 0) return null;

  const t = vi.orders.freshness;
  const names = (list: Shop[]) => list.map((s) => shopLabel(s, shops)).join(', ');
  const never = shops.filter((s) => !reads.has(s.id));
  const stale = shops.filter((s) => reads.has(s.id) && now - Date.parse(reads.get(s.id)!) > ORDERS_STALE_MS);
  const fresh = shops.flatMap((s) => (never.includes(s) || stale.includes(s) ? [] : [reads.get(s.id)!]));
  return (
    <p data-testid="orders-freshness" className="-mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted">
      {fresh.length > 0 && <span>{t.updated(formatWhen(fresh.reduce((a, b) => (a < b ? a : b)), now))}</span>}
      {stale.map((s) => (
        <span key={s.id} className="font-semibold text-turmeric">
          {t.stale(shopLabel(s, shops), formatWhen(reads.get(s.id)!, now))}
        </span>
      ))}
      {never.length > 0 && <span className="font-semibold text-turmeric">{t.never(names(never))}</span>}
    </p>
  );
}

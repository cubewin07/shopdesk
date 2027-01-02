import { useEffect, useState } from 'react';
import type { Shop } from '../../../core/domain';
import type { PickLine, PickList } from '../../../core/orders/pick-list';
import type { OrderRef } from '../../../core/orders/prep-store';
import { vi } from '../../i18n/vi';
import { formatCount } from '../overview/format';
import { shopLabel } from '../shop-display';
import { numeric, td, th } from '../stock/parts';
import { Dialog } from '../ui/Dialog';

const t = vi.orders.picks;
const codes = (orders: readonly OrderRef[]) => orders.map((o) => `#${o.platformOrderId}`).join(', ');

/** What to take from the shelves for the ticked orders, every shop together. */
export function PickDialog({ orders, shops, onPrepared, onClose }: { orders: OrderRef[]; shops: Shop[]; onPrepared: (orders: OrderRef[]) => Promise<void>; onClose: () => void }) {
  const [list, setList] = useState<PickList | null>(null);
  const [state, setState] = useState<'ready' | 'busy' | 'failed'>('ready');
  // The orders as they were when the dialog opened: a sync behind it must not change what somebody is reading.
  const [asked] = useState(orders);
  useEffect(() => {
    let live = true;
    window.shopdesk.orderWork
      .picks(asked)
      .then((l) => live && setList(l))
      .catch(() => live && setState('failed'));
    return () => void (live = false);
  }, [asked]);
  const act = async (fn: () => Promise<void>) => {
    setState('busy');
    try {
      await fn();
      setState('ready');
    } catch {
      setState('failed');
    }
  };
  const shopOf = (l: PickLine) =>
    [...Map.groupBy(l.orders, (o) => o.shopId)]
      .map(([id, of]) => {
        const shop = shops.find((s) => s.id === id);
        return t.ofShop(shop ? shopLabel(shop, shops) : '', formatCount(of.length));
      })
      .join(', ');
  const nothing = list !== null && list.orders.length === 0;
  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={t.title}
      description={list && !nothing ? t.about(formatCount(list.lines.reduce((n, l) => n + l.quantity, 0)), formatCount(list.orders.length)) : undefined}
      testId="pick-dialog"
      footer={
        <>
          {state === 'failed' && (
            <p role="alert" className="mr-auto font-semibold text-lacquer">
              {t.failed}
            </p>
          )}
          <button type="button" className="btn-secondary min-h-11" onClick={onClose}>
            {t.close}
          </button>
          <button type="button" className="btn-secondary min-h-11" disabled={!list || nothing || state === 'busy'} onClick={() => void act(() => onPrepared(list!.orders).then(onClose))}>
            {vi.orders.prep.set}
          </button>
          <button type="button" data-testid="pick-print" className="btn-primary min-h-11" disabled={!list || nothing || state === 'busy'} onClick={() => void act(() => window.shopdesk.orderWork.print(asked))}>
            {state === 'busy' ? t.printing : t.print}
          </button>
        </>
      }
    >
      {list && (
        <div className="flex flex-col gap-4 pb-1">
          {nothing && <p>{t.empty}</p>}
          {list.lines.length > 0 && (
            <table className="w-full border-collapse text-left text-[14.5px]">
              <thead>
                <tr>
                  <th scope="col" className={th}>{t.goods}</th>
                  <th scope="col" className={`${th} text-right`}>{t.quantity}</th>
                  <th scope="col" className={th}>{t.forOrders}</th>
                </tr>
              </thead>
              <tbody>
                {list.lines.map((l) => (
                  <tr key={l.goodsId ?? `${l.orders[0]!.shopId}|${l.name}|${l.variant}`} data-testid="pick-line" className="border-t border-line align-top">
                    <td className={`${td} [overflow-wrap:anywhere]`}>
                      <span className="block font-semibold">{l.name}</span>
                      <span className="block text-note text-muted">{[l.variant, l.sku, l.goodsId === null && t.unlinked].filter(Boolean).join(' · ')}</span>
                      {l.onHand !== null && l.onHand < l.quantity && <span className="block text-note font-semibold text-lacquer">{t.short(formatCount(Math.max(0, l.onHand)))}</span>}
                    </td>
                    <td className={`${td} ${numeric} text-lg font-bold`}>{formatCount(l.quantity)}</td>
                    <td title={codes(l.orders)} className={`${td} w-[38%] text-note text-muted`}>
                      {shopOf(l)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {list.unnamed.length > 0 && <p className="text-note font-semibold text-turmeric">{t.unnamed(list.unnamed.map((u) => t.unnamedOne(`#${u.platformOrderId}`, formatCount(u.quantity))).join(', '))}</p>}
          {list.left.length > 0 && <p className="text-note text-muted">{t.left(codes(list.left))}</p>}
        </div>
      )}
    </Dialog>
  );
}

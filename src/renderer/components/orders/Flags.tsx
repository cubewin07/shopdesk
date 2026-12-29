import type { ListedOrder, OrderFlag } from '../../../core/orders/orders-store';
import { unusualReason } from '../../../shared/unusual.vi';
import { vi } from '../../i18n/vi';

const t = vi.orders.flags;

/** Why an order is worth a look, in full, each reason with the way to put it aside. */
export function Flags({ order, onDismiss }: { order: Pick<ListedOrder, 'platformOrderId' | 'flags'>; onDismiss: (flag: OrderFlag) => void }) {
  return (
    <ul className="flex flex-col gap-1.5">
      {order.flags.map((f) => (
        <li key={f.reason} data-testid={`flag-${order.platformOrderId}-${f.reason}`} className="flex items-start justify-between gap-3 text-[13px] leading-snug">
          <span className="min-w-0 [overflow-wrap:anywhere]">
            <strong className="font-semibold text-lacquer">{unusualReason[f.reason]}.</strong> {f.detail}
          </span>
          <button
            type="button"
            aria-label={t.dismissOne(unusualReason[f.reason], order.platformOrderId)}
            onClick={(e) => {
              e.stopPropagation();
              onDismiss(f);
            }}
            className="-my-0.5 shrink-0 rounded-md px-1.5 py-0.5 font-semibold text-cobalt hover:bg-cobalt-tint"
          >
            {t.dismiss}
          </button>
        </li>
      ))}
    </ul>
  );
}

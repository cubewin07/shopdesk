import type { OverviewTodo } from '../../../core/stats/overview';
import { vi } from '../../i18n/vi';
import type { OrdersStart } from '../orders/OrdersView';
import type { TabId } from '../PageNav';
import type { StockSection } from '../stock/StockView';
import type { CareSection } from '../reviews/ReviewsView';
import { formatCount } from './format';

const t = vi.overview.todo;

interface TodoProps {
  todo: OverviewTodo;
  onOpenTab: (tab: TabId) => void;
  onOpenOrders: (filter: OrdersStart) => void;
  onOpenShop: (shopId: string) => void;
  onOpenCare: (section: CareSection) => void;
  onOpenStock: (section: StockSection) => void;
  onOpenTracking: () => void;
}

/** Open work over every shop, whatever period and shops the rest of the page shows. */
export function Todo({ todo, onOpenTab, onOpenOrders, onOpenShop, onOpenCare, onOpenStock, onOpenTracking }: TodoProps) {
  // Đơn hàng lists only orders ShopDesk holds. When it can just count them, they are on the shop's own page.
  const openToShip = () => {
    if (todo.toShipAt && todo.toShipOnPlatform === todo.toShip) onOpenShop(todo.toShipAt);
    else onOpenOrders('to_ship');
  };
  return (
    <section aria-label={t.label} className="flex flex-col gap-3">
      <Waiting todo={todo} onOpenTab={onOpenTab} onOpenOrders={onOpenOrders} onOpenToShip={openToShip} onOpenCare={onOpenCare} onOpenStock={onOpenStock} onOpenTracking={onOpenTracking} />
      <UnderWay todo={todo} onOpenOrders={onOpenOrders} />
    </section>
  );
}

/** Orders on their way: said quietly, because they need nothing from the owner. */
function UnderWay({ todo, onOpenOrders }: { todo: OverviewTodo; onOpenOrders: TodoProps['onOpenOrders'] }) {
  const items = [
    { status: 'shipping', n: todo.shipping, onPlatform: todo.shippingOnPlatform },
    { status: 'unpaid', n: todo.unpaid, onPlatform: todo.unpaidOnPlatform },
  ] as const;
  const shown = items.filter((it) => it.n > 0);
  if (shown.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
      {shown.map((it) => {
        const text = t[it.status](formatCount(it.n));
        return (
          <li key={it.status} data-testid={`underway-${it.status}`}>
            {/* Orders ShopDesk can only count are not in Đơn hàng, so there is nothing to open. */}
            {it.onPlatform < it.n ? (
              <button type="button" onClick={() => onOpenOrders(it.status)} className="rounded underline decoration-control underline-offset-4 hover:text-cobalt hover:decoration-cobalt">
                {text}
              </button>
            ) : (
              text
            )}
            {it.onPlatform > 0 && ` (${t.onPlatform(it.onPlatform, it.n)})`}
          </li>
        );
      })}
    </ul>
  );
}

/** Only what is really waiting, each the way to where it is done. Nothing waiting is said in words, not as zeros. */
function Waiting({ todo, onOpenTab, onOpenOrders, onOpenToShip, onOpenCare, onOpenStock, onOpenTracking }: Omit<TodoProps, 'onOpenShop'> & { onOpenToShip: () => void }) {
  const items = [
    { id: 'waitingOwner', n: todo.waitingOwner, urgent: true, open: () => onOpenTab('approvals') },
    { id: 'waitingTooLong', n: todo.waitingTooLong, urgent: true, open: () => onOpenCare('replies') },
    { id: 'cancelRequested', n: todo.cancelRequested, urgent: true, open: () => onOpenOrders('cancel_requested') },
    { id: 'returnsToAnswer', n: todo.business.returnsToAnswer, urgent: true, open: onOpenTracking },
    { id: 'ordersToCheck', n: todo.business.ordersToCheck, urgent: true, open: onOpenTracking },
    { id: 'unusualOrders', n: todo.unusualOrders, urgent: true, open: () => onOpenOrders('unusual') },
    { id: 'badlyRatedProducts', n: todo.badlyRatedProducts, urgent: true, open: () => onOpenCare('ratings') },
    { id: 'listingsToChange', n: todo.business.listingsToChange, urgent: true, open: () => onOpenStock('listings') },
    { id: 'returnsToReceive', n: todo.business.returnsToReceive, urgent: false, open: () => onOpenStock('returns') },
    { id: 'notFromStock', n: todo.business.notFromStock, urgent: false, open: () => onOpenStock('links') },
    { id: 'needsReply', n: todo.needsReply, urgent: false, open: () => onOpenTab('inbox') },
    { id: 'toConfirm', n: todo.toConfirm, urgent: false, open: () => onOpenOrders('to_confirm') },
    { id: 'toShip', n: todo.toShip, urgent: false, open: onOpenToShip },
  ] as const;
  const waiting = items.filter((it) => it.n > 0);
  if (waiting.length === 0) {
    return (
      <p data-testid="todo-none" className="flex items-center gap-3 border-y border-line py-3.5 font-semibold text-jade">
        <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="9.2" />
          <path d="m8.2 12.3 2.6 2.6 5-5.4" />
        </svg>
        {t.none}
      </p>
    );
  }
  return (
    <ul className="border-t border-line">
      {waiting.map((it) => (
        <li key={it.id} className="border-b border-line">
          <button type="button" data-testid={`todo-${it.id}`} onClick={it.open} className="group flex min-h-11 w-full items-center gap-3.5 py-1 text-left font-semibold transition-colors duration-[var(--dur-fast)] hover:text-cobalt">
            <span className={`min-w-8 text-right text-xl leading-none font-semibold ${it.urgent ? 'text-lacquer' : 'text-cobalt'}`}>{formatCount(it.n)}</span>
            <span className="flex min-w-0 flex-1 flex-col">
              {t[it.id]}
              {it.id === 'toShip' && todo.toShipOnPlatform > 0 && <span className="text-note font-normal text-muted">{t.onPlatform(todo.toShipOnPlatform, todo.toShip)}</span>}
            </span>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="mr-1 text-control transition-transform duration-[var(--dur-fast)] group-hover:translate-x-0.5 group-hover:text-cobalt">
              <path d="M9 6l6 6-6 6" />
            </svg>
          </button>
        </li>
      ))}
    </ul>
  );
}

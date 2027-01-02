import type { EventBus } from '../core/events';
import { OwnerAlerts, type OwnerAlertsDeps } from '../core/owner-alerts/owner-alerts';
import type { AlertMessage, DayFigures } from '../core/owner-alerts/types';
import type { Overview } from '../core/stats/overview';

/** What ShopDesk uses of Electron's `Notification`. */
export interface MacNotification {
  on(event: 'click' | 'close' | 'failed', fn: () => void): unknown;
  show(): void;
}

/** macOS keeps notifications for days; holding on to this many is plenty. */
const KEPT = 50;

/** The Mac as an outlet of the alert list: a notification that opens what it is about. */
export function macNotifications(d: { bus: EventBus; create: (text: { title: string; body: string }) => MacNotification; bringForward: () => void; onError: (e: unknown) => void }): (m: AlertMessage) => void {
  // A notification nobody refers to is collected, and its click with it.
  const shown = new Set<MacNotification>();
  return ({ title, body, open }) => {
    const n = d.create({ title, body });
    const done = () => void shown.delete(n);
    n.on('click', () => {
      done();
      d.bringForward();
      d.bus.emit({ type: 'alert.open', target: open });
    });
    n.on('close', done);
    n.on('failed', () => {
      done();
      d.onError(new Error('macOS did not show a notification'));
    });
    shown.add(n);
    for (const old of shown) {
      if (shown.size <= KEPT) break;
      shown.delete(old);
    }
    n.show();
  };
}

/** Today in figures, as Tổng quan counts them. */
export function dayFigures(overview: Pick<Overview, 'report'>): DayFigures {
  const { totals, todo, shops, readUntil, completeFrom } = overview.report({ period: { kind: 'today' } });
  return {
    toShip: todo.toShip,
    toConfirm: todo.toConfirm,
    cancelRequested: todo.cancelRequested,
    sales: shops.some((s) => s.source === 'orders') ? { revenue: totals.revenue, orders: totals.orders, cancelled: totals.cancelled, partial: readUntil !== null || completeFrom !== null } : null,
  };
}

/** The alert list with the Mac as its outlet. Call `start` once everything it asks is wired. */
export function wireOwnerAlerts(d: Omit<OwnerAlertsDeps, 'day'> & { overview: Pick<Overview, 'report'>; show: (m: AlertMessage) => void }): OwnerAlerts {
  const alerts = new OwnerAlerts({ ...d, day: () => dayFigures(d.overview) });
  alerts.onAlert(d.show);
  return alerts;
}

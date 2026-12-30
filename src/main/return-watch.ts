import type { EventBus } from '../core/events';
import type { Deadlines } from '../core/tracking/deadlines';
import type { TrackDetail } from '../core/tracking/tracking';

export const RETURN_LOOK_MS = 5 * 60_000;
const COALESCE_MS = 1_500;
const HOUR = 3_600_000;

/** "2 giờ", "40 phút": rounded down, so nobody counts on time they don't have. */
const left = (ms: number) => (ms >= HOUR ? `${Math.floor(ms / HOUR)} giờ` : `${Math.max(1, Math.floor(ms / 60_000))} phút`);

/** A Mac notification a day and three hours before a return has to be answered. */
export function watchDeadlines(bus: EventBus, read: () => readonly TrackDetail[], d: { deadlines: Deadlines; shopName: (id: string) => string; notify: (title: string, body: string) => void; onError: (e: unknown) => void }): () => void {
  let soon: ReturnType<typeof setTimeout> | null = null;
  const look = () => {
    soon = null;
    try {
      const due = d.deadlines.due(read());
      const first = due[0];
      if (!first) return;
      const order = `đơn #${first.platformOrderId} (${d.shopName(first.shopId)})`;
      if (due.length === 1) d.notify(`Còn ${left(first.leftMs)} để trả lời đơn trả hàng`, `${order[0]!.toUpperCase()}${order.slice(1)}. Mở Tổng quan, phần Theo dõi đơn.`);
      else d.notify(`${due.length} đơn trả hàng sắp hết hạn trả lời`, `Gấp nhất là ${order}, còn ${left(first.leftMs)}. Mở Tổng quan, phần Theo dõi đơn.`);
      d.deadlines.told(due);
    } catch (e) {
      d.onError(e);
    }
  };
  const lookSoon = () => void (soon ??= setTimeout(look, COALESCE_MS));
  const off = bus.on('returns.changed', lookSoon);
  const timer = setInterval(look, RETURN_LOOK_MS);
  lookSoon();
  return () => {
    off();
    clearInterval(timer);
    if (soon) clearTimeout(soon);
  };
}

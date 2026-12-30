import type { Database } from '../store/db';
import type { TrackDetail } from './tracking';

const HOUR = 3_600_000;
/** How long before a deadline the owner is told, the shortest first. */
const TELL_AT = [3, 24] as const;

export interface DueSoon {
  shopId: string;
  platformOrderId: string;
  returnKey: string;
  replyBy: string;
  /** Which of the two warnings this is. */
  hours: (typeof TELL_AT)[number];
  leftMs: number;
}

/** Deadlines to warn about, each once a day before and once shortly before, also when ShopDesk was closed in between. */
export class Deadlines {
  constructor(
    private readonly db: Database,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Soonest first. What has passed already is on the page, not news. */
  due(orders: readonly TrackDetail[]): DueSoon[] {
    const now = this.now().getTime();
    const told = this.db.prepare('SELECT 1 FROM return_alerts WHERE shop_id = ? AND return_key = ? AND reply_by = ? AND hours <= ?');
    return orders
      .flatMap((o) => {
        const open = new Set(o.problems.flatMap((p) => (p.kind === 'reply_due' && p.by ? [p.by] : [])));
        return o.returns.flatMap((r): DueSoon[] => {
          if (!r.replyBy || !open.has(r.replyBy)) return [];
          const leftMs = Date.parse(r.replyBy) - now;
          const hours = TELL_AT.find((h) => leftMs <= h * HOUR);
          if (leftMs <= 0 || hours === undefined || told.get(o.shopId, r.key, r.replyBy, hours)) return [];
          return [{ shopId: o.shopId, platformOrderId: o.platformOrderId, returnKey: r.key, replyBy: r.replyBy, hours, leftMs }];
        });
      })
      .toSorted((a, b) => a.leftMs - b.leftMs);
  }

  told(due: readonly DueSoon[]): void {
    const add = this.db.prepare('INSERT OR IGNORE INTO return_alerts (shop_id, return_key, reply_by, hours, told_at) VALUES (?, ?, ?, ?, ?)');
    for (const d of due) add.run(d.shopId, d.returnKey, d.replyBy, d.hours, this.now().toISOString());
  }
}

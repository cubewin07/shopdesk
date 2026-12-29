import type { EventBus } from '../events';
import { loadPolicy } from '../policy/config';
import type { ReviewsStore } from '../reviews/reviews-store';
import type { Settings } from '../settings';
import type { Database } from '../store/db';
import type { ShopsRepo } from '../store/shops-repo';
import type { ChatSyncStore } from './chat-sync-store';
import type { ReplyStats, Wait } from './replies';
import { isQuiet, serviceSettings } from './service-settings';
import { DAY_MS } from './vn-time';

export const WATCH_EVERY_MS = 60_000;
/** The Mac slept, or something held the app up: nobody was watching in between. */
const GAP_MS = 5 * WATCH_EVERY_MS;

export interface ServiceWatchDeps {
  db: Database;
  bus: EventBus;
  replies: ReplyStats;
  chats: Pick<ChatSyncStore, 'reads'>;
  reviews: ReviewsStore;
  settings: Settings;
  repo: ShopsRepo;
  now?: () => number;
}

/** Warns about buyers who wait too long and products with bad ratings, once each (overview-money design §6). */
export class ServiceWatch {
  private readonly now: () => number;
  private lastCheck: number | null = null;
  /** This start, or the first check after a sleep: a message from before it may be answered by now. */
  private awakeSince: number;
  /** A read of a shop's chats counts from here. After a sleep that is its last check: the read on waking comes before the next one. */
  private readSince: number;
  /** How many late waits the check before saw, to tell when no more are coming in. */
  private lateBefore = 0;

  constructor(private readonly d: ServiceWatchDeps) {
    this.now = d.now ?? Date.now;
    this.awakeSince = this.readSince = this.now();
  }

  /**
   * Buyers over the limit now, longest first, whatever the shop's stage or the hour. One who has been silent
   * for longer than the platform lets a shop answer is left out: nothing can be done there any more.
   */
  waitingTooLong(): Wait[] {
    const now = this.now();
    const { platforms } = loadPolicy();
    const days = (w: Wait) => platforms[this.d.repo.get(w.shopId)?.platform ?? 'fake'].replyWindowDays;
    const longest = Math.max(...Object.values(platforms).map((p) => p.replyWindowDays));
    return this.d.replies.open(now - longest * DAY_MS).filter((w) => now - w.from >= this.limitMs() && now - w.lastAsked < days(w) * DAY_MS);
  }

  badlyRatedProducts() {
    return this.d.reviews.badlyRated(serviceSettings(this.d.settings));
  }

  /** Runs every minute. In quiet hours nothing is said, and it is summed up afterwards. */
  check(): void {
    const now = this.now();
    const slept = this.lastCheck !== null && now - this.lastCheck >= GAP_MS;
    if (slept) {
      this.awakeSince = now;
      this.readSince = this.lastCheck! + 1;
    }
    const since = this.lastCheck !== null && !slept ? this.lastCheck : now;
    this.lastCheck = now;
    if (isQuiet(now, serviceSettings(this.d.settings).quiet)) return;
    this.warnWaiting(since);
    this.warnProducts();
  }

  private limitMs(): number {
    return serviceSettings(this.d.settings).waitMinutes * 60_000;
  }

  /**
   * A buyer who went over the limit while someone was watching is told about at once. The others were found
   * late (a start, quiet hours, a chat just read): they go together, once a check finds no further ones.
   * A wait from before a start or a sleep is held back until that shop's chats were read again.
   */
  private warnWaiting(since: number): void {
    const warned = new Map((this.d.db.prepare('SELECT conversation_id AS id, warned_at AS at FROM wait_warnings').all() as { id: string; at: string }[]).map((w) => [w.id, Date.parse(w.at)]));
    const readAgain = new Set(this.d.chats.reads().flatMap((r) => (Date.parse(r.syncedAt) >= this.readSince ? [r.shopId] : [])));
    const known = this.waitingTooLong().filter((w) => w.from > this.awakeSince || readAgain.has(w.shopId));
    const untold = known.filter((w) => (warned.get(w.conversationId) ?? -Infinity) < w.from);
    const justNow = untold.filter((w) => w.from + this.limitMs() > since);
    const late = untold.filter((w) => !justNow.includes(w));
    for (const w of justNow) this.tell([w]);
    const settled = late.length > 0 && late.length <= this.lateBefore;
    if (settled) this.tell(late);
    this.lateBefore = settled ? 0 : late.length;
  }

  private tell(waits: Wait[]): void {
    const at = new Date(this.now()).toISOString();
    const save = this.d.db.prepare('INSERT INTO wait_warnings (conversation_id, warned_at) VALUES (?, ?) ON CONFLICT (conversation_id) DO UPDATE SET warned_at = excluded.warned_at');
    this.d.db.transaction(() => waits.forEach((w) => save.run(w.conversationId, at)))();
    this.d.bus.emit({
      type: 'buyer.waiting',
      minutes: serviceSettings(this.d.settings).waitMinutes,
      waits: waits.map((w) => ({ shopId: w.shopId, conversationId: w.conversationId, since: new Date(w.from).toISOString() })),
    });
  }

  /** A product is told about again only after it recovered and then got a new low rating. */
  private warnProducts(): void {
    const { db, bus } = this.d;
    const bad = this.badlyRatedProducts();
    const told = new Map((db.prepare('SELECT product_key, active, warned_at FROM product_warnings').all() as { product_key: string; active: number; warned_at: string }[]).map((r) => [r.product_key, r]));
    const news = bad.filter((p) => {
      const before = told.get(p.key);
      return !before || (!before.active && p.lastLowAt > before.warned_at);
    });
    const now = new Date(this.now()).toISOString();
    db.transaction(() => {
      for (const r of told.values()) if (r.active && !bad.some((p) => p.key === r.product_key)) db.prepare('UPDATE product_warnings SET active = 0 WHERE product_key = ?').run(r.product_key);
      for (const p of news)
        db.prepare('INSERT INTO product_warnings (product_key, active, warned_at) VALUES (?, 1, ?) ON CONFLICT (product_key) DO UPDATE SET active = 1, warned_at = excluded.warned_at').run(p.key, now);
    })();
    if (news.length > 0) bus.emit({ type: 'product.badlyRated', products: news });
  }
}

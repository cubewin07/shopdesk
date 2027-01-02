import { loadPolicy } from '../policy/config';
import type { ReviewsStore } from '../reviews/reviews-store';
import type { Settings } from '../settings';
import type { ShopsRepo } from '../store/shops-repo';
import type { ChatSyncStore } from './chat-sync-store';
import type { ReplyStats, Wait } from './replies';
import { serviceSettings } from './service-settings';
import { DAY_MS } from './vn-time';

export const WATCH_EVERY_MS = 60_000;
/** The Mac slept, or something held the app up: nobody was watching in between. */
const GAP_MS = 5 * WATCH_EVERY_MS;

export interface ServiceWatchDeps {
  replies: ReplyStats;
  chats: Pick<ChatSyncStore, 'reads'>;
  reviews: ReviewsStore;
  settings: Settings;
  repo: ShopsRepo;
  now?: () => number;
}

/** A buyer over the limit. `sure`: whether the owner can be told, or an answer may still turn up. */
export interface Watched {
  wait: Wait;
  sure: boolean;
}
const keyOf = (w: Wait) => `${w.conversationId}:${w.from}`;

/** Who waits too long and which products are badly rated (overview-money design §6). Telling is owner-alerts' work. */
export class ServiceWatch {
  private readonly now: () => number;
  private lastCheck: number | null = null;
  /** This start, or the first check after a sleep: a message from before it may be answered by now. */
  private awakeSince: number;
  /** A read of a shop's chats counts from here. After a sleep that is its last check: the read on waking comes before the next one. */
  private readSince: number;
  /** How many late waits the check before saw, to tell when no more are coming in. */
  private lateBefore = 0;
  /** Waits that were sure once. */
  private sure = new Set<string>();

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

  /**
   * Runs every minute. A buyer who went over the limit while someone was watching is sure at once. The others
   * were found late (a start, a sleep, a chat just read): they are sure together, once a check finds no further
   * ones. A wait from before a start or a sleep isn't sure until that shop's chats were read again.
   */
  check(): Watched[] {
    const now = this.now();
    const slept = this.lastCheck !== null && now - this.lastCheck >= GAP_MS;
    if (slept) {
      this.awakeSince = now;
      this.readSince = this.lastCheck! + 1;
      this.sure.clear();
    }
    const since = this.lastCheck !== null && !slept ? this.lastCheck : now;
    this.lastCheck = now;

    const waits = this.waitingTooLong();
    const readAgain = new Set(this.d.chats.reads().flatMap((r) => (Date.parse(r.syncedAt) >= this.readSince ? [r.shopId] : [])));
    const unsure = waits.filter((w) => (w.from > this.awakeSince || readAgain.has(w.shopId)) && !this.sure.has(keyOf(w)));
    const justNow = unsure.filter((w) => w.from + this.limitMs() > since);
    const late = unsure.filter((w) => !justNow.includes(w));
    const settled = late.length > 0 && late.length <= this.lateBefore;
    this.lateBefore = settled ? 0 : late.length;
    const sure = new Set([...justNow, ...(settled ? late : [])].map(keyOf));
    this.sure = new Set(waits.map(keyOf).filter((k) => this.sure.has(k) || sure.has(k)));
    return waits.map((wait) => ({ wait, sure: this.sure.has(keyOf(wait)) }));
  }

  private limitMs(): number {
    return serviceSettings(this.d.settings).waitMinutes * 60_000;
  }
}

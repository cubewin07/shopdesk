import type { Platform } from '../domain';
import type { AppEvent, EventBus } from '../events';
import type { Settings } from '../settings';
import { vnDate } from '../stats/period';
import { ALERT_KINDS, isQuiet, serviceSettings, type AlertKind, type ServiceSettings } from '../stats/service-settings';
import { HOUR_MS } from '../stats/vn-time';
import type { Database } from '../store/db';
import { AlertStore, type Alert } from './alert-store';
import { eveningDue, morningDue, morningIsNear, tomorrowMorning } from './schedule';
import type { AlertMessage, DayFigures, Found, Problem, Source } from './types';
import { alertMessage, eveningMessage, morningMessage, saidTogether, type Context } from './words';

export const ALERT_TICK_MS = 60_000;
/** One thing often brings several events: one look covers them, and what it finds is told together. */
export const ALERT_COALESCE_MS = 1_500;
/** The Mac slept, or something held the app up. */
const GAP_MS = 5 * ALERT_TICK_MS;
/** After a start or a sleep, a summary that is late waits for the shops to be read. */
const SETTLE_MS = 3 * ALERT_TICK_MS;
/** A return is told about right away from this long before its deadline. */
const RETURN_URGENT_MS = 3 * HOUR_MS;

const SEEN = (source: string) => `ownerAlerts.seen.${source}`;
const SUMMED = { morning: 'ownerAlerts.morning', evening: 'ownerAlerts.evening' } as const;

export interface OwnerAlertsDeps {
  db: Database;
  bus: EventBus;
  settings: Settings;
  sources: readonly Source[];
  day: () => DayFigures;
  shopName: (id: string) => string;
  platformOf?: (id: string) => Platform | null;
  onError: (e: unknown) => void;
  now?: () => number;
}

/** Null: it only ever waits for a summary. */
function urgentKind(p: Problem, now: number): AlertKind | null {
  switch (p.kind) {
    case 'return':
      return Date.parse(p.replyBy) - now <= RETURN_URGENT_MS ? 'return' : null;
    case 'order':
      return p.reason === 'low_price' || p.reason === 'large_order' ? 'order' : null;
    case 'stock':
      return p.state === 'sold_out' ? 'stock' : null;
    case 'rated':
      return null;
    case 'shops':
      return 'shop';
    default:
      return p.kind;
  }
}

/** The one list of what needs the owner, and when each outlet is told (owner-alerts design §2, §3). */
export class OwnerAlerts {
  private readonly now: () => number;
  private readonly store: AlertStore;
  private readonly outlets = new Set<(m: AlertMessage) => void>();
  private readonly lastLook = new Map<string, number>();
  /** What each source is unsure of, or wants to wait with, by key. */
  private waits = new Map<string, ReadonlyMap<string, Pick<Found, 'unsure' | 'after'>>>();
  private readonly wanted = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private interval: ReturnType<typeof setInterval> | null = null;
  private off: (() => void) | null = null;
  private lastTick: number;
  private awakeSince: number;

  constructor(private readonly d: OwnerAlertsDeps) {
    this.now = d.now ?? Date.now;
    this.store = new AlertStore(d.db);
    this.lastTick = this.awakeSince = this.now();
  }

  /** `fn` gets every alert and summary from now on. */
  onAlert(fn: (m: AlertMessage) => void): () => void {
    this.outlets.add(fn);
    return () => this.outlets.delete(fn);
  }

  start(): void {
    const now = this.now();
    this.lastTick = this.awakeSince = now;
    this.store.forgetOld(now);
    // The very first start: a summary whose time has passed today isn't owed.
    const s = this.settings();
    if (this.d.settings.get(SUMMED.morning) === null) this.d.settings.set(SUMMED.morning, morningDue(now, s) ? vnDate(now) : '');
    if (this.d.settings.get(SUMMED.evening) === null) this.d.settings.set(SUMMED.evening, eveningDue(now, s) ? vnDate(now) : '');
    this.off = this.d.bus.onAny((e) => this.onEvent(e));
    this.interval = setInterval(() => this.tick(), ALERT_TICK_MS);
    this.tick();
  }

  stop(): void {
    this.off?.();
    if (this.interval) clearInterval(this.interval);
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** Every problem that is open now, the oldest first. */
  open(only: (a: Alert) => boolean = () => true): Problem[] {
    const now = this.now();
    // A deadline that has passed is nobody's work any more, whenever its source looks next.
    return this.store.open().filter(only).flatMap(({ problem }) => (problem.kind === 'return' && Date.parse(problem.replyBy) <= now ? [] : [problem]));
  }

  tick(): void {
    const now = this.now();
    if (now - this.lastTick >= GAP_MS) this.awakeSince = now;
    this.lastTick = now;
    this.look(this.d.sources.filter((s) => now - (this.lastLook.get(s.name) ?? -Infinity) >= s.every).map((s) => s.name));
  }

  /** Asks these sources again, and says what there is to say. */
  look(names: readonly string[] = this.d.sources.map((s) => s.name)): void {
    const now = this.now();
    let changed = false;
    for (const s of this.d.sources.filter((x) => names.includes(x.name))) {
      this.lastLook.set(s.name, now);
      try {
        changed = this.ask(s, now) || changed;
      } catch (e) {
        this.d.onError(e);
      }
    }
    try {
      this.tell(now);
    } catch (e) {
      this.d.onError(e);
    }
    if (changed) this.d.bus.emit({ type: 'alerts.changed' });
  }

  private onEvent(e: AppEvent): void {
    // A shop that is gone takes all its problems along.
    for (const s of this.d.sources) if (e.type === 'shop.removed' || s.on.includes(e.type)) this.wanted.add(s.name);
    if (this.wanted.size === 0) return;
    this.timer ??= setTimeout(() => {
      this.timer = null;
      const names = [...this.wanted];
      this.wanted.clear();
      this.look(names);
    }, ALERT_COALESCE_MS);
  }

  private ask(s: Source, now: number): boolean {
    let found: Found[] | null = s.read();
    if (!found) return false;
    if (s.firstIsOld && this.d.settings.get(SEEN(s.name)) === null) {
      found = found.map((f) => ({ ...f, old: true }));
      this.d.settings.set(SEEN(s.name), '1');
    }
    this.waits.set(s.name, new Map(found.map((f) => [f.key, f])));
    return this.store.take(s.name, found, now);
  }

  private tell(now: number): void {
    const s = this.settings();
    const c: Context = { now, shopName: this.d.shopName, platformOf: this.d.platformOf ?? (() => null), waitMinutes: s.waitMinutes };
    this.sumUp(now, s, c);

    const due = this.store.open().flatMap((alert) => {
      const kind = urgentKind(alert.problem, now);
      if (kind === null || alert.told || (alert.notBefore ?? 0) > now || this.wait(alert.key)?.unsure || !this.lasts(alert, now)) return [];
      return [{ alert, kind }];
    });
    const silent = due.filter((a) => !s.alerts[a.kind]);
    if (silent.length > 0) this.store.told(silent.map((a) => a.alert), now);
    const wanted = due.filter((a) => s.alerts[a.kind]);
    if (isQuiet(now, s.quiet)) {
      const fresh = wanted.filter((a) => !a.alert.held);
      if (fresh.length > 0) this.store.hold(fresh.map((a) => a.alert));
      return;
    }
    const waitForSummary = !this.summed('morning', now) && morningIsNear(now, s);
    for (const kind of ALERT_KINDS) {
      const together = Map.groupBy(wanted.filter((a) => a.kind === kind && !(a.alert.held && waitForSummary)).map((a) => a.alert), (a) => saidTogether(a.problem));
      for (const group of together.values()) this.say(alertMessage(kind, group.map((a) => a.problem), c), group, now);
    }
  }

  private sumUp(now: number, s: ServiceSettings, c: Context): void {
    const late = now - this.awakeSince < SETTLE_MS;
    if (late) return;
    if (morningDue(now, s) && !this.summed('morning', now)) {
      const message = morningMessage(this.open((a) => this.lasts(a, now)), this.d.day(), now);
      this.d.settings.set(SUMMED.morning, vnDate(now));
      this.say(message, this.store.open().filter((a) => a.held), now);
    }
    if (eveningDue(now, s) && !this.summed('evening', now)) {
      const message = eveningMessage(this.open(), this.d.day(), tomorrowMorning(now, s), c);
      this.d.settings.set(SUMMED.evening, vnDate(now));
      this.say(message, [], now);
    }
  }

  /** Remembered first: a crash may lose an alert, but never repeats one. */
  private say(message: AlertMessage, about: readonly Alert[], now: number): void {
    if (about.length > 0) this.store.told(about, now);
    for (const outlet of this.outlets) {
      try {
        outlet(message);
      } catch (e) {
        this.d.onError(e);
      }
    }
  }

  private summed(which: keyof typeof SUMMED, now: number): boolean {
    return this.d.settings.get(SUMMED[which]) === vnDate(now);
  }

  private wait(key: string): Pick<Found, 'unsure' | 'after'> | undefined {
    for (const keys of this.waits.values()) if (keys.has(key)) return keys.get(key);
    return undefined;
  }

  /** Open long enough to be worth a word. The time the Mac slept doesn't count. */
  private lasts(a: Alert, now: number): boolean {
    return now - Math.max(a.openedAt, this.awakeSince) >= (this.wait(a.key)?.after ?? 0);
  }

  private settings(): ServiceSettings {
    return serviceSettings(this.d.settings);
  }
}

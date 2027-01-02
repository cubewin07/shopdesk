import { beforeEach, describe, expect, test } from 'vitest';
import type { Review, Sender } from '../../connectors/types';
import { EventBus, type AppEvent } from '../events';
import { InboxStore } from '../inbox/inbox-store';
import { ReviewsStore } from '../reviews/reviews-store';
import { Settings } from '../settings';
import { openDb, type Database } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { ChatSyncStore } from './chat-sync-store';
import { ReplyStats } from './replies';
import { DEFAULT_SERVICE_SETTINGS, saveServiceSettings } from './service-settings';
import { ServiceWatch, WATCH_EVERY_MS } from './service-watch';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const vn = (time: string, day = 22) => Date.parse(`2026-12-${day}T${time}:00.000+07:00`);
const iso = (t: number) => new Date(t).toISOString();

let db: Database;
let repo: ShopsRepo;
let inbox: InboxStore;
let reviews: ReviewsStore;
let settings: Settings;
let watch: ServiceWatch;
let told: AppEvent[];
let shop: string;
let now: number;
let n: number;

const start = () => {
  const bus = new EventBus();
  told = [];
  bus.onAny((e) => told.push(e));
  reviews = new ReviewsStore(db, () => now);
  const chatSync = new ChatSyncStore(db);
  return new ServiceWatch({ db, bus, replies: new ReplyStats(db, chatSync), chats: chatSync, reviews, settings, repo, now: () => now });
};
/** The shop's chats are read again, as after a start or wake. */
const read = (id = shop) => new ChatSyncStore(db).start(id, new Date(now))([]);
beforeEach(() => {
  n = 0;
  now = vn('09:00');
  db = openDb(':memory:');
  repo = new ShopsRepo(db);
  shop = repo.create({ platform: 'shopee', displayName: 'A' }).id;
  inbox = new InboxStore(db);
  settings = new Settings(db, new EventBus());
  saveServiceSettings(settings, { ...DEFAULT_SERVICE_SETTINGS, waitMinutes: 30 });
  watch = start();
  read();
});

const say = (chat: string, sender: Sender = 'buyer', at = now) =>
  inbox.ingestMessage(shop, { platformMessageId: `m${++n}`, platformConversationId: chat, sender, kind: 'text', text: 'Còn nồi 24 không shop', sentAt: iso(at + n - 1) }).conversationId;
/** Lets the minutes pass, checking in each. */
const run = (ms: number) => {
  for (const end = now + ms; now < end; ) {
    now += WATCH_EVERY_MS;
    watch.check();
  }
};
const chats = () => told.flatMap((e) => (e.type === 'buyer.waiting' ? [e.waits.map((w) => w.conversationId)] : []));

describe('a buyer waiting too long', () => {
  test('is told about once, when the limit is reached, whatever the shop’s stage', () => {
    repo.update(shop, { mode: 'off' });
    watch.check();
    const chat = say('c1');
    run(29 * MIN);
    expect(watch.waitingTooLong()).toEqual([]);
    expect(told).toEqual([]);
    run(MIN);
    expect(watch.waitingTooLong()).toMatchObject([{ conversationId: chat }]);
    expect(told).toEqual([{ type: 'buyer.waiting', minutes: 30, waits: [{ shopId: shop, conversationId: chat, since: iso(vn('09:00')) }] }]);
    say('c1');
    run(3 * HOUR);
    expect(told).toHaveLength(1);
  });

  test('an answer ends it, and the next wait is told about again', () => {
    watch.check();
    const chat = say('c1');
    run(31 * MIN);
    say('c1', 'seller_human');
    run(MIN);
    expect(watch.waitingTooLong()).toEqual([]);
    say('c1');
    run(31 * MIN);
    expect(chats()).toEqual([[chat], [chat]]);
  });

  test('two buyers over the limit in the same minute are two warnings', () => {
    watch.check();
    const both = [say('c1'), say('c2')];
    run(31 * MIN);
    expect(chats()).toEqual([[both[0]], [both[1]]]);
  });

  test('uses the limit from Cài đặt', () => {
    saveServiceSettings(settings, { ...DEFAULT_SERVICE_SETTINGS, waitMinutes: 10 });
    watch.check();
    say('c1');
    run(10 * MIN);
    expect(told).toMatchObject([{ minutes: 10 }]);
  });
});

describe('summed up in one warning', () => {
  test('after quiet hours: nothing at night, then all of them together', () => {
    now = vn('21:50');
    watch.check();
    const [a, b] = [say('c1'), say('c2')];
    run(vn('06:59', 23) - now);
    expect(told).toEqual([]);
    expect(watch.waitingTooLong()).toHaveLength(2);
    run(5 * MIN);
    expect(chats()).toEqual([[a, b]]);
  });

  test('after a restart, once the chats have all been read, and not those already told about', () => {
    watch.check();
    const known = say('c0');
    run(31 * MIN);
    expect(chats()).toEqual([[known]]);

    watch = start();
    now += 2 * HOUR;
    const late = [say('c1', 'buyer', now - HOUR)];
    read();
    watch.check();
    late.unshift(say('c2', 'buyer', now - 90 * MIN));
    run(10 * MIN);
    expect(chats()).toEqual([late]);
  });

  test('after the Mac slept', () => {
    watch.check();
    const both = [say('c1'), say('c2')];
    now += 6 * HOUR;
    read();
    run(3 * MIN);
    expect(chats()).toEqual([both]);
  });

  test('never from what was known before a start or a sleep: first the chats of that shop are read again', () => {
    const other = repo.create({ platform: 'tiktok', displayName: 'B' }).id;
    run(MIN);
    now += 20_000;
    say('c1'); // between the last check and the sleep
    now += 6 * HOUR; // asleep; meanwhile someone answered on the phone
    run(10 * MIN);
    expect(told).toEqual([]);
    read(other);
    run(10 * MIN);
    expect(told).toEqual([]);
    const fresh = say('c2'); // a new message comes in by itself, so its wait is certain
    run(31 * MIN);
    expect(chats()).toEqual([[fresh]]);
    inbox.ingestMessage(shop, { platformMessageId: 'phone', platformConversationId: 'c1', sender: 'seller_human', kind: 'text', text: 'Dạ còn ạ', sentAt: iso(vn('09:20')) });
    read();
    run(10 * MIN);
    expect(chats()).toEqual([[fresh]]);

    const waiting = say('c3');
    now += MIN;
    watch = start(); // ShopDesk starts again
    now += 40 * MIN;
    run(5 * MIN);
    expect(told).toEqual([]);
    read();
    run(5 * MIN);
    expect(chats()).toEqual([[waiting]]);
  });
});

test('a buyer the platform no longer lets the shop answer is left out', () => {
  say('old', 'buyer', now - 8 * DAY);
  const chat = say('c1', 'buyer', now - 6 * DAY);
  expect(watch.waitingTooLong().map((w) => w.conversationId)).toEqual([chat]);
});

describe('badly rated products', () => {
  const rate = (rating: number, productName = 'Chảo vân đá', over: Partial<Review> = {}) =>
    reviews.record(shop, [{ platformOrderId: `o${++n}`, platformProductId: productName, productName, rating, comment: '', replied: false, createdAt: iso(now), ...over }], { from: iso(now - 90 * DAY), at: iso(now), full: true });
  const products = () => told.flatMap((e) => (e.type === 'product.badlyRated' ? [e.products.map((p) => p.name)] : []));

  test('told about once, not at one or two low ratings', () => {
    rate(1);
    rate(2);
    run(2 * MIN);
    expect(products()).toEqual([]);
    rate(1);
    run(MIN);
    expect(watch.badlyRatedProducts()).toMatchObject([{ low: 3, total: 3 }]);
    rate(1);
    run(HOUR);
    watch = start();
    run(HOUR);
    expect(products()).toEqual([]);
    expect(watch.badlyRatedProducts()).toHaveLength(1);
  });

  test('several found together are one warning', () => {
    for (const name of ['Chảo vân đá', 'Nồi inox']) for (let i = 0; i < 3; i++) rate(1, name);
    run(2 * MIN);
    expect(products()).toEqual([['Chảo vân đá', 'Nồi inox']]);
  });

  test('again only when it recovered and then got another low rating', () => {
    for (let i = 0; i < 3; i++) rate(1);
    run(MIN);
    for (let i = 0; i < 13; i++) rate(5); // 3 of 16: under 20%
    run(MIN);
    expect(watch.badlyRatedProducts()).toEqual([]);
    saveServiceSettings(settings, { ...DEFAULT_SERVICE_SETTINGS, lowShare: 10 });
    run(MIN);
    expect(watch.badlyRatedProducts()).toHaveLength(1);
    expect(products()).toHaveLength(1);
    saveServiceSettings(settings, DEFAULT_SERVICE_SETTINGS);
    run(MIN);
    rate(1);
    run(MIN);
    expect(products()).toHaveLength(2);
  });

  test('not at night', () => {
    now = vn('23:00');
    for (let i = 0; i < 3; i++) rate(1);
    run(HOUR);
    expect(products()).toEqual([]);
    run(vn('07:01', 23) - now);
    expect(products()).toHaveLength(1);
  });
});

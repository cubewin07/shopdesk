import { beforeEach, describe, expect, test } from 'vitest';
import type { Sender } from '../../connectors/types';
import { EventBus } from '../events';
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
/** The chats that became sure, check by check; and those that are sure now. */
let sure: string[][];
let last: string[];
let shop: string;
let now: number;
let n: number;

const start = () => {
  reviews = new ReviewsStore(db, () => now);
  const chatSync = new ChatSyncStore(db);
  return new ServiceWatch({ replies: new ReplyStats(db, chatSync), chats: chatSync, reviews, settings, repo, now: () => now });
};
/** The shop's chats are read again, as after a start or wake. */
const read = (id = shop) => new ChatSyncStore(db).start(id, new Date(now))([]);
beforeEach(() => {
  n = 0;
  sure = [];
  last = [];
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
const check = () => {
  const now = watch.check().flatMap((w) => (w.sure ? [w.wait.conversationId] : []));
  const fresh = now.filter((id) => !last.includes(id));
  if (fresh.length > 0) sure.push(fresh);
  last = now;
};
/** Lets the minutes pass, checking in each. */
const run = (ms: number) => {
  for (const end = now + ms; now < end; ) {
    now += WATCH_EVERY_MS;
    check();
  }
};

describe('a buyer waiting too long', () => {
  test('is sure when the limit is reached, whatever the shop’s stage, and stays so', () => {
    repo.update(shop, { mode: 'off' });
    check();
    const chat = say('c1');
    run(29 * MIN);
    expect(watch.waitingTooLong()).toEqual([]);
    expect(sure).toEqual([]);
    run(MIN);
    expect(watch.check()).toMatchObject([{ sure: true, wait: { shopId: shop, conversationId: chat, from: vn('09:00') } }]);
    say('c1');
    run(3 * HOUR);
    expect(sure).toEqual([[chat]]);
    expect(last).toEqual([chat]);
  });

  test('an answer ends it, and the next wait is another one', () => {
    check();
    const chat = say('c1');
    run(31 * MIN);
    say('c1', 'seller_human');
    run(MIN);
    expect(watch.waitingTooLong()).toEqual([]);
    say('c1');
    run(31 * MIN);
    expect(sure).toEqual([[chat], [chat]]);
  });

  test('uses the limit from Cài đặt', () => {
    saveServiceSettings(settings, { ...DEFAULT_SERVICE_SETTINGS, waitMinutes: 10 });
    check();
    say('c1');
    run(10 * MIN);
    expect(sure).toHaveLength(1);
  });

  test('one the platform no longer lets the shop answer is left out', () => {
    say('old', 'buyer', now - 8 * DAY);
    const chat = say('c1', 'buyer', now - 6 * DAY);
    expect(watch.waitingTooLong().map((w) => w.conversationId)).toEqual([chat]);
  });
});

describe('found late: sure together, once no more turn up', () => {
  test('after a restart, when the chats have all been read', () => {
    watch = start();
    now += 2 * HOUR;
    const late = [say('c1', 'buyer', now - HOUR)];
    read();
    check();
    expect(sure).toEqual([]);
    late.unshift(say('c2', 'buyer', now - 90 * MIN));
    run(10 * MIN);
    expect(sure).toEqual([late]);
  });

  test('after the Mac slept', () => {
    check();
    const both = [say('c1'), say('c2')];
    now += 6 * HOUR;
    read();
    run(3 * MIN);
    expect(sure).toEqual([both]);
  });

  test('never from what was known before a start or a sleep: first the chats of that shop are read again', () => {
    const other = repo.create({ platform: 'tiktok', displayName: 'B' }).id;
    run(MIN);
    now += 20_000;
    say('c1'); // between the last check and the sleep
    now += 6 * HOUR; // asleep; meanwhile someone answered on the phone
    run(10 * MIN);
    expect(sure).toEqual([]);
    expect(watch.waitingTooLong()).toHaveLength(1);
    read(other);
    run(10 * MIN);
    expect(sure).toEqual([]);
    const fresh = say('c2'); // a new message comes in by itself, so its wait is certain
    run(31 * MIN);
    expect(sure).toEqual([[fresh]]);
    inbox.ingestMessage(shop, { platformMessageId: 'phone', platformConversationId: 'c1', sender: 'seller_human', kind: 'text', text: 'Dạ còn ạ', sentAt: iso(vn('09:20')) });
    read();
    run(10 * MIN);
    expect(sure).toEqual([[fresh]]);

    const waiting = say('c3');
    now += MIN;
    watch = start(); // ShopDesk starts again
    last = [];
    now += 40 * MIN;
    run(5 * MIN);
    expect(sure).toEqual([[fresh]]);
    read();
    run(5 * MIN);
    expect(sure.slice(1)).toEqual([[fresh, waiting]]);
  });
});

test('a product is badly rated from three low ratings on that are a fifth of all', () => {
  const rate = (rating: number) =>
    reviews.record(shop, [{ platformOrderId: `o${++n}`, platformProductId: 'p', productName: 'Chảo vân đá', rating, comment: '', replied: false, createdAt: iso(now) }], { from: iso(now - 90 * DAY), at: iso(now), full: true });
  rate(1);
  rate(2);
  expect(watch.badlyRatedProducts()).toEqual([]);
  rate(1);
  expect(watch.badlyRatedProducts()).toMatchObject([{ low: 3, total: 3 }]);
  for (let i = 0; i < 13; i++) rate(5); // 3 of 16: under 20%
  expect(watch.badlyRatedProducts()).toEqual([]);
  saveServiceSettings(settings, { ...DEFAULT_SERVICE_SETTINGS, lowShare: 10 });
  expect(watch.badlyRatedProducts()).toHaveLength(1);
});

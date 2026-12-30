import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { MessageKind, Sender } from '../../connectors/types';
import { replyFixture } from '../replies/test-helpers';
import { ChatSyncStore } from './chat-sync-store';
import { ReplyStats } from './replies';
import type { FigureScope } from './sources';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
// 22/12 08:00 in Vietnam
const START = Date.parse('2026-12-22T01:00:00.000Z');
const at = (t: number) => new Date(t).toISOString();

let f: ReturnType<typeof replyFixture>;
let stats: ReplyStats;
let n: number;

beforeEach(() => {
  n = 0;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(START);
  f = replyFixture();
  const chats = new ChatSyncStore(f.db);
  chats.start(f.shop.id)([{ lastMessageAt: at(START - 30 * DAY) }]);
  stats = new ReplyStats(f.db, chats);
});
afterEach(() => void vi.useRealTimers());

const later = (ms: number) => void vi.setSystemTime(Date.now() + ms);
/** A message arriving now. */
const say = (sender: Sender, text: string | null = 'Nồi này dùng bếp từ được không', chat = 'c1', id = `x${++n}`, shopId = f.shop.id, kind: MessageKind = 'text') =>
  f.inbox.ingestMessage(shopId, { platformMessageId: id, platformConversationId: chat, sender, kind, text, sentAt: at(Date.now()) }).conversationId;
/** What the outbox does once a reply is out: the platform shows it as a person's, under its own id or ours. */
const deliver = (knowsId = true) => {
  for (let item = f.outbox.next(f.shop.id); item; item = f.outbox.next(f.shop.id)) {
    const id = `out${++n}`;
    say('seller_human', item.text, item.platformConversationId, id);
    f.outbox.markSent(item.id, knowsId ? id : `sm-send:${n}`);
  }
};
const scope = (over: Partial<FigureScope> = {}): FigureScope => ({ from: START - DAY, to: Date.now() + 1, shopIds: [f.shop.id], everything: true, ...over });
const figures = (over: Partial<FigureScope> = {}) => stats.replies(scope(over))!;

describe('a wait', () => {
  test('runs from the first unanswered message to the first reply', () => {
    say('buyer');
    later(4 * MIN);
    say('buyer', 'Shop ơi');
    later(2 * MIN);
    say('seller_human', 'Dạ được ạ');
    later(MIN);
    say('seller_human', 'Mình lấy size nào ạ');
    expect(figures()).toMatchObject({ asked: 1, answered: 1, medianMs: 6 * MIN, averageMs: 6 * MIN, people: { answered: 1, medianMs: 6 * MIN }, claude: { answered: 0, medianMs: null } });
  });

  test('a platform bot and a system message are not a reply', () => {
    say('buyer');
    later(MIN);
    say('platform_bot', 'Shop sẽ trả lời sớm');
    say('system', 'Đã mở cuộc trò chuyện');
    expect(figures()).toMatchObject({ asked: 1, answered: 0, medianMs: null, averageMs: null });
    expect(stats.open(0)).toMatchObject([{ from: START, until: null }]);
    later(9 * MIN);
    say('seller_human', 'Dạ được ạ');
    expect(figures().medianMs).toBe(10 * MIN);
  });

  test('median and average over several waits', () => {
    [1, 2, 3, 30].forEach((minutes, i) => {
      say('buyer', undefined, `c${i}`);
      later(minutes * MIN);
      say('seller_human', 'Dạ', `c${i}`);
    });
    expect(figures()).toMatchObject({ asked: 4, answered: 4, medianMs: 2.5 * MIN, averageMs: 9 * MIN });
  });

  test('belongs to the period in which the buyer asked, also when the answer came later', () => {
    say('buyer');
    later(2 * HOUR);
    say('seller_human', 'Dạ được ạ');
    expect(figures({ to: START + HOUR })).toMatchObject({ asked: 1, answered: 1 });
    expect(figures({ from: START + HOUR })).toMatchObject({ asked: 0, answered: 0, medianMs: null });
  });
});

describe('a closing word after the shop spoke', () => {
  const answered = () => {
    say('buyer');
    later(MIN);
    say('seller_human', 'Dạ được ạ');
    later(MIN);
  };

  test('asks for nothing; a real message after it is a wait from then on', () => {
    answered();
    say('buyer', 'Ok cảm ơn shop 😊');
    say('buyer', null, 'c1', 'sticker', f.shop.id, 'sticker');
    expect(figures()).toMatchObject({ asked: 1, answered: 1 });
    expect(stats.open(0)).toEqual([]);
    later(DAY);
    say('buyer', 'Shop ơi còn nồi 24 không');
    expect(stats.open(0)).toMatchObject([{ from: Date.now() }]);
    later(2 * MIN);
    say('seller_human', 'Dạ còn ạ');
    expect(figures()).toMatchObject({ asked: 2, answered: 2, averageMs: 1.5 * MIN });
  });

  test('changes nothing for a buyer who already waits, or who starts with it', () => {
    say('buyer', 'ok');
    expect(stats.open(0)).toMatchObject([{ from: START }]);
    say('buyer', undefined, 'c2');
    later(5 * MIN);
    say('buyer', 'cảm ơn shop', 'c2');
    expect(stats.open(0).map((w) => [w.from, w.lastAsked]).sort()).toEqual([[START, START], [START, START + 5 * MIN]]);
  });

  test.each(['ok?', '?', 'ok vậy lấy 2 cái', 'cảm ơn shop, giao trước thứ 6 nhé'])('not when there is more to it: %s', (text) => {
    answered();
    say('buyer', text);
    expect(stats.open(0)).toHaveLength(1);
  });
});

describe('the "please wait" message', () => {
  const waitForOwner = () => {
    const chat = say('buyer', 'Nồi bị móp, em muốn hoàn tiền');
    expect(f.replies.sendReply({ conversationId: chat, text: 'Dạ shop xin lỗi ạ', basedOnMessageId: `x${n}` })).toMatchObject({ status: 'escalated' });
    later(10 * MIN);
    expect(f.replies.sendDueHolding()).toBe(1);
    return chat;
  };

  test.each([true, false])('does not end the wait (platform id known: %s)', (knowsId) => {
    const chat = waitForOwner();
    deliver(knowsId);
    expect(f.inbox.messages(chat).at(-1)).toMatchObject({ sender: 'seller_human' });
    expect(figures()).toMatchObject({ asked: 1, answered: 0, claude: { answered: 0 }, people: { answered: 0 } });
    expect(stats.open(0)).toMatchObject([{ conversationId: chat, from: START }]);

    later(20 * MIN);
    f.replies.act(f.escalations.pendingFor(chat)!.id, 'send');
    deliver(knowsId);
    expect(figures()).toMatchObject({ asked: 1, answered: 1, medianMs: 30 * MIN, people: { answered: 1 } });
    expect(stats.open(0)).toEqual([]);
  });

  test('the buyer still waits after the draft expired, though the inbox shows our message last', () => {
    const chat = waitForOwner();
    deliver();
    later(13 * HOUR);
    f.replies.expireStale(12 * HOUR);
    expect(f.inbox.get(chat)).toMatchObject({ needsReply: false, state: 'open' });
    expect(stats.open(0)).toMatchObject([{ conversationId: chat }]);
  });
});

describe('Claude and people apart', () => {
  test.each([
    ['send_failed', "status = 'failed', error = 'send_failed'"],
    ['verification_required', "status = 'failed', error = 'verification_required'"],
    ['superseded between two tries', "status = 'superseded'"],
  ])('Claude’s reply that reached the buyer though it ended as %s', (_name, ended) => {
    const chat = say('buyer');
    expect(f.outbox.enqueue({ conversationId: chat, text: 'Dạ dùng được ạ', origin: 'ai_auto', basedOnMessageId: `x${n}` })).toMatchObject({ status: 'queued' });
    later(2 * MIN);
    const item = f.outbox.next(f.shop.id)!;
    f.db.exec(`UPDATE outbox SET ${ended}, attempts = 1 WHERE id = '${item.id}'`);
    say('seller_human', item.text);
    expect(figures()).toMatchObject({ claude: { answered: 1 }, people: { answered: 0 } });
  });

  test('Claude’s own reply, though the platform calls it a person’s', () => {
    const chat = say('buyer');
    later(MIN);
    expect(f.replies.sendReply({ conversationId: chat, text: 'Dạ dùng được ạ', basedOnMessageId: `x${n}` })).toMatchObject({ status: 'sent' });
    deliver(false);
    later(MIN);
    say('buyer', undefined, 'c2');
    later(5 * MIN);
    say('seller_human', 'Dạ được nhé', 'c2');
    expect(figures()).toMatchObject({ asked: 2, answered: 2, claude: { answered: 1, medianMs: MIN }, people: { answered: 1, medianMs: 5 * MIN } });
  });
});

describe('left out', () => {
  test('chats that are not with a buyer', () => {
    f.buyer('Gói quảng cáo giảm 50%', 'ads', 'non_buyer');
    expect(figures()).toMatchObject({ asked: 0 });
    expect(stats.open(0)).toEqual([]);
  });

  test('a wait marked as handled; the answered ones of that chat still count, and a new question is a new wait', () => {
    say('buyer');
    later(MIN);
    say('seller_human', 'Dạ được ạ');
    later(MIN);
    const chat = say('buyer', 'Mai mình qua lấy nhé');
    later(MIN);
    f.replies.markHandled(chat);
    expect(figures()).toMatchObject({ asked: 1, answered: 1 });
    expect(stats.open(0)).toEqual([]);

    later(3 * HOUR);
    say('buyer', 'Shop ơi còn nồi 24 không');
    expect(stats.open(0)).toMatchObject([{ from: Date.now() }]);
    later(2 * MIN);
    say('seller_human', 'Dạ còn ạ');
    expect(figures()).toMatchObject({ asked: 2, answered: 2, averageMs: 1.5 * MIN });
  });

  test('a chat put aside without a mark (no longer reachable) and a removed shop', () => {
    const chat = say('buyer');
    f.inbox.setState(chat, 'handled');
    expect(figures()).toMatchObject({ asked: 0 });
    say('buyer', undefined, 'c2');
    expect(figures()).toMatchObject({ asked: 1 });
    f.repo.remove(f.shop.id);
    expect(stats.open(0)).toEqual([]);
  });

  test('buyers silent for too long are not in the open waits', () => {
    say('buyer');
    later(8 * DAY);
    expect(stats.open(Date.now() - 7 * DAY)).toEqual([]);
    expect(stats.open(Date.now() - 9 * DAY)).toHaveLength(1);
  });
});

describe('what is not known', () => {
  test('no shop with readable chats is null, not 0; a mix names the shop that is missing', () => {
    const lazada = f.repo.create({ platform: 'lazada', displayName: 'Laz' }).id;
    expect(stats.replies(scope({ shopIds: [lazada] }))).toBeNull();
    expect(stats.replies(scope({ shopIds: [] }))).toBeNull();
    expect(figures({ shopIds: [f.shop.id, lazada] })).toMatchObject({ asked: 0, unread: [lazada], completeFrom: null });
  });

  test('a period that starts before the first read says from when it is complete', () => {
    expect(figures({ from: START - 60 * DAY }).completeFrom).toBe(at(START - 30 * DAY));
  });
});

test('by shop, by column and by hour of the day in Vietnam', () => {
  const other = f.repo.create({ platform: 'lazada', displayName: 'Laz' }).id;
  say('buyer');
  say('buyer', 'Shop ơi');
  later(2 * MIN);
  say('seller_human', 'Dạ');
  later(3 * HOUR);
  say('buyer');
  const edges = [START - DAY, START, START + DAY, START + 2 * DAY];
  const r = stats.report(scope({ shopIds: [f.shop.id, other] }), edges);
  expect(r.total).toMatchObject({ received: 3, figures: { asked: 2, answered: 1, unread: [other] } });
  expect(r.shops).toMatchObject([{ shopId: f.shop.id, count: { received: 3 } }, { shopId: other, count: null }]);
  expect(r.columns.map((c) => c.count && [c.count.received, c.count.figures.asked])).toEqual([[0, 0], [3, 2], null]);
  expect(r.hours).toHaveLength(24);
  expect(r.hours.flatMap((h, hour) => (h.received ? [[hour, h.received, h.figures.medianMs]] : []))).toEqual([
    [8, 2, 2 * MIN],
    [11, 1, null],
  ]);
});

test('figures follow the data at once', () => {
  say('buyer');
  expect(figures().answered).toBe(0);
  later(MIN);
  say('seller_human', 'Dạ');
  expect(figures().answered).toBe(1);
});

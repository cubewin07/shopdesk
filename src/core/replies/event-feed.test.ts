import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { EventFeed } from './event-feed';
import { replyFixture } from './test-helpers';

let f: ReturnType<typeof replyFixture>;
let feed: EventFeed;

beforeEach(() => {
  vi.useFakeTimers();
  f = replyFixture();
  feed = new EventFeed(f.bus, { inbox: f.inbox, escalations: f.escalations });
});
afterEach(() => {
  feed.dispose();
  vi.useRealTimers();
});

const buyerLive = (text: string) => {
  const b = f.buyer(text);
  f.bus.emit({ type: 'inbox.updated', shopId: f.shop.id, conversationId: b.conversationId, live: true });
  return b;
};

describe('EventFeed', () => {
  test('an event before wait returns immediately with a new cursor', async () => {
    const start = feed.cursor();
    const b = buyerLive('alo');
    const r = await feed.wait(start, 50_000);
    expect(r).toEqual({ cursor: expect.any(String), reset: false, events: [{ kind: 'buyer_message', shopId: f.shop.id, conversationId: b.conversationId }] });
    expect(r.cursor).not.toBe(start);
  });

  test('a message in a non-buyer conversation (an ad, a voucher) never wakes Claude', async () => {
    const start = feed.cursor();
    const promo = f.buyer('Giảm 50% hôm nay!', 'c9', 'non_buyer');
    f.bus.emit({ type: 'inbox.updated', shopId: f.shop.id, conversationId: promo.conversationId, live: true });
    const p = feed.wait(start, 1000);
    await vi.advanceTimersByTimeAsync(1000);
    expect((await p).events).toEqual([]);
  });

  test('a buyer message a template already answered does not wake Claude', async () => {
    const skipping = new EventFeed(f.bus, { inbox: f.inbox, escalations: f.escalations, skipBuyerMessage: () => true });
    const start = skipping.cursor();
    buyerLive('phí ship bao nhiêu');
    const p = skipping.wait(start, 10);
    await vi.advanceTimersByTimeAsync(20);
    expect((await p).events).toEqual([]);
    skipping.dispose();
  });

  test('a buyer message that arrives while a reply is being sent is announced once the reply is done', () => {
    const holding = new EventFeed(f.bus, { inbox: f.inbox, escalations: f.escalations, outbox: f.outbox });
    const got: unknown[] = [];
    holding.subscribe((e) => got.push(e));
    const a = f.buyer('size M còn không');
    const res = f.outbox.enqueue({ conversationId: a.conversationId, text: 'Dạ còn ạ', origin: 'ai_auto', basedOnMessageId: a.messageId });
    if (res.status !== 'queued') throw new Error(res.status);
    // A second notice about the message being answered is not news.
    f.bus.emit({ type: 'inbox.updated', shopId: f.shop.id, conversationId: a.conversationId, live: true });
    f.outbox.markSending(res.outboxId);
    buyerLive('còn màu đen không');
    expect(got).toEqual([]);
    f.outbox.markSent(res.outboxId, 'p1');
    expect(got).toEqual([{ kind: 'buyer_message', shopId: f.shop.id, conversationId: a.conversationId }]);
    holding.dispose();
  });

  describe('a chat a person is typing in', () => {
    const watch = () => {
      const holding = new EventFeed(f.bus, { inbox: f.inbox, escalations: f.escalations, outbox: f.outbox, holds: f.holds, skipBuyerMessage: () => skip });
      const got: unknown[] = [];
      holding.subscribe((e) => got.push(e));
      return got;
    };
    let skip = false;
    beforeEach(() => void (skip = false));
    const news = (conversationId: string) => ({ kind: 'buyer_message', shopId: f.shop.id, conversationId });

    test('is announced once, when the hold ends', () => {
      const got = watch();
      const b = f.buyer('alo');
      f.holds.hold(b.conversationId);
      buyerLive('còn màu đen không');
      buyerLive('shop ơi');
      expect(got).toEqual([]);
      f.holds.release(b.conversationId);
      expect(got).toEqual([news(b.conversationId)]);
    });

    test('is not announced when the person answered', () => {
      const got = watch();
      const b = buyerLive('alo');
      got.length = 0;
      f.holds.hold(b.conversationId);
      f.replies.answer({ conversationId: b.conversationId, text: 'BO', basedOnMessageId: b.messageId });
      f.deliverAll();
      expect(got).toEqual([]);
    });

    test("an instruction Claude hadn't carried out is announced again, though our holding message came last", () => {
      const got = watch();
      const b = f.buyer('em muốn hoàn tiền');
      const r = f.replies.escalate({ conversationId: b.conversationId, category: 'x', reason: 'y', draftReply: null });
      if (r.status !== 'escalated') throw new Error(r.status);
      f.outbox.enqueue({ conversationId: b.conversationId, text: 'chờ shop chút ạ', origin: 'ai_auto', basedOnMessageId: b.messageId });
      f.deliverAll();
      f.replies.act(r.escalationId, 'instruct', 'hoàn tiền đi');
      const instruction = { kind: 'owner_instruction', escalationId: r.escalationId, conversationId: b.conversationId, text: 'hoàn tiền đi' };
      expect(got).toEqual([instruction]);
      f.holds.hold(b.conversationId);
      f.holds.release(b.conversationId);
      expect(got).toEqual([instruction, instruction]);
    });

    test("is announced even if a quick reply had taken it: typing dropped that reply", () => {
      const got = watch();
      const b = f.buyer('alo');
      skip = true;
      f.holds.hold(b.conversationId);
      f.holds.release(b.conversationId);
      expect(got).toEqual([news(b.conversationId)]);
    });

    test("a question that crossed Claude's reply waits for the hold too", () => {
      const got = watch();
      const a = f.buyer('size M còn không');
      const res = f.outbox.enqueue({ conversationId: a.conversationId, text: 'Dạ còn ạ', origin: 'ai_auto', basedOnMessageId: a.messageId });
      if (res.status !== 'queued') throw new Error(res.status);
      f.outbox.markSending(res.outboxId);
      buyerLive('còn màu đen không');
      f.holds.hold(a.conversationId);
      const echo = f.message({ sender: 'seller_human', text: 'Dạ còn ạ' });
      f.inbox.ingestMessage(f.shop.id, echo);
      f.outbox.markSent(res.outboxId, echo.platformMessageId);
      expect(got).toEqual([]);
      f.holds.release(a.conversationId);
      expect(got).toEqual([news(a.conversationId)]);
    });
  });

  test('a push subscriber gets each event and counts as on duty while connected', () => {
    const got: unknown[] = [];
    expect(feed.onDuty()).toBe(false);
    const off = feed.subscribe((e) => got.push(e));
    expect(feed.onDuty()).toBe(true);
    const b = buyerLive('alo');
    expect(got).toEqual([{ kind: 'buyer_message', shopId: f.shop.id, conversationId: b.conversationId }]);
    off();
    expect(feed.onDuty()).toBe(false);
    buyerLive('alo nữa');
    expect(got).toHaveLength(1);
  });

  test('wait resolves on the next event', async () => {
    const p = feed.wait(feed.cursor(), 50_000);
    buyerLive('alo');
    expect((await p).events).toHaveLength(1);
  });

  test('times out with no events', async () => {
    const p = feed.wait(feed.cursor(), 1000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await p).toMatchObject({ events: [], reset: false });
  });

  test('no cursor means start from now', async () => {
    buyerLive('cũ');
    const p = feed.wait(undefined, 1000);
    await vi.advanceTimersByTimeAsync(1000);
    expect((await p).events).toEqual([]);
  });

  test('an unknown cursor asks Claude to re-read', async () => {
    expect(await feed.wait('abc', 1000)).toMatchObject({ reset: true, events: [] });
    expect(await feed.wait('999999', 1000)).toMatchObject({ reset: true });
  });

  test('seller-side and backfill updates are not buyer messages', async () => {
    const start = feed.cursor();
    const b = f.buyer('alo');
    f.bus.emit({ type: 'inbox.updated', shopId: f.shop.id, conversationId: b.conversationId, live: false });
    f.inbox.ingestMessage(f.shop.id, f.message({ sender: 'seller_human', text: 'Dạ ạ' }));
    f.bus.emit({ type: 'inbox.updated', shopId: f.shop.id, conversationId: b.conversationId, live: true });
    const p = feed.wait(start, 100);
    await vi.advanceTimersByTimeAsync(100);
    expect((await p).events).toEqual([]);
  });

  test('owner instructions, resolutions, alerts, failures and pause are delivered', async () => {
    const start = feed.cursor();
    const b = f.buyer('em muốn hoàn tiền');
    const esc = f.replies.escalate({ conversationId: b.conversationId, category: 'returns', reason: 'x', draftReply: 'nháp', sendHoldingMessage: false });
    if (esc.status !== 'escalated') throw new Error('expected escalation');
    f.replies.act(esc.escalationId, 'instruct', 'Đồng ý hoàn tiền');
    f.bus.emit({ type: 'session.changed', shopId: f.shop.id, state: 'logged_out' });
    f.bus.emit({ type: 'session.changed', shopId: f.shop.id, state: 'ok' });
    f.bus.emit({ type: 'outbox.failed', shopId: f.shop.id, conversationId: b.conversationId, outboxId: 'o', reason: 'not_attached' });
    f.settings.setPaused(true);
    const r = await feed.wait(start, 100);
    expect(r.events).toEqual([
      { kind: 'owner_instruction', escalationId: esc.escalationId, conversationId: b.conversationId, text: 'Đồng ý hoàn tiền' },
      { kind: 'session_alert', shopId: f.shop.id, state: 'logged_out' },
      { kind: 'delivery_failed', conversationId: b.conversationId, reason: 'not_attached' },
      { kind: 'paused', paused: true },
    ]);
  });

  test('other resolutions are reported as escalation_resolved', async () => {
    const start = feed.cursor();
    const b = f.buyer('alo');
    const esc = f.replies.escalate({ conversationId: b.conversationId, category: 'x', reason: 'y', draftReply: null, sendHoldingMessage: false });
    if (esc.status !== 'escalated') throw new Error('expected escalation');
    f.replies.act(esc.escalationId, 'ignore');
    expect((await feed.wait(start, 100)).events).toEqual([{ kind: 'escalation_resolved', escalationId: esc.escalationId, conversationId: b.conversationId, status: 'ignored' }]);
  });

  test('overflowing the buffer resets old cursors', async () => {
    const small = new EventFeed(f.bus, { inbox: f.inbox, escalations: f.escalations }, 3);
    const start = small.cursor();
    for (let i = 0; i < 4; i++) f.settings.setPaused(i % 2 === 0);
    expect(await small.wait(start, 100)).toMatchObject({ reset: true });
    small.dispose();
  });

  test('an aborted wait resolves empty and leaves no waiter behind', async () => {
    const ac = new AbortController();
    const p = feed.wait(feed.cursor(), 50_000, ac.signal);
    expect(feed.waiterCount()).toBe(1);
    ac.abort();
    expect(await p).toMatchObject({ events: [] });
    expect(feed.waiterCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(feed.waiterCount()).toBe(0);
  });

  test('lastActivityAt tracks the start and end of each wait', async () => {
    let clock = new Date('2026-12-05T10:00:00Z');
    const timed = new EventFeed(f.bus, { inbox: f.inbox, escalations: f.escalations, now: () => clock });
    expect(timed.lastActivityAt()).toBeNull();
    expect(timed.onDuty()).toBe(false);
    const p = timed.wait(timed.cursor(), 50_000);
    expect(timed.lastActivityAt()).toBe('2026-12-05T10:00:00.000Z');
    expect(timed.onDuty()).toBe(true);
    clock = new Date('2026-12-05T10:00:40Z');
    await vi.advanceTimersByTimeAsync(50_000);
    await p;
    expect(timed.lastActivityAt()).toBe('2026-12-05T10:00:40.000Z');
    expect(timed.onDuty()).toBe(false);
    timed.dispose();
  });
});

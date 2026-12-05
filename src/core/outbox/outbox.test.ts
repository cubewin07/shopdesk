import { describe, expect, test } from 'vitest';
import { isFresh } from './freshness';
import { outboxFixture } from './test-helpers';

describe('isFresh', () => {
  const msgs = [
    { platformMessageId: 'm1', sender: 'buyer' as const },
    { platformMessageId: 'm2', sender: 'seller_human' as const },
    { platformMessageId: 'm3', sender: 'buyer' as const },
    { platformMessageId: 'm4', sender: 'seller_ai' as const },
  ];
  test('fresh unless a buyer message arrived after the one the sender saw', () => {
    expect(isFresh(msgs, 'm3')).toBe(true);
    expect(isFresh(msgs, 'm4')).toBe(true);
    expect(isFresh(msgs, 'm2')).toBe(false);
    expect(isFresh(msgs, null)).toBe(false);
    expect(isFresh(msgs, 'gone')).toBe(false);
    expect(isFresh([{ platformMessageId: 's', sender: 'seller_human' }], null)).toBe(true);
    expect(isFresh([], null)).toBe(true);
  });
});

describe('Outbox.enqueue', () => {
  test('a valid reply is queued', () => {
    const f = outboxFixture();
    const res = f.outbox.enqueue({ conversationId: f.conversationId, text: 'Dạ còn ạ', origin: 'human_app', basedOnMessageId: f.first.platformMessageId });
    expect(res).toMatchObject({ status: 'queued' });
    expect(f.outbox.next(f.shop.id)).toMatchObject({ text: 'Dạ còn ạ', status: 'queued' });
  });

  test('a phone number is blocked and stored as blocked', () => {
    const f = outboxFixture();
    const res = f.outbox.enqueue({ conversationId: f.conversationId, text: 'gọi 0901234567', origin: 'human_app', basedOnMessageId: f.first.platformMessageId });
    expect(res).toEqual({ status: 'blocked', reasons: ['phone'] });
    expect(f.db.prepare("SELECT status FROM outbox").all()).toEqual([{ status: 'blocked' }]);
    expect(f.outbox.next(f.shop.id)).toBeNull();
  });

  test('an outdated basedOnMessageId is stale and stores nothing', () => {
    const f = outboxFixture();
    f.inbox.ingestMessage(f.shop.id, f.message({ text: 'à màu đen nhé' }));
    const res = f.outbox.enqueue({ conversationId: f.conversationId, text: 'Dạ còn ạ', origin: 'human_app', basedOnMessageId: f.first.platformMessageId });
    expect(res).toEqual({ status: 'stale' });
    expect(f.db.prepare('SELECT COUNT(*) AS n FROM outbox').get()).toEqual({ n: 0 });
  });

  test('empty text and unknown conversations are invalid', () => {
    const f = outboxFixture();
    expect(f.outbox.enqueue({ conversationId: f.conversationId, text: '   ', origin: 'human_app', basedOnMessageId: f.first.platformMessageId })).toMatchObject({ status: 'invalid' });
    expect(f.outbox.enqueue({ conversationId: 'nope', text: 'x', origin: 'human_app', basedOnMessageId: null })).toMatchObject({ status: 'invalid' });
  });

  test('queued messages count toward the consecutive limit', () => {
    const f = outboxFixture();
    for (let i = 0; i < 5; i++) {
      expect(f.outbox.enqueue({ conversationId: f.conversationId, text: `Dạ ${i} ạ`, origin: 'human_app', basedOnMessageId: f.first.platformMessageId }).status).toBe('queued');
    }
    expect(f.outbox.enqueue({ conversationId: f.conversationId, text: 'Dạ ạ', origin: 'human_app', basedOnMessageId: f.first.platformMessageId })).toEqual({
      status: 'blocked',
      reasons: ['consecutive_limit'],
    });
  });

  test('our own echoed reply does not make the next reply stale', () => {
    const f = outboxFixture();
    f.inbox.ingestMessage(f.shop.id, f.message({ sender: 'seller_human', text: 'Dạ còn ạ' }));
    expect(f.outbox.enqueue({ conversationId: f.conversationId, text: 'Dạ shop gửi ảnh ạ', origin: 'human_app', basedOnMessageId: f.first.platformMessageId }).status).toBe('queued');
  });

  test('items left mid-send by a crash are failed as interrupted at startup, never resent', () => {
    const f = outboxFixture();
    const res = f.outbox.enqueue({ conversationId: f.conversationId, text: 'Dạ ạ', origin: 'human_app', basedOnMessageId: f.first.platformMessageId });
    if (res.status !== 'queued') throw new Error('expected queued');
    f.outbox.markSending(res.outboxId);
    f.outbox.failInterrupted();
    expect(f.db.prepare('SELECT status, error FROM outbox').get()).toEqual({ status: 'failed', error: 'interrupted' });
    expect(f.outbox.next(f.shop.id)).toBeNull();
  });

  test('dropShop fails every queued item for that shop', () => {
    const f = outboxFixture();
    f.outbox.enqueue({ conversationId: f.conversationId, text: 'Dạ ạ', origin: 'human_app', basedOnMessageId: f.first.platformMessageId });
    f.outbox.dropShop(f.shop.id, 'shop_removed');
    expect(f.outbox.next(f.shop.id)).toBeNull();
    expect(f.events.some((e) => e.type === 'outbox.failed' && e.reason === 'shop_removed')).toBe(true);
  });
});

import { describe, expect, test } from 'vitest';
import { isFresh, isFreshForAi } from './freshness';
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

describe('isFreshForAi', () => {
  const msgs = [
    { platformMessageId: 'm1', sender: 'buyer' as const },
    { platformMessageId: 'm2', sender: 'platform_bot' as const },
    { platformMessageId: 'm3', sender: 'seller_human' as const },
  ];
  test('stale when any shop reply came after, or something is still queued', () => {
    expect(isFreshForAi(msgs.slice(0, 2), 'm1', 0)).toBe(true);
    expect(isFreshForAi(msgs, 'm1', 0)).toBe(false);
    expect(isFreshForAi(msgs, 'm3', 0)).toBe(true);
    expect(isFreshForAi(msgs, 'm3', 1)).toBe(false);
    expect(isFreshForAi(msgs, 'gone', 0)).toBe(false);
  });
});

describe('Outbox.enqueue', () => {
  test('a valid reply is queued', () => {
    const f = outboxFixture();
    const res = f.outbox.enqueue({ conversationId: f.conversationId, text: 'Dạ còn ạ', origin: 'human_app', basedOnMessageId: f.first.platformMessageId });
    expect(res).toMatchObject({ status: 'queued' });
    expect(f.outbox.next(f.shop.id)).toMatchObject({ text: 'Dạ còn ạ', status: 'queued' });
  });

  test('the audit log names who sent: operator in the app, Claude, the owner on Telegram', () => {
    const f = outboxFixture();
    const at = f.first.platformMessageId;
    f.outbox.enqueue({ conversationId: f.conversationId, text: 'Dạ còn ạ', origin: 'human_app', basedOnMessageId: at });
    expect(f.audit.recent(1)[0]).toMatchObject({ action: 'outbox.enqueue', actor: 'operator' });
    f.outbox.enqueue({ conversationId: f.conversationId, text: 'gọi 0901234567', origin: 'owner_telegram', basedOnMessageId: at });
    expect(f.audit.recent(1)[0]).toMatchObject({ action: 'outbox.blocked', actor: 'owner' });
    const id = f.outbox.next(f.shop.id)!.id;
    f.outbox.markSent(id, 'p-1');
    expect(f.audit.recent(1)[0]).toMatchObject({ action: 'outbox.sent', actor: 'operator' });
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

describe('Outbox.enqueue split lines', () => {
  test('a 3-line reply queues 3 items in order', () => {
    const f = outboxFixture();
    const res = f.outbox.enqueue({ conversationId: f.conversationId, text: 'Dạ còn ạ\n\n  Size M còn 12 cái ạ \nMình lấy màu nào ạ', origin: 'ai_auto', basedOnMessageId: f.first.platformMessageId, splitLines: true });
    expect(res.status).toBe('queued');
    if (res.status !== 'queued') return;
    expect(res.outboxIds).toHaveLength(3);
    expect(res.outboxId).toBe(res.outboxIds[0]);
    expect(res.outboxIds.map((id) => f.outbox.get(id)?.text)).toEqual(['Dạ còn ạ', 'Size M còn 12 cái ạ', 'Mình lấy màu nào ạ']);
    expect(f.outbox.next(f.shop.id)?.id).toBe(res.outboxIds[0]);
  });

  test('without splitLines the text is one message', () => {
    const f = outboxFixture();
    const res = f.outbox.enqueue({ conversationId: f.conversationId, text: 'a\nb', origin: 'human_app', basedOnMessageId: f.first.platformMessageId });
    expect(res).toMatchObject({ status: 'queued', outboxIds: [expect.any(String)] });
  });

  test('one bad line blocks the whole reply and queues nothing', () => {
    const f = outboxFixture();
    const res = f.outbox.enqueue({ conversationId: f.conversationId, text: 'Dạ còn ạ\nGọi em 0912 345 678 nha', origin: 'ai_auto', basedOnMessageId: f.first.platformMessageId, splitLines: true });
    expect(res).toEqual({ status: 'blocked', reasons: ['phone'] });
    expect(f.outbox.next(f.shop.id)).toBeNull();
  });

  test('a phone number split over two lines is still blocked', () => {
    const f = outboxFixture();
    const res = f.outbox.enqueue({ conversationId: f.conversationId, text: 'Số em 0901\n234 567 nha', origin: 'ai_auto', basedOnMessageId: f.first.platformMessageId, splitLines: true });
    expect(res).toEqual({ status: 'blocked', reasons: ['phone'] });
    expect(f.outbox.next(f.shop.id)).toBeNull();
  });

  test('a phone number or link split over two sends is still blocked', () => {
    const f = outboxFixture();
    const send = (text: string) => f.outbox.enqueue({ conversationId: f.conversationId, text, origin: 'human_app', basedOnMessageId: f.first.platformMessageId });
    expect(send('Số em 0901').status).toBe('queued');
    expect(send('234 567 nha')).toEqual({ status: 'blocked', reasons: ['phone'] });
    expect(send('Xem shopabc.').status).toBe('queued');
    expect(send('com nhé')).toEqual({ status: 'blocked', reasons: ['url'] });
  });

  test('ordinary replies in a row are not blocked together', () => {
    const f = outboxFixture();
    const send = (text: string) => f.outbox.enqueue({ conversationId: f.conversationId, text, origin: 'human_app', basedOnMessageId: f.first.platformMessageId });
    expect(send('Dạ còn ạ').status).toBe('queued');
    expect(send('Size 29 còn 5 cái ạ').status).toBe('queued');
    expect(send('Giá 289.000đ ạ').status).toBe('queued');
  });

  test('more lines than the consecutive limit (5 on fake) is blocked', () => {
    const f = outboxFixture();
    const res = f.outbox.enqueue({ conversationId: f.conversationId, text: 'a\nb\nc\nd\ne\nf', origin: 'ai_auto', basedOnMessageId: f.first.platformMessageId, splitLines: true });
    expect(res).toEqual({ status: 'blocked', reasons: ['consecutive_limit'] });
  });

  test('an empty split reply is invalid', () => {
    const f = outboxFixture();
    expect(f.outbox.enqueue({ conversationId: f.conversationId, text: ' \n \n', origin: 'ai_auto', basedOnMessageId: null, splitLines: true })).toMatchObject({ status: 'invalid' });
  });
});

describe('Outbox.enqueue strict freshness for AI', () => {
  test('a second AI reply while the first is still queued is stale', () => {
    const f = outboxFixture();
    const req = { conversationId: f.conversationId, text: 'Dạ còn ạ', origin: 'ai_auto' as const, basedOnMessageId: f.first.platformMessageId };
    expect(f.outbox.enqueue(req).status).toBe('queued');
    expect(f.outbox.enqueue(req)).toEqual({ status: 'stale' });
  });

  test('an AI reply after a human already answered is stale', () => {
    const f = outboxFixture();
    f.inbox.ingestMessage(f.shop.id, f.message({ sender: 'seller_human', text: 'Dạ còn ạ' }));
    expect(f.outbox.enqueue({ conversationId: f.conversationId, text: 'Dạ còn ạ', origin: 'ai_auto', basedOnMessageId: f.first.platformMessageId })).toEqual({ status: 'stale' });
    expect(f.outbox.enqueue({ conversationId: f.conversationId, text: 'Dạ còn ạ', origin: 'ai_after_instruction', basedOnMessageId: f.first.platformMessageId })).toEqual({ status: 'stale' });
  });

  test('a human may send two messages in a row', () => {
    const f = outboxFixture();
    const req = { conversationId: f.conversationId, text: 'Dạ còn ạ', origin: 'human_app' as const, basedOnMessageId: f.first.platformMessageId };
    expect(f.outbox.enqueue(req).status).toBe('queued');
    expect(f.outbox.enqueue({ ...req, text: 'Mình lấy màu nào ạ' }).status).toBe('queued');
  });
});

describe('Outbox unsent messages', () => {
  test('queued and failed replies are listed oldest first until sent or dismissed', () => {
    const f = outboxFixture();
    const at = f.first.platformMessageId;
    f.outbox.enqueue({ conversationId: f.conversationId, text: 'Dạ còn ạ', origin: 'human_app', basedOnMessageId: at });
    f.outbox.enqueue({ conversationId: f.conversationId, text: 'Mình lấy màu nào ạ', origin: 'owner_telegram', basedOnMessageId: at });
    f.outbox.enqueue({ conversationId: f.conversationId, text: 'gọi 0901234567', origin: 'human_app', basedOnMessageId: at }); // blocked: never listed
    const [a, b] = f.outbox.unsent(f.conversationId);
    expect([a, b]).toEqual([
      expect.objectContaining({ text: 'Dạ còn ạ', origin: 'human_app', status: 'queued', error: null, createdAt: expect.any(String) }),
      expect.objectContaining({ text: 'Mình lấy màu nào ạ', origin: 'owner_telegram', status: 'queued' }),
    ]);

    f.outbox.markSent(a!.id, 'p1');
    f.outbox.markFailed(b!.id, 'conversation_locked');
    expect(f.outbox.unsent(f.conversationId)).toEqual([expect.objectContaining({ id: b!.id, status: 'failed', error: 'conversation_locked' })]);

    expect(f.audit.recent(1)[0]).toMatchObject({ action: 'outbox.failed', actor: 'owner', details: { cause: 'conversation_locked' } });

    f.outbox.dismiss(b!.id);
    expect(f.outbox.unsent(f.conversationId)).toEqual([]);
    expect(f.audit.recent(1)[0]).toMatchObject({ action: 'outbox.dismissed', actor: 'operator' });
    expect(f.events).toContainEqual(expect.objectContaining({ type: 'outbox.dismissed', conversationId: f.conversationId, outboxId: b!.id }));
  });

  test('only a failed message can be dismissed', () => {
    const f = outboxFixture();
    f.outbox.enqueue({ conversationId: f.conversationId, text: 'Dạ còn ạ', origin: 'human_app', basedOnMessageId: f.first.platformMessageId });
    const [queued] = f.outbox.unsent(f.conversationId);
    f.outbox.dismiss(queued!.id);
    expect(f.outbox.unsent(f.conversationId)).toHaveLength(1);
  });
});

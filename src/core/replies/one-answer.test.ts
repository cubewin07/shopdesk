import { describe, expect, test } from 'vitest';
import { replyFixture } from './test-helpers';

type Fixture = ReturnType<typeof replyFixture>;

/** A person types a reply on the platform itself, as the connector would report it. */
const personOnPlatform = (f: Fixture, conversationId: string, text = 'còn em nhé') => {
  const m = f.message({ sender: 'seller_human', text });
  f.inbox.ingestMessage(f.shop.id, m);
  f.bus.emit({ type: 'inbox.updated', shopId: f.shop.id, conversationId, live: true });
  return m.platformMessageId;
};
const escalate = (f: Fixture, conversationId: string, draftReply = 'CLAUDE') => f.replies.escalate({ conversationId, category: 'x', reason: 'y', draftReply });
const open = (f: Fixture, conversationId: string): string => {
  const r = escalate(f, conversationId);
  if (r.status !== 'escalated') throw new Error(r.status);
  return r.escalationId;
};

describe('a late Claude does nothing (R4)', () => {
  test('a Duyệt hết shop a person already answered gets no draft', () => {
    const f = replyFixture();
    f.repo.update(f.shop.id, { mode: 'draft_only' });
    const b = f.buyer('còn hàng không');
    personOnPlatform(f, b.conversationId);
    expect(f.replies.sendReply({ conversationId: b.conversationId, text: 'CLAUDE', basedOnMessageId: b.messageId })).toEqual({ status: 'stale' });
    expect(escalate(f, b.conversationId)).toEqual({ status: 'stale' });
    expect(f.escalations.pending()).toEqual([]);
  });

  test("a person's reply on its way counts too", () => {
    const f = replyFixture();
    const b = f.buyer('còn hàng không');
    f.outbox.enqueue({ conversationId: b.conversationId, text: 'BO', origin: 'human_app', basedOnMessageId: b.messageId });
    expect(escalate(f, b.conversationId)).toEqual({ status: 'stale' });
  });

  test("a person's sent reply counts before its copy is in the inbox, until the buyer writes again", () => {
    const f = replyFixture();
    const b = f.buyer('còn hàng không');
    f.replies.answer({ conversationId: b.conversationId, text: 'BO', basedOnMessageId: b.messageId });
    const item = f.outbox.next(f.shop.id)!;
    f.outbox.markSending(item.id);
    f.outbox.markSent(item.id, 'sm-send:1');
    expect(f.replies.sendReply({ conversationId: b.conversationId, text: 'CLAUDE', basedOnMessageId: b.messageId })).toEqual({ status: 'stale' });
    expect(escalate(f, b.conversationId)).toEqual({ status: 'stale' });
    const next = f.buyer('có màu đen không');
    expect(f.replies.sendReply({ conversationId: b.conversationId, text: 'Dạ có ạ', basedOnMessageId: next.messageId })).toMatchObject({ status: 'sent' });
  });

  test('the next question is open again', () => {
    const f = replyFixture();
    const b = f.buyer('còn hàng không');
    personOnPlatform(f, b.conversationId);
    const next = f.buyer('có màu đen không');
    expect(f.replies.sendReply({ conversationId: b.conversationId, text: 'Dạ có ạ', basedOnMessageId: next.messageId })).toMatchObject({ status: 'sent' });
  });

  test('"Bảo Claude" after a person already wrote "chờ chị xíu" still works, and a later reply cancels it', () => {
    const f = replyFixture();
    const b = f.buyer('em muốn hoàn tiền');
    const id = open(f, b.conversationId);
    // Before the answer-closes-the-draft rule sees it: only the message is stored.
    const wait = f.message({ sender: 'seller_human', text: 'chờ chị xíu' });
    f.inbox.ingestMessage(f.shop.id, wait);
    expect(f.replies.act(id, 'instruct', 'hoàn tiền đi')).toEqual({ status: 'done' });
    const g = f.replies.sendReply({ conversationId: b.conversationId, text: 'Dạ shop hoàn tiền ạ', basedOnMessageId: wait.platformMessageId });
    expect(g).toMatchObject({ status: 'sent' });

    const h = replyFixture();
    const c = h.buyer('em muốn hoàn tiền');
    h.replies.act(open(h, c.conversationId), 'instruct', 'hoàn tiền đi');
    const p = personOnPlatform(h, c.conversationId, 'chị hoàn tiền cho em rồi nhé');
    expect(h.replies.sendReply({ conversationId: c.conversationId, text: 'CLAUDE', basedOnMessageId: p })).toEqual({ status: 'stale' });
  });

  test("our holding message doesn't stop Claude after an instruction", () => {
    const f = replyFixture();
    const b = f.buyer('em muốn hoàn tiền');
    const id = open(f, b.conversationId);
    f.outbox.enqueue({ conversationId: b.conversationId, text: 'chờ shop chút ạ', origin: 'ai_auto', basedOnMessageId: b.messageId });
    f.deliverAll();
    f.replies.act(id, 'instruct', 'hoàn tiền đi');
    expect(f.replies.sendReply({ conversationId: b.conversationId, text: 'Dạ shop hoàn tiền ạ', basedOnMessageId: f.inbox.stats(b.conversationId).latestMessageId })).toMatchObject({ status: 'sent' });
  });
});

describe('answering closes the draft (R3, R5)', () => {
  const answer = (f: Fixture, conversationId: string, text = 'BO') => f.replies.answer({ conversationId, text, basedOnMessageId: f.inbox.stats(conversationId).latestMessageId });

  test('from ShopDesk: the draft is answered, and Gửi on it is refused', () => {
    const f = replyFixture();
    const b = f.buyer('em muốn hoàn tiền');
    const id = open(f, b.conversationId);
    expect(answer(f, b.conversationId)).toMatchObject({ status: 'queued' });
    expect(f.escalations.get(id)?.status).toBe('answered');
    expect(f.events).toContainEqual(expect.objectContaining({ type: 'escalation.changed', status: 'answered' }));
    expect(f.audit.recent(5)).toContainEqual(expect.objectContaining({ actor: 'operator', action: 'escalation.answered' }));
    f.deliverAll();
    expect(f.replies.act(id, 'send')).toEqual({ status: 'invalid', error: 'not_pending' });
    expect(f.inbox.messages(b.conversationId).filter((m) => m.sender !== 'buyer').map((m) => m.text)).toEqual(['BO']);
  });

  test('a refused reply leaves the draft open', () => {
    const f = replyFixture();
    const b = f.buyer('em muốn hoàn tiền');
    const id = open(f, b.conversationId);
    expect(answer(f, b.conversationId, 'gọi 0901234567')).toMatchObject({ status: 'blocked' });
    expect(f.escalations.get(id)?.status).toBe('pending');
  });

  test('typed on the platform, live or found when ShopDesk opens again', () => {
    for (const live of [true, false]) {
      const f = replyFixture();
      const b = f.buyer('em muốn hoàn tiền');
      const id = open(f, b.conversationId);
      f.inbox.ingestMessage(f.shop.id, f.message({ sender: 'seller_human', text: 'chị hoàn cho em nhé' }));
      f.bus.emit({ type: 'inbox.updated', shopId: f.shop.id, conversationId: b.conversationId, live });
      expect(f.escalations.get(id)?.status).toBe('answered');
    }
  });

  test("the platform's copy of our holding message doesn't close it, even before the send is confirmed", () => {
    const f = replyFixture();
    const b = f.buyer('em muốn hoàn tiền');
    const id = open(f, b.conversationId);
    f.outbox.enqueue({ conversationId: b.conversationId, text: 'chờ shop chút ạ', origin: 'ai_auto', basedOnMessageId: b.messageId });
    f.outbox.markSending(f.outbox.next(f.shop.id)!.id);
    personOnPlatform(f, b.conversationId, 'chờ shop chút ạ');
    expect(f.escalations.get(id)?.status).toBe('pending');
  });

  test.each(['send_failed', 'verification_required', 'superseded'])('nor does the copy of one that went out but ended as %s', (end) => {
    const f = replyFixture();
    const b = f.buyer('em muốn hoàn tiền');
    const id = open(f, b.conversationId);
    f.outbox.enqueue({ conversationId: b.conversationId, text: 'chờ shop chút ạ', origin: 'ai_auto', basedOnMessageId: b.messageId });
    const item = f.outbox.next(f.shop.id)!;
    f.outbox.markSending(item.id);
    if (end === 'superseded') f.outbox.supersede(item.id, 'typing');
    else f.outbox.markFailed(item.id, end);
    personOnPlatform(f, b.conversationId, 'chờ shop chút ạ');
    expect(f.escalations.get(id)?.status).toBe('pending');
    personOnPlatform(f, b.conversationId, 'chị hoàn cho em nhé');
    expect(f.escalations.get(id)?.status).toBe('answered');
  });

  test('an unused instruction is over once a person answers', () => {
    const f = replyFixture();
    const b = f.buyer('em muốn hoàn tiền');
    f.replies.act(open(f, b.conversationId), 'instruct', 'hoàn tiền đi');
    answer(f, b.conversationId);
    expect(f.escalations.unusedInstruction(b.conversationId)).toBeNull();
  });

  test("while Claude's reply is leaving, nothing is queued and its text is shown", () => {
    const f = replyFixture();
    const b = f.buyer('còn hàng không');
    f.replies.sendReply({ conversationId: b.conversationId, text: 'CLAUDE', basedOnMessageId: b.messageId });
    const item = f.outbox.next(f.shop.id)!;
    f.outbox.markSending(item.id);
    expect(answer(f, b.conversationId)).toEqual({ status: 'claude_sending', text: 'CLAUDE' });
    expect(f.outbox.pendingCount(b.conversationId)).toBe(1);
    f.outbox.markSent(item.id, 'p');
    expect(answer(f, b.conversationId)).toMatchObject({ status: 'queued' });
  });

  test('approving a draft cancels a holding message that is still queued', () => {
    const f = replyFixture();
    const b = f.buyer('em muốn hoàn tiền');
    const id = open(f, b.conversationId);
    f.outbox.enqueue({ conversationId: b.conversationId, text: 'chờ shop chút ạ', origin: 'ai_auto', basedOnMessageId: b.messageId });
    expect(f.replies.act(id, 'send')).toEqual({ status: 'done' });
    f.deliverAll();
    expect(f.inbox.messages(b.conversationId).filter((m) => m.sender !== 'buyer').map((m) => m.text)).toEqual(['CLAUDE']);
  });

  test('a draft can be approved while the holding message is leaving', () => {
    const f = replyFixture();
    const b = f.buyer('em muốn hoàn tiền');
    const id = open(f, b.conversationId);
    f.outbox.enqueue({ conversationId: b.conversationId, text: 'chờ shop chút ạ', origin: 'ai_auto', basedOnMessageId: b.messageId });
    f.outbox.markSending(f.outbox.next(f.shop.id)!.id);
    expect(f.replies.act(id, 'send')).toEqual({ status: 'done' });
  });
});

describe('the gate sees a question that crossed our last reply', () => {
  /** The buyer asks, and writes `crossing` just before our reply to the first question lands. */
  const cross = (origin: 'ai_auto' | 'human_app', crossing: string) => {
    const f = replyFixture();
    const b = f.buyer('còn hàng không');
    f.outbox.enqueue({ conversationId: b.conversationId, text: 'Dạ còn ạ', origin, basedOnMessageId: b.messageId });
    f.buyer(crossing);
    f.deliverAll();
    const latest = f.inbox.stats(b.conversationId).latestMessageId;
    return { f, b, result: f.replies.sendReply({ conversationId: b.conversationId, text: 'Dạ vâng ạ', basedOnMessageId: latest }) };
  };

  test.each(['ai_auto', 'human_app'] as const)('a refund request that crossed a reply (%s) goes to the owner', (origin) => {
    expect(cross(origin, 'em muốn hoàn tiền').result).toMatchObject({ status: 'escalated', reasons: ['sensitive_topic'] });
  });

  test('a harmless one is still answered', () => {
    expect(cross('ai_auto', 'có màu đen không').result).toMatchObject({ status: 'sent' });
  });

  test('a refund the shop has already answered does not keep escalating', () => {
    const f = replyFixture();
    const b = f.buyer('em muốn hoàn tiền');
    f.replies.answer({ conversationId: b.conversationId, text: 'shop hoàn cho mình nhé', basedOnMessageId: b.messageId });
    f.deliverAll();
    const next = f.buyer('có màu đen không');
    expect(f.replies.sendReply({ conversationId: b.conversationId, text: 'Dạ có ạ', basedOnMessageId: next.messageId })).toMatchObject({ status: 'sent' });
  });
});

describe("the shop's automatic greeting", () => {
  const HELLO = 'Shop kính chào Quý khách';
  const greet = (f: Fixture, platformConversationId: string) => {
    const m = f.message({ sender: 'seller_human', text: HELLO, platformConversationId });
    const { conversationId } = f.inbox.ingestMessage(f.shop.id, m);
    f.bus.emit({ type: 'inbox.updated', shopId: f.shop.id, conversationId, live: true });
    return m.platformMessageId;
  };

  test('neither answers for Claude, closes its draft, nor hides a refund request from the gate', () => {
    const f = replyFixture();
    f.buyer('alo', 'before');
    greet(f, 'before');

    const a = f.buyer('còn hàng không', 'a');
    const hello = greet(f, 'a');
    expect(f.replies.sendReply({ conversationId: a.conversationId, text: 'Dạ còn ạ', basedOnMessageId: hello })).toMatchObject({ status: 'sent' });

    const b = f.buyer('em muốn hoàn tiền', 'b');
    const id = open(f, b.conversationId);
    greet(f, 'b');
    expect(f.escalations.get(id)?.status).toBe('pending');

    const c = f.buyer('em muốn hoàn tiền', 'c');
    greet(f, 'c');
    const again = f.buyer('alo shop', 'c');
    expect(f.replies.sendReply({ conversationId: c.conversationId, text: 'Dạ ạ', basedOnMessageId: again.messageId })).toMatchObject({ status: 'escalated', reasons: ['sensitive_topic'] });
  });
});

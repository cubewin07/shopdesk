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

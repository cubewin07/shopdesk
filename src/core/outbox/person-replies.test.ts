import { describe, expect, test } from 'vitest';
import type { Sender } from '../../connectors/types';
import type { OutboxOrigin } from './outbox';
import { personAnswered, type ReplyRow, type ThreadMessage } from './person-replies';
import { outboxFixture } from './test-helpers';

const buyer = (id: string): ThreadMessage => ({ platformMessageId: id, sender: 'buyer', text: `hỏi ${id}` });
const shop = (id: string, text: string, sender: Sender = 'seller_human'): ThreadMessage => ({ platformMessageId: id, sender, text });
const row = (origin: OutboxOrigin, text: string, basedOnMessageId: string | null, platformMessageId: string | null = null): ReplyRow => ({ origin, text, basedOnMessageId, platformMessageId });

describe('personAnswered', () => {
  test('a reply typed on the platform answers', () => {
    expect(personAnswered([buyer('q1'), shop('p', 'còn em')], [])).toBe(true);
  });

  test('not when the buyer asked again after it', () => {
    expect(personAnswered([buyer('q1'), shop('p', 'còn em'), buyer('q2')], [])).toBe(false);
  });

  test("Shopee's copy of Claude's reply, labelled as a person's while it is still sending, is Claude's", () => {
    expect(personAnswered([buyer('q1'), shop('x', 'Dạ còn ạ')], [row('ai_auto', 'Dạ còn ạ', 'q1')])).toBe(false);
  });

  test("ShopManager's made-up id: matched by text instead", () => {
    expect(personAnswered([buyer('q1'), shop('real', 'Dạ  còn ạ ')], [row('ai_auto', 'Dạ còn ạ', 'q1', 'sm-send:1')], 'q1')).toBe(false);
  });

  test('the same Vietnamese letters in another Unicode form are the same text', () => {
    expect(personAnswered([buyer('q1'), shop('real', 'Dạ còn ạ'.normalize('NFD'))], [row('ai_auto', 'Dạ còn ạ', 'q1', 'sm-send:1')], 'q1')).toBe(false);
  });

  test("one row explains one message: Claude's sentence of yesterday, repeated by a person today", () => {
    const thread = [buyer('q0'), shop('a', 'Dạ còn ạ'), buyer('q1'), shop('b', 'Dạ còn ạ')];
    expect(personAnswered(thread, [row('ai_auto', 'Dạ còn ạ', 'q0', 'sm-send:1')])).toBe(true);
  });

  test('the holding message is no answer', () => {
    expect(personAnswered([buyer('q1'), shop('h', 'chờ em chút ạ', 'seller_ai')], [row('ai_auto', 'chờ em chút ạ', 'q1', 'h')])).toBe(false);
  });

  test("a person's reply that crossed a new question leaves that question open", () => {
    expect(personAnswered([buyer('q1'), buyer('q2'), shop('o', 'còn em')], [row('human_app', 'còn em', 'q1', 'o')])).toBe(false);
  });

  test('only replies after sinceMessageId count, when given', () => {
    const thread = [buyer('q1'), shop('p', 'chờ chị xíu')];
    expect(personAnswered(thread, [], 'p')).toBe(false);
    expect(personAnswered([...thread, shop('p2', 'còn em')], [], 'p')).toBe(true);
  });

  test("the platform's bot is not a person", () => {
    expect(personAnswered([buyer('q1'), shop('g', 'Chào bạn', 'platform_bot')], [])).toBe(false);
  });
});

describe('Outbox: who answered', () => {
  const setup = () => {
    const f = outboxFixture();
    const enqueue = (origin: OutboxOrigin, text: string) => {
      const r = f.outbox.enqueue({ conversationId: f.conversationId, text, origin, basedOnMessageId: f.inbox.stats(f.conversationId).latestMessageId });
      if (r.status !== 'queued') throw new Error(r.status);
      return r.outboxId;
    };
    const copy = (text: string) => f.inbox.ingestMessage(f.shop.id, f.message({ sender: 'seller_human', text }));
    return { ...f, enqueue, copy };
  };

  test("Claude's reply never counts, while sending, unconfirmed or cut off by a quit", () => {
    const f = setup();
    const id = f.enqueue('ai_auto', 'Dạ còn ạ');
    f.outbox.markSending(id);
    f.copy('Dạ còn ạ');
    expect(f.outbox.personAnswered(f.conversationId)).toBe(false);
    f.outbox.markFailed(id, 'unconfirmed');
    expect(f.outbox.personAnswered(f.conversationId)).toBe(false);
    f.db.prepare("UPDATE outbox SET error = 'interrupted'").run();
    expect(f.outbox.personAnswered(f.conversationId)).toBe(false);
    f.copy('còn em nhé');
    expect(f.outbox.personAnswered(f.conversationId)).toBe(true);
  });

  test('personPending: only a reply from a person that is on its way', () => {
    const f = setup();
    const ai = f.enqueue('ai_auto', 'Dạ còn ạ');
    expect(f.outbox.personPending(f.conversationId)).toBe(false);
    f.outbox.markFailed(ai, 'send_failed');
    const mine = f.enqueue('human_app', 'còn em');
    expect(f.outbox.personPending(f.conversationId)).toBe(true);
    f.outbox.markSending(mine);
    expect(f.outbox.personPending(f.conversationId)).toBe(true);
    f.outbox.markSent(mine, 'p');
    expect(f.outbox.personPending(f.conversationId)).toBe(false);
  });

  test("claudeSending: the text of Claude's reply that is leaving now", () => {
    const f = setup();
    const ai = f.enqueue('ai_auto', 'Dạ còn ạ');
    expect(f.outbox.claudeSending(f.conversationId)).toBeNull();
    f.outbox.markSending(ai);
    expect(f.outbox.claudeSending(f.conversationId)).toBe('Dạ còn ạ');
    f.outbox.markSent(ai, 'p');
    expect(f.outbox.claudeSending(f.conversationId)).toBeNull();
  });
});

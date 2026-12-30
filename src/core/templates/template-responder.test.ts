import { beforeEach, describe, expect, test } from 'vitest';
import { replyFixture } from '../replies/test-helpers';
import { TemplateResponder } from './template-responder';

let f: ReturnType<typeof replyFixture>;
let responder: TemplateResponder;
let pending = 0;

/** A live buyer message, as ConnectorHost reports it. */
const arrive = (text: string, sender: 'buyer' | 'seller_human' | 'platform_bot' = 'buyer') => {
  const b = sender === 'buyer' ? f.buyer(text) : (() => {
    const cid = f.buyer('Shop ơi').conversationId;
    f.inbox.ingestMessage(f.shop.id, f.message({ sender, text }));
    return { conversationId: cid, messageId: '' };
  })();
  f.bus.emit({ type: 'inbox.updated', shopId: f.shop.id, conversationId: b.conversationId, live: true });
  return b;
};

beforeEach(() => {
  f = replyFixture();
  pending = 0;
  responder = new TemplateResponder(f.bus, {
    inbox: f.inbox,
    escalations: f.escalations,
    orders: f.orders,
    replies: f.replies,
    audit: f.audit,
    shopOf: (id) => f.repo.get(id),
    pendingCount: () => pending,
  });
});

describe('TemplateResponder', () => {
  test('approve-first shop: the template becomes the owner’s draft', () => {
    f.repo.update(f.shop.id, { mode: 'draft_only' });
    const b = arrive('phí ship bao nhiêu vậy shop');
    expect(f.sent).toEqual([]);
    expect(f.escalations.pendingFor(b.conversationId)).toMatchObject({ category: 'template:ship', draftText: expect.stringContaining('phí ship được sàn tính') });
    expect(responder.handled(b.conversationId)).toBe(true);
  });

  test('auto shop: a plain template goes through the outbox', () => {
    const b = arrive('nồi này dùng bếp từ được không');
    expect(f.sent).toEqual([expect.objectContaining({ conversationId: b.conversationId, basedOnMessageId: b.messageId, text: expect.stringContaining('bếp từ') })]);
  });

  test('complaint template still escalates as urgent', () => {
    const b = arrive('hàng lỗi rồi, tôi quá thất vọng');
    expect(f.sent).toEqual([]);
    const e = f.escalations.pendingFor(b.conversationId);
    expect(e).toMatchObject({ category: 'template:loi' });
    expect(e?.reason).toContain('urgent');
  });

  test('a sensitive question with a harmless template is left to Claude', () => {
    const b = arrive('phí ship bao nhiêu, tôi muốn hoàn tiền');
    expect(f.sent).toEqual([]);
    expect(f.escalations.pendingFor(b.conversationId)).toBeNull();
    expect(responder.handled(b.conversationId)).toBe(false);
  });

  // Real platforms take seconds to send (Shopee types into its chat box). Approving a draft resolves it
  // at once, so until the reply lands the buyer's message is still the latest: no second draft then.
  test('does not draft again while a reply to the conversation is still being sent', () => {
    f.repo.update(f.shop.id, { mode: 'draft_only' });
    pending = 1;
    const b = arrive('nồi này dùng bếp từ được không');
    expect(f.escalations.pendingFor(b.conversationId)).toBeNull();
    expect(f.sent).toEqual([]);
  });

  test("another shop's promotion is left alone: no reply, no draft, no log entry", () => {
    const b = f.buyer('phí ship bao nhiêu vậy shop', 'c-promo', 'non_buyer');
    f.bus.emit({ type: 'inbox.updated', shopId: f.shop.id, conversationId: b.conversationId, live: true });
    expect(f.sent).toEqual([]);
    expect(f.escalations.pendingFor(b.conversationId)).toBeNull();
    expect(f.audit.recent(10).filter((e) => e.action === 'template.drafted')).toEqual([]);
  });

  test('does not answer seller or platform_bot messages', () => {
    arrive('phí ship bao nhiêu', 'seller_human');
    arrive('phí ship bao nhiêu', 'platform_bot');
    expect(f.sent).toEqual([]);
  });

  test('does not answer conversation already waiting_owner', () => {
    f.repo.update(f.shop.id, { mode: 'draft_only' });
    const b = arrive('phí ship bao nhiêu');
    const first = f.escalations.pendingFor(b.conversationId);
    arrive('bảo hành bao lâu');
    expect(f.escalations.pendingFor(b.conversationId)).toEqual(first);
  });

  test('a chat a person is typing in gets no quick reply, and none is logged', () => {
    const b = f.buyer('alo');
    f.holds.hold(b.conversationId);
    arrive('bảo hành bao lâu');
    f.holds.release(b.conversationId);
    expect(f.sent).toEqual([]);
    expect(responder.handled(b.conversationId)).toBe(false);
    expect(f.audit.recent(10).filter((e) => e.action === 'template.drafted')).toEqual([]);
  });

  test('records the draft with its platform', () => {
    arrive('bảo hành bao lâu');
    const row = f.db.prepare("SELECT details_json FROM audit_log WHERE action = 'template.drafted'").get() as { details_json: string };
    expect(JSON.parse(row.details_json)).toMatchObject({ platform: 'fake', templateId: 'baohanh' });
  });

  test('backfilled messages are ignored', () => {
    const b = f.buyer('phí ship bao nhiêu');
    f.bus.emit({ type: 'inbox.updated', shopId: f.shop.id, conversationId: b.conversationId, live: false });
    expect(f.sent).toEqual([]);
  });
});

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { HOLD_MS } from './chat-holds';
import { replyFixture } from './test-helpers';

let f: ReturnType<typeof replyFixture>;
beforeEach(() => {
  vi.useFakeTimers();
  f = replyFixture();
});
afterEach(() => vi.useRealTimers());

const ended = () => f.events.filter((e) => e.type === 'chat.hold_ended').length;
const claude = (b: { conversationId: string; messageId: string }) => f.replies.sendReply({ conversationId: b.conversationId, text: 'CLAUDE', basedOnMessageId: b.messageId });
const draft = (conversationId: string) => {
  const r = f.replies.escalate({ conversationId, category: 'x', reason: 'y', draftReply: 'CLAUDE' });
  if (r.status !== 'escalated') throw new Error(r.status);
  return r.escalationId;
};

describe('ChatHolds (R6)', () => {
  test('lasts two minutes from the last keystroke, then ends once', () => {
    const { conversationId: id } = f.buyer('alo');
    f.holds.hold(id);
    vi.advanceTimersByTime(HOLD_MS - 1);
    f.holds.hold(id);
    vi.advanceTimersByTime(HOLD_MS - 1);
    expect(f.holds.active(id)).toBe(true);
    expect(ended()).toBe(0);
    vi.advanceTimersByTime(1);
    expect(f.holds.active(id)).toBe(false);
    expect(ended()).toBe(1);
  });

  test('releasing ends it at once, and releasing nothing says nothing', () => {
    const { conversationId: id } = f.buyer('alo');
    f.holds.release(id);
    f.holds.hold(id);
    f.holds.release(id);
    vi.advanceTimersByTime(HOLD_MS);
    expect(ended()).toBe(1);
  });

  test("starting one drops Claude's queued replies, not a person's", () => {
    const b = f.buyer('alo');
    claude(b);
    f.holds.hold(b.conversationId);
    expect(f.db.prepare('SELECT status FROM outbox').get()).toEqual({ status: 'superseded' });
    f.replies.answer({ ...b, text: 'BO', basedOnMessageId: b.messageId });
    f.holds.hold(b.conversationId);
    expect(f.outbox.next(f.shop.id)?.text).toBe('BO');
  });

  test('an unknown conversation is ignored', () => {
    f.holds.hold('nope');
    expect(f.holds.active('nope')).toBe(false);
  });
});

describe('Claude in a held chat', () => {
  test('neither sends nor drafts; other chats go on', () => {
    const a = f.buyer('alo', 'c1');
    const b = f.buyer('alo', 'c2');
    f.holds.hold(a.conversationId);
    expect(claude(a)).toEqual({ status: 'held' });
    expect(f.replies.escalate({ conversationId: a.conversationId, category: 'x', reason: 'y', draftReply: null })).toEqual({ status: 'held' });
    expect(claude(b)).toMatchObject({ status: 'sent' });
  });

  test('a due holding message waits for the hold to end', () => {
    const b = f.buyer('em muốn hoàn tiền');
    const id = draft(b.conversationId);
    f.db.prepare("UPDATE escalations SET holding_due_at = '2020-01-01T00:00:00.000Z' WHERE id = ?").run(id);
    f.holds.hold(b.conversationId);
    expect(f.replies.sendDueHolding()).toBe(0);
    f.holds.release(b.conversationId);
    expect(f.replies.sendDueHolding()).toBe(1);
  });

  test('sending ends the hold; a refused reply keeps it', () => {
    const b = f.buyer('alo');
    f.holds.hold(b.conversationId);
    f.replies.answer({ conversationId: b.conversationId, text: 'gọi 0901234567', basedOnMessageId: b.messageId });
    expect(f.holds.active(b.conversationId)).toBe(true);
    f.replies.answer({ conversationId: b.conversationId, text: 'BO', basedOnMessageId: b.messageId });
    expect(f.holds.active(b.conversationId)).toBe(false);
  });

  test.each(['send', 'instruct', 'ignore'] as const)('settling the draft (%s) ends the hold', (action) => {
    const b = f.buyer('em muốn hoàn tiền');
    const id = draft(b.conversationId);
    f.holds.hold(b.conversationId);
    expect(f.replies.act(id, action, 'hoàn tiền đi')).toEqual({ status: 'done' });
    expect(f.holds.active(b.conversationId)).toBe(false);
  });

  test("pressing Gửi while Claude's first line is leaving stops the others", () => {
    const b = f.buyer('alo');
    f.replies.sendReply({ conversationId: b.conversationId, text: 'một\nhai', basedOnMessageId: b.messageId });
    f.outbox.markSending(f.outbox.next(f.shop.id)!.id);
    expect(f.replies.answer({ conversationId: b.conversationId, text: 'BO', basedOnMessageId: b.messageId })).toEqual({ status: 'claude_sending', text: 'một' });
    expect(f.outbox.next(f.shop.id)).toBeNull();
  });
});

describe('a hold that cuts a half-sent reply short', () => {
  /** Claude's two lines, the first of them delivered (or still leaving). */
  const halfSent = (delivered = true) => {
    const b = f.buyer('còn hàng không, giá bao nhiêu');
    f.replies.sendReply({ conversationId: b.conversationId, text: 'Dạ còn ạ\nGiá 129k ạ', basedOnMessageId: b.messageId });
    const first = f.outbox.next(f.shop.id)!;
    f.outbox.markSending(first.id);
    const land = () => {
      const m = f.message({ sender: 'seller_ai', text: first.text });
      f.inbox.ingestMessage(f.shop.id, m);
      f.outbox.markSent(first.id, m.platformMessageId);
    };
    if (delivered) land();
    return { ...b, land };
  };
  const drafts = () => f.escalations.pending().map((e) => [e.category, e.draftText]);

  test('gives the rest to the owner as a draft when nobody wrote after all', () => {
    const b = halfSent();
    f.holds.hold(b.conversationId);
    expect(drafts()).toEqual([]);
    f.holds.release(b.conversationId);
    expect(drafts()).toEqual([['cut_short', 'Giá 129k ạ']]);
    expect(f.outbox.pendingCount(b.conversationId)).toBe(0);
  });

  test('also while the first line is still leaving', () => {
    const b = halfSent(false);
    f.holds.hold(b.conversationId);
    f.holds.release(b.conversationId);
    expect(drafts()).toEqual([['cut_short', 'Giá 129k ạ']]);
  });

  test('not when the person answered', () => {
    const a = halfSent();
    f.holds.hold(a.conversationId);
    f.replies.answer({ conversationId: a.conversationId, text: 'BO', basedOnMessageId: a.messageId });
    expect(drafts()).toEqual([]);
  });

  test('not when the buyer wrote again: Claude is told of that chat and reads all of it', () => {
    const b = halfSent();
    f.holds.hold(b.conversationId);
    f.buyer('có màu đen không');
    f.holds.release(b.conversationId);
    expect(drafts()).toEqual([]);
  });

  test('not when nothing of it had been sent', () => {
    const b = f.buyer('alo');
    claude(b);
    f.holds.hold(b.conversationId);
    f.holds.release(b.conversationId);
    expect(drafts()).toEqual([]);
  });
});

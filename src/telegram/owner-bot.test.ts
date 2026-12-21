import { describe, expect, test } from 'vitest';
import { telegramFixture } from './test-helpers';

const ALPHABET = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/;

describe('pairing', () => {
  test('a valid code pairs the chat once; reusing it fails', async () => {
    const t = telegramFixture();
    const { code } = t.pairing.issue();
    expect(code).toMatch(ALPHABET);
    await t.pm(`/start ${code.toLowerCase()}`);
    expect(t.store.isAllowed('42')).toBe(true);
    expect(t.port.textsTo('42').at(-1)).toContain('Đã ghép nối');
    expect(t.audit.recent(1)[0]).toMatchObject({ actor: 'owner', action: 'telegram.paired' });
    expect(t.events).toContainEqual({ type: 'telegram.changed' });
    await t.pm(`/start ${code}`, '43');
    expect(t.store.isAllowed('43')).toBe(false);
    expect(t.port.textsTo('43')).toEqual(['Mã không đúng hoặc đã hết hạn']);
  });

  test('a code dies after 5 wrong tries, and after 10 minutes', async () => {
    const t = telegramFixture();
    const { code } = t.pairing.issue();
    for (let i = 0; i < 5; i++) await t.pm('/start WRONGWRO', '43');
    await t.pm(`/start ${code}`, '43');
    expect(t.store.isAllowed('43')).toBe(false);
    const second = t.pairing.issue().code;
    t.advance(11);
    await t.pm(`/start ${second}`, '44');
    expect(t.store.isAllowed('44')).toBe(false);
  });

  test('issuing a new code replaces the old one', () => {
    const t = telegramFixture();
    const first = t.pairing.issue().code;
    t.pairing.issue();
    expect(t.pairing.consume(first)).toBe('invalid');
  });
});

describe('strangers', () => {
  test('an unpaired chat gets no data and changes nothing', async () => {
    const t = telegramFixture();
    t.buyer('em muốn hoàn tiền');
    for (const cmd of ['/status', '/pending', '/pause', 'xin chào']) await t.pm(cmd, '99');
    await t.tap('a:send:x', '99');
    expect(t.port.sent).toEqual([]);
    expect(t.port.edits).toEqual([]);
    expect(t.settings.isPaused()).toBe(false);
    expect(t.port.answers).toEqual([{ id: 'cb1', text: 'Không có quyền' }]);
  });

  test('a paired user writing from a group is ignored', async () => {
    const t = telegramFixture();
    await t.pair();
    const before = t.port.sent.length;
    await t.pm('/pause', '42', 'group');
    await t.pm(`/start ${t.pairing.issue().code}`, '-100', 'supergroup');
    expect(t.port.sent.length).toBe(before);
    expect(t.settings.isPaused()).toBe(false);
    expect(t.store.isAllowed('-100')).toBe(false);
  });
});

describe('commands', () => {
  test('/pause and /resume flip the global pause as the owner', async () => {
    const t = telegramFixture();
    await t.pair();
    await t.pm('/pause');
    expect(t.settings.isPaused()).toBe(true);
    expect(t.port.textsTo('42').at(-1)).toContain('Đã tạm dừng Claude');
    expect(t.audit.recent(1)[0]).toMatchObject({ actor: 'owner', action: 'claude.paused' });
    await t.pm('/resume');
    expect(t.settings.isPaused()).toBe(false);
    expect(t.audit.recent(1)[0]).toMatchObject({ actor: 'owner', action: 'claude.resumed' });
  });

  test('/status marks autopilot shops', async () => {
    const t = telegramFixture();
    await t.pair();
    t.roster.set(t.shop.id, 'autopilot');
    await t.pm('/status');
    expect(t.port.textsTo('42').at(-1)).toContain('🤖 Tự động');
  });

  test('/status lists shops, counts, pause and duty', async () => {
    const t = telegramFixture();
    await t.pair();
    t.buyer('còn hàng không ạ');
    const b = t.buyer('em muốn hoàn tiền', 'c2');
    t.replies.escalate({ conversationId: b.conversationId, category: 'returns', reason: 'x', draftReply: null, sendHoldingMessage: false });
    await t.pm('/status');
    const text = t.port.textsTo('42').at(-1)!;
    expect(text).toContain('🧪 Shop Hà · Tự động · Đang hoạt động');
    expect(text).toContain('Cần duyệt: 1');
    expect(text).toContain('Chưa trả lời: 1');
    expect(text).toContain('Claude không trực');
    t.duty.onDuty = true;
    await t.pm('/status@shopdesk_bot');
    expect(t.port.textsTo('42').at(-1)).toContain('Claude đang trực');
  });

  test('/status shows the rollout stage: a shop in Chạy thử never reads as Tự động', async () => {
    const t = telegramFixture();
    await t.pair();
    t.repo.update(t.shop.id, { mode: 'auto', dryRun: true });
    await t.pm('/status');
    expect(t.port.textsTo('42').at(-1)).toContain('🧪 Shop Hà · Chạy thử · Đang hoạt động');
  });

  test('/pending sends a card per pending escalation, or says there are none', async () => {
    const t = telegramFixture();
    await t.pair();
    await t.pm('/pending');
    expect(t.port.textsTo('42').at(-1)).toBe('Không có gì cần duyệt');
    for (const c of ['c1', 'c2']) {
      const b = t.buyer('em muốn hoàn tiền', c);
      t.replies.escalate({ conversationId: b.conversationId, category: 'returns', reason: 'x', draftReply: 'nháp', sendHoldingMessage: false });
    }
    const before = t.port.sent.length;
    await t.pm('/pending');
    const cards = t.port.sent.slice(before);
    expect(cards).toHaveLength(2);
    for (const [i, e] of t.escalations.pending().entries()) expect(t.store.cardsFor(e.id)).toEqual([{ chatId: '42', messageId: cards[i]!.messageId }]);
  });

  test('/help and unknown commands list the commands', async () => {
    const t = telegramFixture();
    await t.pair();
    for (const cmd of ['/help', '/foo']) {
      await t.pm(cmd);
      for (const c of ['/status', '/pending', '/pause', '/resume']) expect(t.port.textsTo('42').at(-1)).toContain(c);
    }
  });
});

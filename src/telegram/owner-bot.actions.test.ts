import { expect, test } from 'vitest';
import { telegramFixture } from './test-helpers';

async function setup() {
  const t = telegramFixture();
  await t.pair();
  const b = t.buyer('em muốn hoàn tiền');
  const r = t.replies.escalate({ conversationId: b.conversationId, category: 'returns', reason: 'sensitive_topic', draftReply: 'Dạ shop kiểm tra ạ', sendHoldingMessage: false });
  if (r.status !== 'escalated') throw new Error('expected escalation');
  await t.bot.sendCard(r.escalationId);
  const card = t.port.sent.at(-1)!;
  const outbox = () => t.db.prepare("SELECT origin, text FROM outbox WHERE status = 'queued' ORDER BY rowid").all() as { origin: string; text: string }[];
  const lastAnswer = () => t.port.answers.at(-1)?.text;
  const lastEdit = () => t.port.edits.at(-1)!;
  const lastText = () => t.port.textsTo('42').at(-1)!;
  return { ...t, id: r.escalationId, card, outbox, lastAnswer, lastEdit, lastText };
}

test('Gửi sends the draft as the owner and edits the card', async () => {
  const t = await setup();
  await t.tap(`a:send:${t.id}`, '42', t.card.messageId);
  expect(t.escalations.get(t.id)?.status).toBe('sent_draft');
  expect(t.outbox()).toEqual([{ origin: 'owner_telegram', text: 'Dạ shop kiểm tra ạ' }]);
  expect(t.lastAnswer()).toBe('Đã gửi');
  expect(t.lastEdit()).toMatchObject({ chatId: '42', messageId: t.card.messageId });
  expect(t.lastEdit().text).toContain('✅ Đã gửi tin Claude soạn');
  expect(t.lastEdit().keyboard).toBeNull();
});

test('a stale tap sends nothing and shows the real outcome', async () => {
  const t = await setup();
  await t.tap(`a:send:${t.id}`, '42', t.card.messageId);
  await t.tap(`a:send:${t.id}`, '42', t.card.messageId);
  expect(t.outbox()).toHaveLength(1);
  expect(t.lastAnswer()).toBe('Mục này đã được xử lý');

  const u = await setup();
  u.replies.act(u.id, 'ignore');
  await u.tap(`a:send:${u.id}`, '42', u.card.messageId);
  expect(u.outbox()).toEqual([]);
  expect(u.lastAnswer()).toBe('Mục này đã được xử lý');
  expect(u.lastEdit().text).toContain('❌ Đã bỏ qua');
});

test('Sửa asks for text, then sends it verbatim and offers Ghi nhớ', async () => {
  const t = await setup();
  await t.tap(`a:edit:${t.id}`);
  const prompt = t.port.sent.at(-1)!;
  expect(prompt.text).toContain('Gõ tin gửi cho Khách Hà');
  expect(prompt.forceReply).toBe(true);
  await t.pm('Dạ shop đổi size M cho mình ạ');
  expect(t.escalations.get(t.id)).toMatchObject({ status: 'sent_edited', ownerText: 'Dạ shop đổi size M cho mình ạ' });
  expect(t.outbox()).toEqual([{ origin: 'owner_telegram', text: 'Dạ shop đổi size M cho mình ạ' }]);
  expect(t.lastEdit().keyboard).toEqual([[{ text: '📌 Ghi nhớ', data: `a:mem:${t.id}` }]]);
});

test('Sửa text blocked by the guard sends nothing, explains, and waits for a retry', async () => {
  const t = await setup();
  await t.tap(`a:edit:${t.id}`);
  await t.pm('zalo 0901234567');
  expect(t.outbox()).toEqual([]);
  expect(t.escalations.get(t.id)?.status).toBe('pending');
  expect(t.lastText()).toContain('Có số điện thoại');
  expect(t.lastText()).toContain('Có từ bị sàn cấm');
  await t.pm('Dạ shop gửi lại ạ');
  expect(t.escalations.get(t.id)?.status).toBe('sent_edited');
});

test('Bảo Claude records the instruction and sends nothing to the buyer', async () => {
  const t = await setup();
  await t.tap(`a:instr:${t.id}`);
  expect(t.port.sent.at(-1)!.forceReply).toBe(true);
  await t.pm('Cho khách đổi size, shop chịu phí ship');
  expect(t.escalations.get(t.id)).toMatchObject({ status: 'instructed', ownerText: 'Cho khách đổi size, shop chịu phí ship' });
  expect(t.outbox()).toEqual([]);
});

test('Bỏ qua ignores and sends nothing', async () => {
  const t = await setup();
  await t.tap(`a:ign:${t.id}`);
  expect(t.escalations.get(t.id)?.status).toBe('ignored');
  expect(t.outbox()).toEqual([]);
});

test('/cancel stops waiting; the next text goes nowhere', async () => {
  const t = await setup();
  await t.tap(`a:edit:${t.id}`);
  await t.pm('/cancel');
  expect(t.lastText()).toBe('Đã hủy');
  await t.pm('Dạ ok ạ');
  expect(t.outbox()).toEqual([]);
  expect(t.escalations.get(t.id)?.status).toBe('pending');
});

test('waiting for text expires after 15 minutes', async () => {
  const t = await setup();
  await t.tap(`a:edit:${t.id}`);
  t.advance(16);
  await t.pm('Dạ ok ạ');
  expect(t.outbox()).toEqual([]);
});

test('Ghi nhớ proposes the owner answer once, then removes the button', async () => {
  const t = await setup();
  await t.tap(`a:edit:${t.id}`);
  await t.pm('Dạ shop đổi size M cho mình ạ');
  await t.tap(`a:mem:${t.id}`);
  await t.tap(`a:mem:${t.id}`);
  const proposals = t.handbooks.proposals();
  expect(proposals).toHaveLength(1);
  expect(proposals[0]).toMatchObject({ scope: `shop:${t.shop.id}`, text: 'Dạ shop đổi size M cho mình ạ', reason: 'Chủ shop trả lời qua Telegram' });
  expect(t.lastEdit().keyboard).toBeNull();
});

test('Ghi nhớ on an answer without owner text has nothing to remember', async () => {
  const t = await setup();
  await t.tap(`a:send:${t.id}`);
  await t.tap(`a:mem:${t.id}`);
  expect(t.lastAnswer()).toBe('Không có gì để ghi nhớ');
  expect(t.handbooks.proposals()).toEqual([]);
});

test('garbage callback data is answered without throwing', async () => {
  const t = await setup();
  await t.tap('a:send:');
  await t.tap('x');
  await t.tap('a:nuke:abc');
  expect(t.port.answers.slice(-3).every((a) => a.text === 'Mục này đã được xử lý')).toBe(true);
  expect(t.outbox()).toEqual([]);
});

test('a removed chat gets no more card updates', async () => {
  const t = await setup();
  t.store.removeChat('42');
  const before = t.port.edits.length;
  t.buyer('em gửi ảnh nhé');
  t.replies.escalate({ conversationId: t.escalations.get(t.id)!.conversationId, category: 'returns', reason: 'x', draftReply: 'nháp mới' });
  await t.bot.refreshCards(t.id);
  expect(t.port.edits.length).toBe(before);
  expect(t.port.sent.some((m) => m.chatId === '42' && m.text.includes('nháp mới'))).toBe(false);
});

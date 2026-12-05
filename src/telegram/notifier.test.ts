import { expect, test } from 'vitest';
import { TelegramNotifier } from './notifier';
import { telegramFixture } from './test-helpers';

async function setup(chats = ['42']) {
  const t = telegramFixture();
  for (const c of chats) await t.pair(c);
  const logs: string[] = [];
  const notifier = new TelegramNotifier({ bot: t.bot, bus: t.bus, escalations: t.escalations, store: t.store, settings: t.settings, port: t.port, shops: t.repo, inbox: t.inbox, duty: () => t.duty, roster: t.roster, log: (m) => logs.push(m), now: () => t.clock.now });
  notifier.start();
  const before = t.port.sent.length;
  const escalate = (conv = 'c1') => {
    const b = t.buyer('em muốn hoàn tiền', conv);
    const r = t.replies.escalate({ conversationId: b.conversationId, category: 'returns', reason: 'sensitive_topic', draftReply: 'Dạ shop kiểm tra ạ', sendHoldingMessage: false });
    if (r.status !== 'escalated') throw new Error('expected escalation');
    return r.escalationId;
  };
  const newSent = () => t.port.sent.slice(before);
  return { ...t, notifier, logs, escalate, newSent };
}

test('an escalation sends one card per paired chat; resolving it in the app edits them', async () => {
  const t = await setup(['42', '43']);
  const id = t.escalate();
  await t.notifier.idle();
  expect(t.newSent().map((m) => m.chatId)).toEqual(['42', '43']);
  expect(t.store.cardsFor(id)).toHaveLength(2);
  t.replies.act(id, 'send');
  await t.notifier.idle();
  expect(t.port.edits.map((e) => e.chatId)).toEqual(['42', '43']);
  expect(t.port.edits.every((e) => e.text.includes('✅ Đã gửi tin Claude soạn'))).toBe(true);
});

test('Telegram down: no throw, no token in logs; the next tick sends the card once', async () => {
  const t = await setup();
  t.port.failing = true;
  const id = t.escalate();
  await t.notifier.idle();
  expect(t.store.cardsFor(id)).toEqual([]);
  expect(t.logs.join('\n')).toContain('network down');
  t.port.failing = false;
  await t.notifier.tick();
  await t.notifier.tick();
  expect(t.newSent()).toHaveLength(1);
  expect(t.store.cardsFor(id)).toHaveLength(1);
});

test('errors are logged with anything token-shaped redacted', async () => {
  const t = await setup();
  t.port.send = async () => {
    throw new Error('fetch https://api.telegram.org/bot123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsawA/sendMessage failed');
  };
  t.escalate();
  await t.notifier.idle();
  expect(t.logs.join('\n')).not.toContain('AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsawA');
  expect(t.logs.join('\n')).toContain('[token]');
});

test('nobody paired yet: nothing is sent until a chat pairs and the tick runs', async () => {
  const t = await setup([]);
  const id = t.escalate();
  await t.notifier.idle();
  expect(t.port.sent).toEqual([]);
  await t.pair('42');
  await t.notifier.tick();
  expect(t.store.cardsFor(id)).toHaveLength(1);
});

test('one reminder per escalation after 30 minutes, as a reply to the card', async () => {
  const t = await setup();
  const id = t.escalate();
  await t.notifier.idle();
  const card = t.store.cardsFor(id)[0]!;
  t.advance(29);
  await t.notifier.tick();
  expect(t.newSent()).toHaveLength(1);
  t.advance(2);
  await t.notifier.tick();
  const reminder = t.newSent().at(-1)!;
  expect(reminder.text).toContain('⏰ Nhắc: Khách Hà (Shop Hà) chờ duyệt 31 phút');
  expect(reminder.replyTo).toBe(card.messageId);
  t.advance(14);
  await t.notifier.tick();
  expect(t.newSent()).toHaveLength(2);
});

test('the reminder delay is a setting', async () => {
  const t = await setup();
  t.settings.set('telegram.reminderMinutes', '5');
  t.escalate();
  await t.notifier.idle();
  t.advance(6);
  await t.notifier.tick();
  expect(t.newSent().at(-1)!.text).toContain('⏰ Nhắc');
});

test('an expired escalation card says nothing was sent', async () => {
  const t = await setup();
  t.escalate();
  await t.notifier.idle();
  t.advance(13 * 60);
  t.replies.expireStale(12 * 3_600_000);
  await t.notifier.idle();
  expect(t.port.edits.at(-1)!.text).toContain('⌛ Hết hạn, không gửi gì');
});

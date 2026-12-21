import { afterEach, beforeEach, expect, test } from 'vitest';
import { startFakeTelegramApi, type FakeTelegram } from './fake-telegram-api';
import { startGrammyBot } from './grammy-port';
import type { Incoming } from './port';

let fake: FakeTelegram;
let stops: (() => Promise<void>)[] = [];

beforeEach(async () => {
  fake = await startFakeTelegramApi();
  stops = [];
});

afterEach(async () => {
  for (const stop of stops) await stop();
  await fake.close();
});

async function start(onUpdate: (u: Incoming) => Promise<void> = async () => {}) {
  const bot = await startGrammyBot({ token: fake.token, apiRoot: fake.apiRoot, onUpdate, log: () => {} });
  stops.push(bot.stop);
  return bot;
}

test('starts, reports the bot username and delivers messages', async () => {
  const got: Incoming[] = [];
  const bot = await start(async (u) => void got.push(u));
  expect(bot.username).toBe('shopdesk_test_bot');
  fake.pushMessage('42', '/start ABC', 'Bố Hà');
  await fake.waitFor(() => got.length > 0);
  expect(got[0]).toEqual({ kind: 'message', chatId: '42', chatType: 'private', name: 'Bố Hà', text: '/start ABC' });
});

test('send, edit and answer map to the Bot API with HTML and inline keyboards', async () => {
  const got: Incoming[] = [];
  const bot = await start(async (u) => void got.push(u));
  const id = await bot.port.send('42', '<b>hi</b>', [[{ text: '✅ Gửi', data: 'a:send:e1' }]]);
  const sent = fake.sent.find((s) => s.method === 'sendMessage')!;
  expect(sent).toMatchObject({ chat_id: '42', text: '<b>hi</b>', message_id: id });
  expect(sent.body).toMatchObject({ parse_mode: 'HTML', link_preview_options: { is_disabled: true }, reply_markup: { inline_keyboard: [[{ text: '✅ Gửi', callback_data: 'a:send:e1' }]] } });

  await bot.port.send('42', 'gõ đi', null, { forceReply: true, replyTo: id });
  expect(fake.sent.at(-1)!.body).toMatchObject({ reply_markup: { force_reply: true }, reply_parameters: { message_id: id } });

  await bot.port.edit('42', id, 'xong', null);
  expect(fake.sent.at(-1)).toMatchObject({ method: 'editMessageText', chat_id: '42', message_id: id, text: 'xong' });
  expect(fake.sent.at(-1)!.body).toMatchObject({ reply_markup: { inline_keyboard: [] } });

  fake.pushCallback('42', id, 'a:send:e1');
  await fake.waitFor(() => got.length > 0);
  expect(got[0]).toMatchObject({ kind: 'callback', chatId: '42', chatType: 'private', messageId: id, data: 'a:send:e1' });
  await bot.port.answer((got[0] as { id: string }).id, 'Đã gửi');
  expect(fake.sent.at(-1)).toMatchObject({ method: 'answerCallbackQuery', text: 'Đã gửi' });
});

test('editing a message to the same content is not an error', async () => {
  const bot = await start();
  const id = await bot.port.send('42', 'a');
  fake.notModified = true;
  await expect(bot.port.edit('42', id, 'a', null)).resolves.toBeUndefined();
});

test('a handler error is logged and polling continues', async () => {
  const logs: string[] = [];
  const got: string[] = [];
  const bot = await startGrammyBot({
    token: fake.token,
    apiRoot: fake.apiRoot,
    log: (m) => logs.push(m),
    onUpdate: async (u) => {
      if (u.kind === 'message' && u.text === 'boom') throw new Error('kaboom');
      if (u.kind === 'message') got.push(u.text);
    },
  });
  stops.push(bot.stop);
  fake.pushMessage('42', 'boom');
  fake.pushMessage('42', 'after');
  await fake.waitFor(() => got.includes('after'));
  expect(logs.join('\n')).toContain('kaboom');
});

test('a rejected token fails with invalid_token and leaks nothing', async () => {
  fake.rejectToken = true;
  await expect(startGrammyBot({ token: fake.token, apiRoot: fake.apiRoot, onUpdate: async () => {}, log: () => {} })).rejects.toThrow(/^invalid_token$/);
});

test('an unreachable API fails with telegram_unreachable', async () => {
  await fake.close();
  await expect(startGrammyBot({ token: fake.token, apiRoot: fake.apiRoot, onUpdate: async () => {}, log: () => {} })).rejects.toThrow(/^telegram_unreachable$/);
  fake = await startFakeTelegramApi();
});

test('polling that ends with an error reports why, once', async () => {
  const stopped: string[] = [];
  fake.conflict = true;
  const bot = await startGrammyBot({ token: fake.token, apiRoot: fake.apiRoot, onUpdate: async () => {}, log: () => {}, onStopped: (r) => stopped.push(r) });
  stops.push(bot.stop);
  await fake.waitFor(() => stopped.length > 0);
  expect(stopped).toEqual(['conflict']);
});

test('a deliberate stop is not reported as stopped polling', async () => {
  const stopped: string[] = [];
  const bot = await startGrammyBot({ token: fake.token, apiRoot: fake.apiRoot, onUpdate: async () => {}, log: () => {}, onStopped: (r) => stopped.push(r) });
  await bot.stop();
  await new Promise((r) => setTimeout(r, 100));
  expect(stopped).toEqual([]);
});

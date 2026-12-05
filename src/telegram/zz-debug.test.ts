import { test } from 'vitest';
import { startFakeTelegramApi } from './fake-telegram-api';
import { startGrammyBot } from './grammy-port';
test('debug', async () => {
  const fake = await startFakeTelegramApi();
  let t = Date.now();
  await fake.close();
  console.log('close ms', Date.now() - t);
  t = Date.now();
  await startGrammyBot({ token: fake.token, apiRoot: fake.apiRoot, onUpdate: async () => {}, log: () => {} }).catch((e) => console.log('err', e.message));
  console.log('start ms', Date.now() - t);
}, 60_000);

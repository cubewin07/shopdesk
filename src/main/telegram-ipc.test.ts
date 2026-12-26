import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { replyFixture } from '../core/replies/test-helpers';
import { MemorySecretStore, secretKeys } from '../core/secrets';
import { CHANNELS, type TelegramStatus } from '../shared/ipc';
import type { GrammyBot } from '../telegram/grammy-port';
import { PairingCodes } from '../telegram/pairing';
import { SwitchablePort } from '../telegram/switchable-port';
import { TelegramStore } from '../telegram/telegram-store';
import type { IpcMainLike } from './ipc';
import { TelegramHost } from './telegram-host';
import { registerTelegramIpc } from './telegram-ipc';

class FakeIpcMain implements IpcMainLike {
  handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
  handle(channel: string, fn: (event: unknown, ...args: unknown[]) => unknown) {
    this.handlers.set(channel, fn);
  }
  on() {}
  async invoke(channel: string, ...args: unknown[]) {
    const fn = this.handlers.get(channel);
    if (!fn) throw new Error(`no handler for ${channel}`);
    return fn({}, ...args);
  }
}

// Obviously fake, built at runtime so secret scanners don't flag a literal.
const TOKEN = `123456789:${'x'.repeat(35)}`;

let f: ReturnType<typeof replyFixture>;
let ipc: FakeIpcMain;
let secrets: MemorySecretStore;
let store: TelegramStore;
let failWith: string | null;
let sent: { chatId: string; text: string }[];
let host: TelegramHost;
let port: SwitchablePort;
let starts: number;
let stopPolling: ((reason: 'conflict' | 'error') => void) | undefined;

beforeEach(async () => {
  f = replyFixture();
  ipc = new FakeIpcMain();
  secrets = new MemorySecretStore();
  store = new TelegramStore(f.db);
  failWith = null;
  sent = [];
  starts = 0;
  stopPolling = undefined;
  const makeBot = async (o: { onStopped?: (reason: 'conflict' | 'error') => void }): Promise<GrammyBot> => {
    starts++;
    if (failWith) throw new Error(failWith);
    stopPolling = o.onStopped;
    return {
      username: 'shop_ha_bot',
      stop: async () => {},
      port: {
        send: async (chatId, text) => (sent.push({ chatId, text }), 1),
        edit: async () => {},
        answer: async () => {},
      },
    };
  };
  port = new SwitchablePort();
  host = new TelegramHost({ secrets, store, pairing: new PairingCodes(), port, audit: f.audit, bus: f.bus, makeBot, onUpdate: async () => {}, log: () => {} });
  registerTelegramIpc(ipc, host);
  await host.start();
});

afterEach(() => {
  vi.useRealTimers();
});

const status = () => ipc.invoke(CHANNELS.telegramStatus) as Promise<TelegramStatus>;

test('starts off without a token', async () => {
  expect(await status()).toEqual({ configured: false, state: 'off', botUsername: null, error: null, chats: [] });
});

test('a malformed token is rejected and nothing is stored', async () => {
  await expect(ipc.invoke(CHANNELS.telegramSetToken, 'bad')).rejects.toThrow();
  expect(secrets.get(secretKeys.telegramToken)).toBeNull();
});

test('a valid token is stored, the bot runs, and the token is never exposed', async () => {
  await ipc.invoke(CHANNELS.telegramSetToken, ` ${TOKEN} `);
  expect(secrets.get(secretKeys.telegramToken)).toBe(TOKEN);
  const s = await status();
  expect(s).toMatchObject({ configured: true, state: 'running', botUsername: 'shop_ha_bot', error: null });
  expect(JSON.stringify(s)).not.toContain(TOKEN);
  expect(JSON.stringify(f.audit.recent(50))).not.toContain(TOKEN);
  expect(f.audit.recent(1)[0]).toMatchObject({ actor: 'operator', action: 'telegram.token_set' });
  expect(f.events).toContainEqual({ type: 'telegram.changed' });
});

test('a rejected token shows invalid_token', async () => {
  failWith = 'invalid_token';
  await ipc.invoke(CHANNELS.telegramSetToken, TOKEN);
  expect(await status()).toMatchObject({ configured: true, state: 'error', error: 'invalid_token' });
});

test('clearing the token stops the bot and keeps paired chats', async () => {
  await ipc.invoke(CHANNELS.telegramSetToken, TOKEN);
  store.addChat('42', 'Bố');
  await ipc.invoke(CHANNELS.telegramClearToken);
  expect(secrets.get(secretKeys.telegramToken)).toBeNull();
  expect(await status()).toMatchObject({ configured: false, state: 'off', chats: [{ chatId: '42', name: 'Bố' }] });
  expect(f.audit.recent(1)[0]).toMatchObject({ action: 'telegram.token_cleared' });
});

test('pairing codes, removing chats and the test message', async () => {
  const { code } = (await ipc.invoke(CHANNELS.telegramPairingCode)) as { code: string };
  expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/);
  store.addChat('42', 'Bố');
  expect(await ipc.invoke(CHANNELS.telegramSendTest)).toEqual({ sent: 0, error: 'not_running' });
  await ipc.invoke(CHANNELS.telegramSetToken, TOKEN);
  expect(await ipc.invoke(CHANNELS.telegramSendTest)).toEqual({ sent: 1, error: null });
  expect(sent[0]?.chatId).toBe('42');
  await expect(ipc.invoke(CHANNELS.telegramRemoveChat, 'abc')).rejects.toThrow();
  await ipc.invoke(CHANNELS.telegramRemoveChat, '42');
  expect(store.isAllowed('42')).toBe(false);
  expect(f.audit.recent(1)[0]).toMatchObject({ actor: 'operator', action: 'telegram.unpaired' });
});

test('polling that stops on its own shows an error and restarts the bot a minute later', async () => {
  await ipc.invoke(CHANNELS.telegramSetToken, TOKEN);
  vi.useFakeTimers();
  const before = starts;
  stopPolling?.('conflict');
  expect(await status()).toMatchObject({ state: 'error', error: 'telegram_polling_stopped', botUsername: null });
  expect(f.events).toContainEqual({ type: 'telegram.changed' });
  await vi.advanceTimersByTimeAsync(60_000);
  expect(starts).toBe(before + 1);
  expect(await status()).toMatchObject({ state: 'running', error: null });
});

test('while another program polls the bot, alerts and drafts still reach the owner', async () => {
  await ipc.invoke(CHANNELS.telegramSetToken, TOKEN);
  vi.useFakeTimers();
  stopPolling?.('conflict');
  await vi.advanceTimersByTimeAsync(1_000);
  await port.send('42', 'Cần duyệt');
  expect(sent).toEqual([{ chatId: '42', text: 'Cần duyệt' }]);
  await ipc.invoke(CHANNELS.telegramClearToken);
  expect(port.live).toBe(false);
});

test('a stop report from a bot that was already replaced is ignored', async () => {
  await ipc.invoke(CHANNELS.telegramSetToken, TOKEN);
  const old = stopPolling;
  await host.start();
  old?.('error');
  expect(await status()).toMatchObject({ state: 'running' });
});

import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * A tiny stand-in for the Telegram Bot API, for tests only (never imported by the app).
 * Automated tests must never reach api.telegram.org.
 */
export interface FakeTelegram {
  apiRoot: string;
  /** A token in the real format; any other token gets 401. */
  token: string;
  sent: { method: string; chat_id?: string; text?: string; message_id?: number; body: Record<string, unknown> }[];
  rejectToken: boolean;
  /** Make the next edits fail with Telegram's "message is not modified" error. */
  notModified: boolean;
  /** Answer getUpdates with 409 Conflict, as when another instance is polling the same bot. */
  conflict: boolean;
  pushMessage(chatId: string, text: string, name?: string, chatType?: string): void;
  pushCallback(chatId: string, messageId: number, data: string): void;
  waitFor(pred: () => boolean, timeoutMs?: number): Promise<void>;
  close(): Promise<void>;
}

// Obviously fake, built at runtime so secret scanners don't flag a literal.
const TOKEN = `123456789:${'x'.repeat(35)}`;
const BOT = { id: 123456789, is_bot: true, first_name: 'ShopDesk test', username: 'shopdesk_test_bot', can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false };

export async function startFakeTelegramApi(): Promise<FakeTelegram> {
  const updates: Record<string, unknown>[] = [];
  const pollers = new Set<() => void>();
  let updateId = 0;
  let messageId = 1000;
  let cb = 0;
  const now = () => Math.floor(Date.now() / 1000);

  const fake: FakeTelegram = {
    apiRoot: '',
    token: TOKEN,
    sent: [],
    rejectToken: false,
    notModified: false,
    conflict: false,
    pushMessage(chatId, text, name = 'Bố', chatType = 'private') {
      const user = { id: Number(chatId), is_bot: false, first_name: name };
      push({ message: { message_id: ++messageId, date: now(), chat: { id: Number(chatId), type: chatType, first_name: name }, from: user, text } });
    },
    pushCallback(chatId, msgId, data) {
      const user = { id: Number(chatId), is_bot: false, first_name: 'Bố' };
      push({ callback_query: { id: `cb${++cb}`, from: user, chat_instance: 'ci', data, message: { message_id: msgId, date: now(), chat: { id: Number(chatId), type: 'private' }, text: 'card' } } });
    },
    async waitFor(pred, timeoutMs = 5000) {
      const until = Date.now() + timeoutMs;
      while (!pred()) {
        if (Date.now() > until) throw new Error('fake telegram: timed out waiting');
        await new Promise((r) => setTimeout(r, 20));
      }
    },
    close: () =>
      new Promise((done) => {
        for (const wake of pollers) wake();
        http.closeAllConnections();
        http.close(() => done());
      }),
  };

  function push(u: Record<string, unknown>) {
    updates.push({ update_id: ++updateId, ...u });
    for (const wake of pollers) wake();
  }

  const reply = (res: ServerResponse, status: number, body: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));

  const http = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const m = /^\/bot([^/]+)\/(\w+)$/.exec(req.url ?? '');
      if (!m || m[1] !== TOKEN || fake.rejectToken) return reply(res, 401, { ok: false, error_code: 401, description: 'Unauthorized' });
      const method = m[2]!;
      const raw = Buffer.concat(chunks).toString('utf8');
      const body = (raw ? JSON.parse(raw) : {}) as Record<string, unknown>;
      const ok = (result: unknown) => reply(res, 200, { ok: true, result });
      switch (method) {
        case 'getMe':
          return ok(BOT);
        case 'getUpdates': {
          if (fake.conflict) return reply(res, 409, { ok: false, error_code: 409, description: 'Conflict: terminated by other getUpdates request; make sure that only one bot instance is running' });
          const offset = Number(body.offset ?? 0);
          const ready = () => updates.filter((u) => (u.update_id as number) >= offset);
          if (ready().length || Number(body.timeout ?? 0) === 0) return ok(ready());
          const wake = () => {
            clearTimeout(timer);
            pollers.delete(wake);
            if (!res.writableEnded) ok(ready());
          };
          const timer = setTimeout(wake, 1000);
          pollers.add(wake);
          return;
        }
        case 'sendMessage': {
          const id = ++messageId;
          fake.sent.push({ method, chat_id: String(body.chat_id), text: String(body.text), message_id: id, body });
          return ok({ message_id: id, date: now(), chat: { id: Number(body.chat_id), type: 'private' }, text: body.text });
        }
        case 'editMessageText':
          if (fake.notModified) return reply(res, 400, { ok: false, error_code: 400, description: 'Bad Request: message is not modified: specified new message content and reply markup are exactly the same' });
          fake.sent.push({ method, chat_id: String(body.chat_id), text: String(body.text), message_id: Number(body.message_id), body });
          return ok(true);
        case 'answerCallbackQuery':
          fake.sent.push({ method, text: body.text === undefined ? undefined : String(body.text), body });
          return ok(true);
        default:
          fake.sent.push({ method, body });
          return ok(true);
      }
    });
  });

  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
  fake.apiRoot = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  return fake;
}

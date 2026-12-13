// Long-running link to ShopDesk's Telegram bot for the sapo-claude runner. Runs under ShopDesk's
// Electron so safeStorage can unlock the bot key; the key never leaves this process.
// stdout, one JSON per line: {type:'ready', bot, owners} | {type:'update', update} | {type:'result', reqId, ok, result|error} | {type:'error', error}
// stdin, one JSON per line: {reqId, method, params}; only the methods below. chat_id '*' = every paired chat.
// Only updates from paired chats (ShopDesk's telegram_chats) are passed on.
const { app, safeStorage } = require('electron');
const path = require('node:path');
const readline = require('node:readline');

const METHODS = new Set(['sendMessage', 'answerCallbackQuery', 'editMessageReplyMarkup']);
app.setName('ShopDesk');
app.dock?.hide();
const out = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);

app.whenReady().then(async () => {
  let token;
  let owners;
  try {
    const Database = require('better-sqlite3');
    const db = new Database(path.join(app.getPath('appData'), 'ShopDesk', 'shopdesk.sqlite'), { readonly: true });
    const row = db.prepare("SELECT value FROM secrets WHERE key = 'telegram-token'").get();
    owners = db.prepare('SELECT chat_id FROM telegram_chats').all().map((r) => String(r.chat_id));
    db.close();
    if (!row) throw new Error('ShopDesk has no Telegram bot yet');
    if (owners.length === 0) throw new Error('ShopDesk bot is not paired with any chat');
    if (!safeStorage.isEncryptionAvailable()) throw new Error('ShopDesk SecretStore unavailable');
    token = safeStorage.decryptString(row.value);
  } catch (e) {
    out({ type: 'error', error: e instanceof Error ? e.message : String(e) });
    return app.exit(1);
  }

  const once = (method, body) =>
    fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) }).then((r) => r.json());
  // One retry: Telegram's API occasionally drops a connection.
  const api = (method, body) => once(method, body).catch(() => new Promise((r) => setTimeout(r, 1500)).then(() => once(method, body)));

  const me = await api('getMe').catch(() => null);
  if (!me?.ok) {
    out({ type: 'error', error: 'Telegram rejected ShopDesk bot key or is unreachable' });
    return app.exit(1);
  }
  out({ type: 'ready', bot: me.result.username, owners });

  readline.createInterface({ input: process.stdin }).on('line', async (line) => {
    let req;
    try {
      req = JSON.parse(line);
    } catch {
      return;
    }
    if (!METHODS.has(req.method)) return out({ type: 'result', reqId: req.reqId, ok: false, error: 'method not allowed' });
    try {
      const params = req.params ?? {};
      if (params.chat_id === '*') {
        const results = [];
        for (const chat_id of owners) {
          const r = await api(req.method, { ...params, chat_id });
          if (!r.ok) throw new Error(r.description ?? 'telegram error');
          results.push({ chatId: chat_id, messageId: r.result.message_id });
        }
        return out({ type: 'result', reqId: req.reqId, ok: true, result: results });
      }
      if (params.chat_id !== undefined && !owners.includes(String(params.chat_id))) throw new Error('chat not paired');
      const r = await api(req.method, params);
      out(r.ok ? { type: 'result', reqId: req.reqId, ok: true, result: r.result } : { type: 'result', reqId: req.reqId, ok: false, error: r.description ?? 'telegram error' });
    } catch (e) {
      out({ type: 'result', reqId: req.reqId, ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  });
  process.stdin.on('end', () => app.exit(0));

  let offset = 0;
  for (;;) {
    const r = await once('getUpdates', { offset, timeout: 25, allowed_updates: ['message', 'callback_query'] }).catch(() => null);
    if (!r?.ok) {
      if (r?.error_code === 409) out({ type: 'error', error: 'another program is reading this bot (is the ShopDesk app open?)' });
      await new Promise((res) => setTimeout(res, 5000));
      continue;
    }
    for (const u of r.result) {
      offset = u.update_id + 1;
      const chat = u.callback_query?.message?.chat?.id ?? u.message?.chat?.id;
      if (chat !== undefined && owners.includes(String(chat))) out({ type: 'update', update: u });
    }
  }
});

// Sends one Telegram message (stdin) to every chat paired with ShopDesk's bot, using the key in
// ShopDesk's own SecretStore. Runs under ShopDesk's Electron so safeStorage can decrypt the key;
// the key never leaves this process. Prints "ok <bot>" or an error. Used by the sapo-claude runner.
//   node_modules/.bin/electron scripts/shopdesk-telegram-send.cjs < message.txt
//   node_modules/.bin/electron scripts/shopdesk-telegram-send.cjs --check
const { app, safeStorage } = require('electron');
const path = require('node:path');

app.setName('ShopDesk');
app.dock?.hide();

const readStdin = () =>
  new Promise((resolve) => {
    let s = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => (s += c));
    process.stdin.on('end', () => resolve(s));
  });

app.whenReady().then(async () => {
  let code = 0;
  try {
    const check = process.argv.includes('--check');
    const text = check ? '' : (await readStdin()).trim();
    if (!check && !text) throw new Error('empty message');
    const Database = require('better-sqlite3');
    const db = new Database(path.join(app.getPath('appData'), 'ShopDesk', 'shopdesk.sqlite'), { readonly: true });
    const row = db.prepare("SELECT value FROM secrets WHERE key = 'telegram-token'").get();
    const chatIds = db.prepare('SELECT chat_id FROM telegram_chats').all().map((r) => String(r.chat_id));
    db.close();
    if (!row) throw new Error('ShopDesk has no Telegram bot yet');
    if (chatIds.length === 0) throw new Error('ShopDesk bot is not paired with any chat');
    if (!safeStorage.isEncryptionAvailable()) throw new Error('ShopDesk SecretStore unavailable');
    const token = safeStorage.decryptString(row.value);
    const once = (method, body) =>
      fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) }).then((r) => r.json());
    // One retry: Telegram's API occasionally drops a connection.
    const api = (method, body) => once(method, body).catch(() => new Promise((r) => setTimeout(r, 1500)).then(() => once(method, body)));
    const me = await api('getMe');
    if (!me.ok) throw new Error('Telegram rejected ShopDesk bot key');
    if (!check) {
      for (const chat_id of chatIds) {
        const r = await api('sendMessage', { chat_id, text: text.slice(0, 4000), disable_web_page_preview: true });
        if (!r.ok) throw new Error(`send failed: ${r.description ?? 'unknown'}`);
      }
    }
    console.log(`ok @${me.result.username} ${chatIds.length}`);
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    code = 1;
  }
  app.exit(code);
});

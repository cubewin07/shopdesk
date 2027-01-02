// sapo-claude: the chat autopilot as a plain terminal process, without the ShopDesk app.
//   Sapo (Chrome extension) says "a buyer wrote"  →  AutoShopee ShopManager confirms the chat waits
//   →  `claude -p` reads it with AutoShopee read tools and decides  →  ShopDesk's gate and guard
//   →  send through AutoShopee (--send) or a Telegram draft (default).
// AutoShopee is also polled every 90 s, so a message Sapo misses is still answered.
// Run: scripts/sapo-claude.sh [--send] [--model <id>] [--port <n>] | scripts/sapo-claude.sh --setup
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { toDetections } from '../connectors/sapo/detection';
import { parseSapoFrame, SapoPayloadError } from '../connectors/sapo/parse';
import { ShopManagerClient } from '../connectors/shopmanager/client';
import { SmSellersSchema } from '../connectors/shopmanager/schema';
import { SHOP_MANAGER_SILENT, ShopManagerConnector } from '../connectors/shopmanager/shopmanager-connector';
import type { ConnectorEvent, Message, PageHandle } from '../connectors/types';
import { startSapoBridge } from '../main/sapo/bridge';
import { DetectionRouter, type RouteTarget } from '../main/shopmanager/router';
import { readShopManagerToken } from '../main/shopmanager/token';
import { checkContent } from '../core/policy/guard';
import { parseClaudeOutput, type ClaudeRun } from './decision';
import { handleChat } from './handle-chat';
import { askForKey, clearClipboard, readClipboard, saveKey } from './key-mac';
import { KeyRecovery } from './key-update';
import { Repair, repairWorkDir, runRepairClaude } from './repair';
import { MissedChats } from './missed-chats';
import { CardStore, handleOwnerUpdate, type OwnerDeps } from './owner-telegram';
import { buildPrompt, claudeArgs, type ChatJob, type ChatPlatform } from './prompt';
import { TelegramLink } from './telegram-link';

const SM_URL = 'http://127.0.0.1:23090/mcp';
const CLAUDE_TIMEOUT_MS = 5 * 60_000;
const DEFAULT_PORT = 47830; // not ShopDesk's 47820: both can run side by side

const argv = process.argv.slice(2);
const flag = (name: string) => argv.includes(name);
const option = (name: string) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const SEND = flag('--send');
const MODEL = option('--model') ?? process.env.SAPO_CLAUDE_MODEL ?? 'claude-haiku-5-5';
const PORT = Number(option('--port') ?? DEFAULT_PORT);
/** One-time pass at start over chats already waiting: last activity within this many hours. */
const BACKLOG_HOURS = Number(option('--backlog-hours') ?? 0);
const BACKLOG_MAX = Number(option('--backlog-max') ?? 20);

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const configDir = path.join(homedir(), '.config', 'shopdesk-sapo-claude');
mkdirSync(path.join(configDir, 'claude-cwd'), { recursive: true, mode: 0o700 });

const time = () => new Date().toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false });
function log(msg: string): void {
  const line = `[${time()}] ${msg}`;
  console.log(line);
  appendFileSync(path.join(configDir, 'run.log'), `${new Date().toISOString()} ${msg}\n`);
}

/** The bridge token the Chrome extension must present; created once, readable by this user only. */
function bridgeToken(): string {
  const file = path.join(configDir, 'bridge-token');
  if (!existsSync(file)) writeFileSync(file, randomBytes(24).toString('base64url'), { mode: 0o600 });
  chmodSync(file, 0o600);
  return readFileSync(file, 'utf8').trim();
}

/** Lets the unpacked extension pick up the address and key itself (git-ignored, this user only). */
function writeExtensionConfig(): void {
  const file = fileURLToPath(new URL('../extension/local-config.json', import.meta.url));
  writeFileSync(file, JSON.stringify({ address: `http://127.0.0.1:${PORT}`, token: bridgeToken() }), { mode: 0o600 });
  chmodSync(file, 0o600);
}

if (flag('--setup')) {
  writeExtensionConfig();
  console.log('Đã ghi địa chỉ và mã cho tiện ích (extension/local-config.json). Tải lại tiện ích trong chrome://extensions.');
  console.log('Dán vào phần Tùy chọn của tiện ích ShopDesk Sapo trong Chrome:');
  console.log(`  Địa chỉ:      http://127.0.0.1:${PORT}`);
  console.log(`  Mã kết nối:   ${bridgeToken()}`);
  process.exit(0);
}

/** Whether ShopManager takes this key; only ever sent to ShopManager on this Mac. */
async function verifyKey(key: string): Promise<'ok' | 'rejected' | 'unreachable'> {
  let refused = false;
  const ok = await new ShopManagerClient({ url: SM_URL, token: key, timeoutMs: 10_000, onAuth: (a) => (refused = !a) }).health();
  return ok ? 'ok' : refused ? 'rejected' : 'unreachable';
}
const askWindow = askForKey();
/** Opus looks for the fault when getting a new key doesn't work; it only ever proposes a branch. */
const repair = new Repair({
  repoRoot,
  workDir: repairWorkDir(homedir()),
  runClaude: (cwd, text) => runRepairClaude(homedir(), cwd, text),
  tell: (text) => telegram(text),
  log,
  recentLog: () => readFileSync(path.join(configDir, 'run.log'), 'utf8').split('\n').slice(-60).join('\n'),
  secret: () => readShopManagerToken(homedir()),
  now: () => Date.now(),
});
const keyRecovery = new KeyRecovery({
  ask: askWindow.ask,
  closeAsk: askWindow.close,
  readClipboard,
  clearClipboard,
  verify: verifyKey,
  save: (key) => saveKey(path.join(homedir(), '.claude.json'), SM_URL, key),
  tell: (text) => (flag('--key') ? Promise.resolve() : telegram(text)),
  log,
  wait: (ms) => new Promise((r) => setTimeout(r, ms)),
  now: () => Date.now(),
  broken: (reason) => void (flag('--key') ? undefined : repair.start(reason)),
});

// --key: put in a new key now, with the same window; a runner already working picks it up by itself.
if (flag('--key')) {
  await keyRecovery.rejected();
  const key = readShopManagerToken(homedir());
  const ok = key !== null && (await verifyKey(key)) === 'ok';
  console.log(ok ? 'AutoShopee nhận mã đang lưu.' : 'AutoShopee chưa nhận mã đang lưu.');
  process.exit(ok ? 0 : 1);
}

const smToken = readShopManagerToken(homedir()) ?? '';
// Claude gets ShopManager through the read-only proxy (dist-standalone/sm-proxy.mjs), which shows it
// only its few read tools instead of ShopManager's ~300 (~100k tokens a step). One config per platform;
// the token stays in the environment, never on disk here.
const proxyPath = fileURLToPath(new URL('./sm-proxy.mjs', import.meta.url));
const mcpConfigFor = (platform: ChatPlatform): string => {
  const file = path.join(configDir, `mcp-${platform}.json`);
  writeFileSync(file, JSON.stringify({ mcpServers: { shopmanager: { type: 'stdio', command: process.execPath, args: [proxyPath, platform], env: { SHOPMANAGER_TOKEN: '${SHOPMANAGER_TOKEN}', SHOPMANAGER_URL: SM_URL } } } }), { mode: 0o600 });
  return file;
};
const mcpConfig = { shopee: mcpConfigFor('shopee'), tiktok: mcpConfigFor('tiktok') };

function runClaude(job: ChatJob, thread: Message[]): Promise<ClaudeRun> {
  const handbooks = {
    global: readFileSync(path.join(repoRoot, 'config/handbooks/global.vi.md'), 'utf8'),
    platform: readFileSync(path.join(repoRoot, `config/handbooks/platform-${job.platform}.vi.md`), 'utf8'),
  };
  return new Promise((resolve) => {
    const child = spawn('claude', claudeArgs({ model: MODEL, mcpConfigPath: mcpConfig[job.platform], platform: job.platform }), {
      cwd: path.join(configDir, 'claude-cwd'),
      env: { ...process.env, SHOPMANAGER_TOKEN: readShopManagerToken(homedir()) ?? smToken },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    child.stdout.on('data', (c: Buffer) => (out += c.toString('utf8')));
    child.stderr.on('data', () => {});
    const timer = setTimeout(() => child.kill('SIGTERM'), CLAUDE_TIMEOUT_MS);
    child.on('error', (e) => {
      clearTimeout(timer);
      log(`không chạy được claude: ${e.message}`);
      resolve({ text: '', isError: true });
    });
    child.on('close', () => {
      clearTimeout(timer);
      const r = parseClaudeOutput(out);
      if (/not logged in/i.test(r.text)) log('claude chưa đăng nhập: mở Terminal, chạy `claude`, gõ /login');
      resolve(r);
    });
    child.stdin.end(buildPrompt(job, handbooks, thread));
  });
}

/**
 * Telegram through ShopDesk's own bot (@shopdesk_cubewin_bot): a short-lived ShopDesk Electron
 * helper unlocks the key in ShopDesk's SecretStore and sends; the key never reaches this process.
 * SAPO_CLAUDE_TELEGRAM=<script> overrides it (the script gets the text as its argument), for tests.
 */
function telegramOneShot(text: string): Promise<void> {
  const override = process.env.SAPO_CLAUDE_TELEGRAM;
  const [cmd, args] = override
    ? ['bash', [override, text]]
    : [path.join(repoRoot, 'node_modules', '.bin', 'electron'), [path.join(repoRoot, 'scripts', 'shopdesk-telegram-send.cjs')]];
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (c: Buffer) => (out += c.toString('utf8')));
    child.stderr.on('data', (c: Buffer) => (out += c.toString('utf8')));
    child.on('error', (e) => (log(`telegram lỗi: ${e.message}`), resolve()));
    child.on('close', () => {
      if (!/^ok @|Gui OK/m.test(out)) log(`telegram chưa gửi được: ${out.trim().split('\n').at(-1)?.slice(0, 160) ?? ''}`);
      resolve();
    });
    child.stdin.end(override ? '' : text);
  });
}

// The owner's cards (🔔) with their ✅ button and reply-to-send; kept on disk so buttons survive a restart.
const cardsFile = path.join(configDir, 'cards.json');
const cards = CardStore.fromJSON(existsSync(cardsFile) ? JSON.parse(readFileSync(cardsFile, 'utf8')) : []);
const saveCards = () => writeFileSync(cardsFile, JSON.stringify(cards.toJSON()), { mode: 0o600 });
let telegramLink: TelegramLink | null = null;

/** Sends to the owner; with a card it gets a ✅ button (when there is a draft) and answers to replies. */
async function telegram(text: string, card?: { job: ChatJob; draft: string; productIds: string[] }): Promise<void> {
  if (!telegramLink?.owners.length) return telegramOneShot(text);
  const c = card ? cards.add({ ...card.job, draft: card.draft, productIds: card.productIds }) : null;
  const markup = c?.draft ? { reply_markup: { inline_keyboard: [[{ text: '✅ Gửi gợi ý', callback_data: `send:${c.id}` }]] } } : {};
  const r = await telegramLink.request('sendMessage', { chat_id: '*', text, disable_web_page_preview: true, ...markup });
  if (!r.ok) {
    log(`telegram chưa gửi được: ${r.error ?? ''}`);
    return telegramOneShot(text);
  }
  if (c) {
    for (const m of r.result as { chatId: string; messageId: number }[]) cards.linkMessage(c.id, m.chatId, m.messageId);
    saveCards();
  }
}

const client = new ShopManagerClient({ url: SM_URL, token: smToken, reloadToken: () => readShopManagerToken(homedir()), onAuth: (ok) => (ok ? keyRecovery.accepted() : void keyRecovery.rejected()) });
let healthy = await client.health();
while (!healthy && keyRecovery.active) {
  await new Promise((r) => setTimeout(r, 5_000));
  healthy = await client.health();
}
if (!healthy) {
  console.error('AutoShopee ShopManager chưa mở hoặc chưa đăng nhập (127.0.0.1:23090). Mở app rồi chạy lại.');
  process.exit(1);
}
const sellers = (await client.call('sm_system_context', { sections: ['sellers'] }, SmSellersSchema)).data.sellers.items.filter(
  (s): s is typeof s & { platform: ChatPlatform } => (s.platform === 'shopee' || s.platform === 'tiktok') && s.connected,
);

// One run at a time; the newest request per conversation wins; one Claude run per buyer message.
const queued = new Map<string, { job: ChatJob; connector: ShopManagerConnector }>();
/** Chat → last buyer message already given to Claude; kept on disk so a restart doesn't run Claude again. */
const handledFile = path.join(configDir, 'handled.json');
const handled = new Map<string, string>(existsSync(handledFile) ? (Object.entries(JSON.parse(readFileSync(handledFile, 'utf8')) as Record<string, string>)) : []);
let busy = false;
async function drain(): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    for (let next = queued.entries().next(); !next.done; next = queued.entries().next()) {
      const [key, { job, connector }] = next.value;
      queued.delete(key);
      try {
        const r = await handleChat(job, {
          send: SEND,
          getMessages: (id) => connector.getMessages(id),
          sendText: (id, text) => connector.sendText(id, text),
          sendCard: (id, productId) => connector.sendProductCard(id, productId),
          runClaude,
          telegram,
          log,
          now: () => new Date(),
          alreadyHandled: (id) => handled.get(job.localId) === id,
        });
        if (r.lastBuyerMessageId) {
          handled.set(job.localId, r.lastBuyerMessageId);
          writeFileSync(handledFile, JSON.stringify(Object.fromEntries(handled)), { mode: 0o600 });
        }
        log(`${job.platform} · ${job.shopName}: ${r.outcome}`);
      } catch (e) {
        log(`${job.platform} · ${job.shopName}: lỗi ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  } finally {
    busy = false;
  }
}

const noPage: PageHandle = { executeJavaScript: () => Promise.reject(new Error('no page')), url: () => 'about:blank', loadURL: () => Promise.resolve(), onDomReady: () => () => {} };
/** Every shop reports the same outage: one message, and none when it is the key (that has its own). */
let downToldAt = 0;
function tellDown(): void {
  if (keyRecovery.active || Date.now() - downToldAt < 10 * 60_000) return;
  downToldAt = Date.now();
  void telegram('⚠️ AUTOSHOPEE KHÔNG PHẢN HỒI\nTin khách Shopee/TikTok sẽ chưa được trả lời.\n\n👉 Mở lại app Shop Manager và đăng nhập.');
}

const targets: RouteTarget[] = [];
const connectors: ShopManagerConnector[] = [];
for (const s of sellers) {
  const sellerId = /^\d+$/.test(s.sellerId) ? s.sellerId : null;
  const connector = new ShopManagerConnector(client, { platform: s.platform, smShopId: s.id, sellerId }, { dryRun: !SEND, pollMs: 90_000 });
  const emit = (e: ConnectorEvent) => {
    // Any update: handleChat itself decides whether the buyer is still waiting (the newest message
    // may be a system card), and runs Claude at most once per buyer message.
    if (e.type === 'conversation.updated') {
      const job: ChatJob = { platform: s.platform, shopName: s.name, smShopId: s.id, localId: e.conversation.platformConversationId, buyerName: e.conversation.buyerName };
      queued.set(job.localId, { job, connector });
      void drain();
    } else if (e.type === 'connector.error') {
      log(`${s.name}: ${e.error}`);
      if (e.error === SHOP_MANAGER_SILENT) tellDown();
    }
  };
  await connector.attach({ shopId: s.id, worker: noPage, emit });
  connectors.push(connector);
  targets.push({ shopId: s.id, platform: s.platform, sellerId, connector });
}

// Which shop a Sapo TikTok page is, learned from matches; kept on disk to name the shop in alerts.
const pagesFile = path.join(configDir, 'tiktok-pages.json');
const tiktokPages = new Map<string, string>(existsSync(pagesFile) ? Object.entries(JSON.parse(readFileSync(pagesFile, 'utf8')) as Record<string, string>) : []);
let savedPages = tiktokPages.size;
const savePages = () => {
  if (tiktokPages.size === savedPages) return;
  savedPages = tiktokPages.size;
  writeFileSync(pagesFile, JSON.stringify(Object.fromEntries(tiktokPages)), { mode: 0o600 });
};
setInterval(savePages, 60_000); // not only on a clean stop: a crash would forget the shop names
const missedChats = new MissedChats({
  tell: (text) => telegram(text),
  shopName: (page) => sellers.find((s) => s.id === tiktokPages.get(page))?.name,
  now: () => Date.now(),
});

const router = new DetectionRouter({
  targets: () => targets,
  tiktokPages,
  // AutoShopee often never gets an open TikTok chat: tell the owner after about a minute.
  tiktokRetryDelaysMs: [40_000],
  log: (msg, details) => log(`${msg} ${details ? JSON.stringify(details) : ''}`),
  onUnmatched: (d) => {
    // The 90 s ShopManager poll still picks the chat up once AutoShopee has synced it.
    log(`sapo: ${d.platform} chat ${d.channelConversationId} không tìm thấy trong AutoShopee (sẽ bắt lại ở lượt quét 90 giây)`);
    missedChats.missed(d);
  },
});

writeExtensionConfig();
/** Chats where the buyer wrote last, newest first, within BACKLOG_HOURS. */
async function queueBacklog(): Promise<void> {
  const since = Date.now() - BACKLOG_HOURS * 3_600_000;
  const found: { at: number; job: ChatJob; connector: ShopManagerConnector }[] = [];
  for (const [i, s] of sellers.entries()) {
    const connector = connectors[i]!;
    try {
      for (const c of await connector.listConversations({ limit: 50 })) {
        const at = Date.parse(c.lastMessageAt);
        if (!(at >= since)) continue;
        const human = (await connector.getMessages(c.platformConversationId)).filter((m) => m.sender === 'buyer' || m.sender === 'seller_human' || m.sender === 'seller_ai');
        if (human.at(-1)?.sender !== 'buyer') continue;
        found.push({ at, connector, job: { platform: s.platform, shopName: s.name, smShopId: s.id, localId: c.platformConversationId, buyerName: c.buyerName } });
      }
    } catch (e) {
      // One shop's error must not stop the runner: its service would restart it forever.
      log(`${s.name}: không đọc được khách tồn đọng (${e instanceof Error ? e.message : String(e)})`);
    }
  }
  found.sort((a, b) => b.at - a.at);
  const take = found.slice(0, BACKLOG_MAX);
  log(`tồn đọng: ${found.length} khách đang chờ trong ${BACKLOG_HOURS} giờ qua, xử lý ${take.length}`);
  for (const f of take) queued.set(f.job.localId, { job: f.job, connector: f.connector });
  void drain();
}

const bridge = await startSapoBridge({
  port: PORT,
  token: bridgeToken(),
  log,
  hub: {
    dryRun: !SEND,
    pages: () => [],
    ingestFrames(frames) {
      for (const raw of frames) {
        try {
          for (const e of parseSapoFrame(raw)) {
            if (e.type !== 'inbox') continue;
            const answer = e.messages.findLast((m) => m.sender !== 'buyer');
            if (e.platform === 'tiktok' && e.channelConversationId && answer) missedChats.shopAnswered(e.channelConversationId, answer.sentAt);
            for (const d of toDetections(e)) router.route(d);
          }
        } catch (e) {
          log(`sapo frame bỏ qua: ${e instanceof SapoPayloadError ? e.message : String(e)}`);
        }
      }
    },
    waitForCommands: (ms) => new Promise((r) => setTimeout(() => r([]), ms)),
    result: () => {},
  },
}).catch((e: unknown) => {
  console.error(`Không mở được cổng ${PORT} (${e instanceof Error ? e.message : String(e)}). Có thể đang chạy ở cửa sổ khác.`);
  process.exit(1);
});

const connectorOf = (smShopId: string) => connectors[sellers.findIndex((s) => s.id === smShopId)];
const ownerDeps = (link: TelegramLink): OwnerDeps => ({
  owners: link.owners,
  cards,
  saved: saveCards,
  send: async (card, text, opts) => (await connectorOf(card.smShopId)?.sendText(card.localId, text, opts)) ?? { ok: false, error: 'unknown_shop' },
  sendProductCards: async (card) => {
    const failed: string[] = [];
    for (const id of card.productIds) if (!(await connectorOf(card.smShopId)?.sendProductCard(card.localId, id))?.ok) failed.push(id);
    return failed;
  },
  guard: (platform, text) => {
    const g = checkContent({ platform, text, sellerMessagesSinceBuyer: 0, lastBuyerMessageAt: null, now: new Date() });
    return g.ok ? { ok: true, reasons: [] } : { ok: false, reasons: g.reasons };
  },
  answerCallback: async (id, text) => void (await link.request('answerCallbackQuery', { callback_query_id: id, text })),
  reply: async (chatId, messageId, text) => void (await link.request('sendMessage', { chat_id: chatId, text, reply_parameters: { message_id: messageId, allow_sending_without_reply: true } })),
  clearButtons: async (chatId, messageId) => void (await link.request('editMessageReplyMarkup', { chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: [] } })),
});
if (!process.env.SAPO_CLAUDE_TELEGRAM) {
  const link: TelegramLink = new TelegramLink({
    command: path.join(repoRoot, 'node_modules', '.bin', 'electron'),
    args: [path.join(repoRoot, 'scripts', 'shopdesk-telegram-bot.cjs')],
    log,
    onUpdate: (u) => void handleOwnerUpdate(u, ownerDeps(link)).catch((e: unknown) => log(`telegram lệnh lỗi: ${e instanceof Error ? e.message : String(e)}`)),
  });
  await link.start();
  telegramLink = link;
}

if (BACKLOG_HOURS > 0) await queueBacklog();
log(`sẵn sàng: ${sellers.map((s) => s.name).join(', ')} | Sapo: cổng ${bridge.port} | Claude: ${MODEL} | ${SEND ? 'GỬI THẬT' : 'chỉ nháp qua Telegram (thêm --send để gửi)'}`);

const stop = async () => {
  log('dừng');
  savePages();
  router.dispose();
  for (const c of connectors) await c.detach();
  await bridge.close();
  telegramLink?.stop();
  askWindow.close();
  process.exit(0);
};
process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());

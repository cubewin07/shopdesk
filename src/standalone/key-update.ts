import { z } from 'zod';

/** The key in what Shop Manager copies: its `claude mcp add … Bearer <key>` command, or the key alone. */
export function extractKey(text: string): string | null {
  const key = /Bearer\s+([^\s"']+)/i.exec(text)?.[1] ?? text.trim();
  return /^[\w.~+=-]{16,}$/.test(key) ? key : null;
}

const Server = z.looseObject({ url: z.string().optional(), headers: z.record(z.string(), z.string()).optional() });
const Servers = z.looseObject({ shopmanager: Server.optional() });
const Config = z.looseObject({ mcpServers: Servers.optional(), projects: z.record(z.string(), z.looseObject({ mcpServers: Servers.optional() })).optional() });

/**
 * Claude Code's config (~/.claude.json, where the owner already keeps this key) with the new key in
 * every "shopmanager" server at this address. Throws when the config can't be read.
 */
export function withNewKey(configText: string, url: string, key: string): string {
  const raw = JSON.parse(configText) as unknown;
  const c = Config.parse(raw);
  const Authorization = `Bearer ${key}`;
  const put = (s: z.infer<typeof Server>) => ({ ...s, headers: { ...s.headers, Authorization } });
  // The runner reads the user-level server, so that one always exists afterwards.
  c.mcpServers = { ...c.mcpServers, shopmanager: put(c.mcpServers?.shopmanager ?? { type: 'http', url }) };
  for (const p of Object.values(c.projects ?? {})) {
    const s = p.mcpServers?.shopmanager;
    if (s?.url === url) p.mcpServers = { ...p.mcpServers, shopmanager: put(s) };
  }
  return JSON.stringify(c, null, 2);
}

export interface KeyRecoveryDeps {
  /** The window on this Mac; problem: why the last try didn't work. */
  ask(problem?: string): Promise<'copied' | 'later' | 'timeout' | 'closed'>;
  closeAsk(): void;
  readClipboard(): Promise<string>;
  /** Empties the clipboard if it still holds the key. */
  clearClipboard(key: string): Promise<void>;
  verify(key: string): Promise<'ok' | 'rejected' | 'unreachable'>;
  save(key: string): void;
  tell(text: string): Promise<void>;
  log(text: string): void;
  wait(ms: number): Promise<void>;
  now(): number;
  /** The recovery itself isn't working (not just an owner who is away). At most once per outage; never has the key. */
  broken(reason: string): void;
}

const SNOOZE_MS = 30 * 60_000;
const RESTART_TRIES = 24;
const RESTART_WAIT_MS = 5_000;
/** Every shop polls at least this often, so a saved key has been used by then. */
const SAVED_GRACE_MS = 120_000;
const MAX_FAILS = 3;

/**
 * AutoShopee refused its key: tell the owner once, ask for the new one on this Mac, check it, save it.
 * The client reads the saved key on its next call. The key itself is never logged or sent anywhere
 * but to ShopManager on this Mac.
 */
export class KeyRecovery {
  /** AutoShopee is refusing the key right now. */
  active = false;
  private asking = false;
  private askAgainAt = 0;
  private savedAt: number | null = null;
  private refusals = 0;
  private closed = 0;
  private reported = false;

  constructor(private readonly d: KeyRecoveryDeps) {}

  async rejected(): Promise<void> {
    if (!this.active) {
      this.active = true;
      this.d.log('AutoShopee từ chối mã: chờ mã mới');
      void this.d.tell(
        '🔑 MÃ AUTOSHOPEE ĐÃ ĐỔI\nBot đang tạm dừng, chưa trả lời khách Shopee/TikTok.\n\n👉 Trên máy Mac: mở Shop Manager → Menu chức năng → AI → MCP Server, copy mã, rồi bấm "Đã copy" trong cửa sổ ShopDesk.\n⛔ Đừng gửi mã vào Telegram.',
      );
    }
    if (this.asking || this.d.now() < this.askAgainAt) return;
    if (this.savedAt !== null) {
      if (this.d.now() - this.savedAt < SAVED_GRACE_MS) return; // calls already under way used the old key
      this.savedAt = null;
      this.report('the new key passed its test and was saved, but calls are still refused');
    }
    this.asking = true;
    try {
      await this.askUntilSaved();
    } catch (e) {
      // The message could hold the key, so only the kind of error is kept.
      this.report(`unexpected ${e instanceof Error ? e.name : 'error'} while asking for the key`);
    } finally {
      this.asking = false;
    }
  }

  /** A call to AutoShopee worked. */
  accepted(): void {
    if (!this.active) return;
    this.active = false;
    this.askAgainAt = 0;
    this.savedAt = null;
    this.refusals = 0;
    this.closed = 0;
    this.reported = false;
    this.d.closeAsk();
    this.d.log('AutoShopee nhận mã: chạy lại bình thường');
    void this.d.tell('✅ Bot đã kết nối lại AutoShopee và đang xử lý tin khách bị lỡ.');
  }

  private report(reason: string): void {
    if (this.reported) return;
    this.reported = true;
    this.d.log(`lấy mã mới bị lỗi: ${reason}`);
    this.d.broken(reason);
  }

  private async askUntilSaved(): Promise<void> {
    let problem: string | undefined;
    while (this.active) {
      const answer = await this.d.ask(problem);
      if (answer !== 'closed') this.closed = 0;
      else if (this.active && ++this.closed >= MAX_FAILS) this.report(`the window closed by itself ${MAX_FAILS} times (osascript failed?)`);
      if (answer === 'later') this.askAgainAt = this.d.now() + SNOOZE_MS;
      if (answer !== 'copied') return; // timeout or closed: the next refused call asks again
      const key = extractKey(await this.d.readClipboard());
      if (!key) {
        problem = 'Chưa thấy mã trong bộ nhớ copy. Anh copy lại mã trong Shop Manager nhé.';
        continue;
      }
      let state = await this.d.verify(key);
      for (let i = 0; state === 'unreachable' && i < RESTART_TRIES; i++) {
        await this.d.wait(RESTART_WAIT_MS);
        state = await this.d.verify(key);
      }
      if (state !== 'ok') {
        if (state === 'rejected' && ++this.refusals >= MAX_FAILS) this.report(`the copied key was refused ${MAX_FAILS} times`);
        problem = state === 'rejected' ? 'Shop Manager không nhận mã này. Anh copy lại mã mới nhất nhé.' : 'Chưa kết nối được Shop Manager. Anh mở app rồi thử lại nhé.';
        continue;
      }
      try {
        this.d.save(key);
      } catch {
        problem = 'Chưa lưu được mã vào cấu hình Claude. Anh thử lại nhé.';
        this.d.log('không lưu được mã mới vào ~/.claude.json');
        this.report('the new key passed its test but could not be saved to ~/.claude.json');
        continue;
      }
      this.savedAt = this.d.now();
      await this.d.clearClipboard(key);
      this.d.log('đã lưu mã AutoShopee mới');
      return;
    }
  }
}

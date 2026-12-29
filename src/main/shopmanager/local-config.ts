import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

/** Non-secret ShopManager settings, in the app's data folder (never in the repo). */
export const SHOPMANAGER_CONFIG_FILE = 'shopmanager.local.json';

const LOCAL_URL = /^http:\/\/(127\.0\.0\.1|localhost|\[::1\]):\d+\//;

const ShopManagerConfigSchema = z.object({
  enabled: z.boolean().default(true),
  /**
   * With `enabled: false`: ShopManager still fills in what ShopDesk can't read itself (Shopee orders,
   * TikTok chats and orders, ratings), and never sends (decision log 2026-12-29).
   */
  read: z.boolean().default(false),
  /** ShopManager's MCP endpoint on this Mac. Only loopback addresses are accepted. */
  url: z.string().regex(LOCAL_URL, 'url must be a 127.0.0.1 / localhost address').default('http://127.0.0.1:23090/mcp'),
  /** true until the owner turns it off in this file: approved sends are logged, never sent to buyers. */
  dryRun: z.boolean().default(true),
  pollMs: z.number().int().min(30_000).max(3_600_000).default(90_000),
  /** When set, only these ShopManager shop UUIDs become ShopDesk shops. */
  allowShops: z.array(z.string().min(1)).optional(),
});
export type ShopManagerConfig = z.infer<typeof ShopManagerConfigSchema>;

export function loadShopManagerConfig(userDataDir: string): { config: ShopManagerConfig; error: string | null } {
  const file = path.join(userDataDir, SHOPMANAGER_CONFIG_FILE);
  const defaults = ShopManagerConfigSchema.parse({});
  if (!existsSync(file)) return { config: defaults, error: null };
  try {
    return { config: ShopManagerConfigSchema.parse(JSON.parse(readFileSync(file, 'utf8'))), error: null };
  } catch (e) {
    return { config: defaults, error: `${SHOPMANAGER_CONFIG_FILE} ignored (using dry run): ${e instanceof Error ? e.message : String(e)}` };
  }
}

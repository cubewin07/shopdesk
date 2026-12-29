import { randomUUID } from 'node:crypto';
import { partitionFor, type NewShopInput, type Platform, type ProxyConfig, type Shop } from '../domain';
import type { Database } from './db';

export const SHOP_COLORS = ['#f97316', '#0ea5e9', '#22c55e', '#a855f7', '#ef4444', '#eab308', '#14b8a6', '#ec4899'] as const;

export class DuplicateShopNameError extends Error {
  constructor(platform: string, name: string) {
    super(`A ${platform} shop named "${name}" already exists`);
    this.name = 'DuplicateShopNameError';
  }
}

type ShopPatch = Partial<Pick<Shop, 'displayName' | 'mode' | 'dryRun' | 'status' | 'platformShopId' | 'proxy' | 'color'>>;

interface ShopRow {
  id: string;
  platform: Shop['platform'];
  display_name: string;
  partition: string;
  proxy_json: string | null;
  mode: Shop['mode'];
  dry_run: number;
  status: Shop['status'];
  platform_shop_id: string | null;
  color: string;
  created_at: string;
  source: Shop['source'];
  sapo_page_id: string | null;
  shopmanager_id: string | null;
}

const toShop = (r: ShopRow): Shop => ({
  id: r.id,
  platform: r.platform,
  displayName: r.display_name,
  partition: r.partition,
  proxy: r.proxy_json ? (JSON.parse(r.proxy_json) as ProxyConfig) : null,
  mode: r.mode,
  dryRun: r.dry_run === 1,
  status: r.status,
  platformShopId: r.platform_shop_id,
  color: r.color,
  createdAt: r.created_at,
  source: r.source,
  sapoPageId: r.sapo_page_id,
  shopManagerId: r.shopmanager_id,
});

export class ShopsRepo {
  constructor(private readonly db: Database) {}

  list(): Shop[] {
    return (this.db.prepare('SELECT * FROM shops WHERE deleted_at IS NULL ORDER BY created_at, rowid').all() as ShopRow[]).map(toShop);
  }

  get(id: string): Shop | null {
    const row = this.db.prepare('SELECT * FROM shops WHERE id = ? AND deleted_at IS NULL').get(id) as ShopRow | undefined;
    return row ? toShop(row) : null;
  }

  create(input: NewShopInput): Shop {
    const id = randomUUID();
    const count = (this.db.prepare('SELECT COUNT(*) AS n FROM shops').get() as { n: number }).n;
    const proxy: ProxyConfig | null = input.proxy
      ? {
          scheme: input.proxy.scheme,
          host: input.proxy.host,
          port: input.proxy.port,
          ...(input.proxy.username ? { username: input.proxy.username } : {}),
          hasPassword: Boolean(input.proxy.password),
        }
      : null;
    try {
      this.db
        .prepare(
          `INSERT INTO shops (id, platform, display_name, partition, proxy_json, color, created_at, dry_run)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        // Real shops start in Chạy thử (phase 7): nothing reaches a buyer until the owner moves them on.
        .run(id, input.platform, input.displayName, partitionFor(id), proxy ? JSON.stringify(proxy) : null, SHOP_COLORS[count % SHOP_COLORS.length], new Date().toISOString(), input.platform === 'fake' ? 0 : 1);
    } catch (e) {
      if (e instanceof Error && /UNIQUE constraint failed: shops\.platform, shops\.display_name/.test(e.message)) {
        throw new DuplicateShopNameError(input.platform, input.displayName);
      }
      throw e;
    }
    return this.get(id)!;
  }

  bySapoPage(pageId: string): Shop | null {
    const row = this.db.prepare('SELECT * FROM shops WHERE sapo_page_id = ? AND deleted_at IS NULL').get(pageId) as ShopRow | undefined;
    return row ? toShop(row) : null;
  }

  /**
   * The shop for a Sapo page, created on first sight in `draft_only` mode (approve-first).
   * Keyed on the page id; the display name only gets a suffix when the platform already has that name.
   */
  upsertSapoShop(input: { pageId: string; platform: Platform; name: string }): { shop: Shop; created: boolean } {
    const existing = this.bySapoPage(input.pageId);
    if (existing) return { shop: existing, created: false };
    const base = input.name.trim() || `Sapo ${input.pageId.slice(-6)}`;
    for (let n = 1; ; n++) {
      const displayName = n === 1 ? base : `${base} #${n}`;
      try {
        const shop = this.create({ platform: input.platform, displayName });
        this.db.prepare("UPDATE shops SET source = 'sapo', sapo_page_id = ?, mode = 'draft_only', dry_run = 0 WHERE id = ?").run(input.pageId, shop.id);
        return { shop: this.get(shop.id)!, created: true };
      } catch (e) {
        if (!(e instanceof DuplicateShopNameError) || n >= 50) throw e;
      }
    }
  }

  byShopManagerId(smShopId: string): Shop | null {
    const row = this.db.prepare('SELECT * FROM shops WHERE shopmanager_id = ? AND deleted_at IS NULL').get(smShopId) as ShopRow | undefined;
    return row ? toShop(row) : null;
  }

  /** The shop for a ShopManager shop, created on first sight in `draft_only` mode; keyed on ShopManager's UUID. */
  upsertShopManagerShop(input: { smShopId: string; platform: Platform; name: string; sellerId: string | null }): { shop: Shop; created: boolean } {
    const existing = this.byShopManagerId(input.smShopId);
    if (existing) return { shop: existing, created: false };
    const base = input.name.trim() || `ShopManager ${input.smShopId.slice(0, 6)}`;
    for (let n = 1; ; n++) {
      const displayName = n === 1 ? base : `${base} #${n}`;
      try {
        const shop = this.create({ platform: input.platform, displayName });
        this.db.prepare("UPDATE shops SET shopmanager_id = ?, platform_shop_id = ?, mode = 'draft_only', dry_run = 0 WHERE id = ?").run(input.smShopId, input.sellerId, shop.id);
        return { shop: this.get(shop.id)!, created: true };
      } catch (e) {
        if (!(e instanceof DuplicateShopNameError) || n >= 50) throw e;
      }
    }
  }

  update(id: string, patch: ShopPatch): Shop {
    const cols: Record<string, unknown> = {};
    if (patch.displayName !== undefined) cols.display_name = patch.displayName;
    if (patch.mode !== undefined) cols.mode = patch.mode;
    if (patch.dryRun !== undefined) cols.dry_run = patch.dryRun ? 1 : 0;
    if (patch.status !== undefined) cols.status = patch.status;
    if (patch.platformShopId !== undefined) cols.platform_shop_id = patch.platformShopId;
    if (patch.color !== undefined) cols.color = patch.color;
    if (patch.proxy !== undefined) cols.proxy_json = patch.proxy ? JSON.stringify(patch.proxy) : null;
    const keys = Object.keys(cols);
    if (keys.length) {
      this.db.prepare(`UPDATE shops SET ${keys.map((k) => `${k} = @${k}`).join(', ')} WHERE id = @id`).run({ ...cols, id });
    }
    const shop = this.get(id);
    if (!shop) throw new Error(`Shop ${id} not found`);
    return shop;
  }

  /** The page the shop's workspace was on, or null. Not part of `Shop`: only opening the workspace needs it. */
  lastPage(id: string): string | null {
    const row = this.db.prepare('SELECT last_page FROM shops WHERE id = ?').get(id) as { last_page: string | null } | undefined;
    return row?.last_page ?? null;
  }

  setLastPage(id: string, url: string): void {
    this.db.prepare('UPDATE shops SET last_page = ? WHERE id = ?').run(url, id);
  }

  /** Soft delete: hides the shop, keeps its conversations/orders. */
  remove(id: string): void {
    this.db.prepare('UPDATE shops SET deleted_at = ? WHERE id = ?').run(new Date().toISOString(), id);
  }

  /** Hard delete: the shop and (via ON DELETE CASCADE) all of its data. */
  purge(id: string): void {
    this.db.prepare('DELETE FROM shops WHERE id = ?').run(id);
  }
}

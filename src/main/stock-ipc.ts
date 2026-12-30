import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { AuditLog } from '../core/audit';
import type { EventBus } from '../core/events';
import type { GoodsStore } from '../core/stock/goods-store';
import type { LinksStore } from '../core/stock/links-store';
import type { Stock } from '../core/stock/stock';
import { stockPage } from '../core/stock/stock-page';
import type { Transfer } from '../core/stock/transfer';
import { GoodsInputSchema, ORDER_OUTCOMES } from '../core/stock/types';
import type { Database } from '../core/store/db';
import type { AreaHandlers } from '../shared/areas';
import { handleArea } from './area-ipc';
import type { IpcMainLike } from './ipc';

const Id = z.string().min(1).max(200);
const Count = z.number().int().min(0).max(1_000_000);
const Note = z.string().trim().max(500);
const Listing = z.object({ shopId: Id, name: z.string().trim().min(1).max(500), variant: z.string().trim().max(500) });
const Form = GoodsInputSchema.extend({
  id: Id.optional(),
  parts: z.array(z.object({ goodsId: Id, quantity: z.number().int().min(1).max(1_000) })).max(50),
  prices: z.record(Id, z.number().int().min(0).max(100_000_000_000).nullable()),
});
const MAX_LINKS = 20_000;
const MAX_FILE = 50 * 1024 * 1024;

export interface StockIpcDeps {
  db: Database;
  goods: GoodsStore;
  links: LinksStore;
  stock: Stock;
  transfer: Transfer;
  audit: AuditLog;
  bus: EventBus;
  choosePath: () => Promise<string | null>;
  now?: () => number;
}

/** Tổng quan → Kho for the app's own window. */
export function registerStockIpc(ipc: IpcMainLike, d: StockIpcDeps): void {
  const now = d.now ?? Date.now;
  const log = (action: string, details: unknown, shopId?: string) => d.audit.record({ actor: 'operator', action, ...(shopId && { shopId }), details });
  const nameOf = (id: string) => {
    const g = d.goods.all().find((x) => x.id === id);
    if (!g) throw new Error('unknown goods');
    return { sku: g.sku, name: g.name };
  };
  /** The change and its line in Nhật ký, or neither. */
  const change = <T>(fn: () => T): T => {
    const out = d.db.transaction(fn)();
    d.bus.emit({ type: 'stock.changed' });
    return out;
  };
  let chosen: unknown = null;

  const api: AreaHandlers<'stock'> = {
    page: () => stockPage(d, now()),
    openedAt: () => d.stock.openedAt(),
    addPriceList: (raw) => {
      const name = z.string().trim().min(1).max(100).parse(raw);
      return change(() => d.goods.priceList(name));
    },
    history: (id) => d.stock.history(Id.parse(id)),
    save: (raw) => {
      const { id, parts, prices, ...goods } = Form.parse(raw);
      return change(() => {
        const known = d.goods.idOfSku(goods.sku);
        if (known && known !== id) throw new Error('sku taken');
        if (id && !known) d.goods.renameSku(id, goods.sku);
        const saved = d.goods.save(goods);
        d.goods.setParts(saved, parts);
        for (const [list, price] of Object.entries(prices)) d.goods.setPrice(saved, list, price);
        d.stock.settle();
        log(id ? 'goods.changed' : 'goods.added', { sku: goods.sku, name: goods.name });
        return saved;
      });
    },
    count: (id, counted, note) =>
      change(() => {
        const goodsId = Id.parse(id);
        const by = d.stock.count(goodsId, Count.parse(counted), Note.parse(note));
        if (by !== 0) log('stock.counted', { ...nameOf(goodsId), was: Count.parse(counted) - by, is: counted, note });
        return by;
      }),
    link: (raw, id) => {
      const listing = Listing.parse(raw);
      const goodsId = Id.nullable().parse(id);
      change(() => {
        d.links.set(listing.shopId, listing, goodsId, 'owner');
        d.stock.settle(listing.shopId);
        log('stock.linked', { listing: listing.name, variant: listing.variant, to: goodsId ? nameOf(goodsId) : null }, listing.shopId);
      });
    },
    unlink: (raw) => {
      const listing = Listing.parse(raw);
      change(() => {
        d.links.remove(listing.shopId, listing);
        d.stock.settle(listing.shopId);
        log('stock.unlinked', { listing: listing.name, variant: listing.variant }, listing.shopId);
      });
    },
    linkMany: (raw) => {
      const links = z.array(Listing.extend({ goodsId: Id })).min(1).max(MAX_LINKS).parse(raw);
      change(() => {
        for (const l of links) d.links.set(l.shopId, l, l.goodsId, 'file');
        d.stock.settle();
        log('stock.linked_many', { listings: links.length });
      });
    },
    unlinkMany: (raw) => {
      const listings = z.array(Listing).min(1).max(MAX_LINKS).parse(raw);
      change(() => {
        for (const l of listings) d.links.remove(l.shopId, l);
        d.stock.settle();
        log('stock.unlinked_many', { listings: listings.length });
      });
    },
    links: (id) => {
      const goodsId = Id.parse(id);
      return d.links.all().filter((l) => l.goodsId === goodsId).map(({ shopId, name, variant }) => ({ shopId, name, variant }));
    },
    checked: (raw, onSale) => change(() => d.links.checked([{ ...Listing.parse(raw), onSale: z.boolean().parse(onSale) }])),
    decide: (shopId, orderId, raw) => {
      const outcome = z.enum(ORDER_OUTCOMES).parse(raw);
      change(() => {
        d.stock.decide(Id.parse(shopId), Id.parse(orderId), outcome);
        log('stock.decided', { order: orderId, outcome }, Id.parse(shopId));
      });
    },
    chooseTransfer: async () => {
      const from = await d.choosePath();
      if (!from) return null;
      const file = path.basename(from);
      chosen = null;
      try {
        if ((await stat(from)).size > MAX_FILE) return { file, problem: 'too big' };
        const read: unknown = JSON.parse(await readFile(from, 'utf8'));
        const summary = d.transfer.preview(read);
        chosen = read;
        return { file, summary };
      } catch (e) {
        return { file, problem: e instanceof z.ZodError || e instanceof SyntaxError ? 'unreadable' : String(e instanceof Error ? e.message : e) };
      }
    },
    runTransfer: () => {
      if (chosen === null) throw new Error('no file was chosen');
      const summary = d.transfer.run(chosen);
      chosen = null;
      return summary;
    },
  };
  handleArea(ipc, 'stock', api);
}

import type { OrderItem, ProductVariant } from '../../connectors/types';
import { platformName } from '../../shared/labels.vi';
import type { AuditLog } from '../audit';
import type { EventBus } from '../events';
import type { OrdersStore } from '../orders/orders-store';
import type { ProductsStore } from '../orders/products-store';
import { normalizeVi } from '../policy/normalize';
import { ShopSyncStore } from '../stats/shop-sync-store';
import { vnDayStart } from '../stats/vn-time';
import type { Database } from '../store/db';
import type { ShopsRepo } from '../store/shops-repo';
import type { CashBook } from '../cash/cash-book';
import type { Parties } from '../trade/parties';
import { saleTotal, SaleInputSchema, StockInputSchema, type Payment, type Sale, type SaleChange, type SaleInput, type SaleItem, type SaleNote, type StockChange, type StockInput, type StoreGoods, type TradeSale } from './types';

export interface StoreSalesDeps {
  db: Database;
  repo: ShopsRepo;
  orders: OrdersStore;
  products: ProductsStore;
  audit: AuditLog;
  bus: EventBus;
  /** The goods every shop shares, once their stock is open: the store sells from the same shelves and counts nothing itself. */
  warehouse?: () => StoreGoods[];
  /** Where a sale's money and debt are written. */
  cash: CashBook;
  parties: Parties;
  now?: () => Date;
}

/** Clocks of a phone and this Mac may differ a little. */
const AHEAD_MS = 5 * 60_000;
const SUGGESTED = 8;
/** The store's last sales are what prices and suggestions come from. */
const RECENT_SALES = 500;

/** `countedAt`: when the owner last counted it. Kept with the count, so the two never part. */
type Counted = ProductVariant & { countedAt?: string };
type Named = { name: string; variant?: string | null };
const keyOf = (g: Named): string => `${normalizeVi(g.name)}|${normalizeVi(g.variant ?? '')}`;
/** What the store sold last, as the shared stock has it now. */
const recentFirst = (shared: StoreGoods[], sold: StoreGoods[]): StoreGoods[] => sold.flatMap((s) => shared.find((g) => keyOf(g) === keyOf(s)) ?? []);
const label = (g: Named): string => (g.variant ? `${g.name} (${g.variant})` : g.name);
const noteOf = ({ items, discount, payment, soldAt, note, vat, paid }: SaleInput): SaleNote => ({ items, discount, payment, soldAt, ...(vat && { vat }), ...(paid !== undefined && { paid }), ...(note && { note }) });

/** Sales over the counter (#37). Each is an order of the owner's own store, so every page counts it like any other. */
export class StoreSales {
  private readonly now: () => Date;

  constructor(private readonly d: StoreSalesDeps) {
    this.now = d.now ?? (() => new Date());
  }

  record(raw: SaleInput): Sale {
    const input = this.checked(raw);
    const opening = this.d.repo.store() === null;
    const id = this.together(() => {
      const shopId = this.d.repo.openStore(platformName.store).id;
      const n = this.d.db.prepare('SELECT COUNT(*) FROM store_sales WHERE shop_id = ?').pluck().get(shopId) as number;
      const saleId = `CH${String(n + 1).padStart(4, '0')}`;
      this.write(shopId, saleId, input);
      this.move(shopId, input, -1);
      this.log('store_sale.added', shopId, { sale: { id: saleId, is: noteOf(input) } });
      return saleId;
    }, opening);
    return this.known(id);
  }

  change(id: string, raw: SaleInput): Sale {
    const input = this.checked(raw);
    const was = this.open(id);
    this.together(() => {
      const shopId = this.shopId();
      // An order keeps its buyer through a sync that doesn't name them. Here an empty name means none.
      this.d.db.prepare('UPDATE orders SET buyer_name = NULL WHERE shop_id = ? AND platform_order_id = ?').run(shopId, id);
      this.write(shopId, id, input);
      this.move(shopId, was, 1);
      this.move(shopId, input, -1);
      this.log('store_sale.changed', shopId, { sale: { id, was: noteOf(was), is: noteOf(input) } });
    });
    return this.known(id);
  }

  /** The sale stays in the list as cancelled, and its goods are back in the store, unless they were counted since. */
  cancel(id: string): Sale {
    const was = this.open(id);
    this.together(() => {
      const shopId = this.shopId();
      this.write(shopId, id, was, 'cancelled');
      this.move(shopId, was, 1);
      this.log('store_sale.cancelled', shopId, { sale: { id, was: noteOf(was) } });
    });
    return this.known(id);
  }

  get(id: string): Sale | null {
    const shop = this.d.repo.store();
    const order = shop && this.d.orders.get(shop.id, id);
    if (!order) return null;
    const more = this.d.db.prepare('SELECT discount, payment, note, customer_id AS customerId, vat, paid FROM store_sales WHERE shop_id = ? AND order_id = ?').get(shop.id, id) as { discount: number; payment: Payment; note: string; customerId: string | null; vat: number; paid: number | null } | undefined;
    if (!more) return null;
    const items = order.items.map(({ name, variant, sku, quantity, price }): SaleItem => ({ name, ...(variant && { variant }), ...(sku && { sku }), quantity, price }));
    return { id, items, discount: more.discount, payment: more.payment, soldAt: order.createdAt, total: order.total, cancelled: order.status === 'cancelled', ...(order.status === 'to_ship' && { undelivered: true }), ...(more.customerId && { customerId: more.customerId }), ...(more.vat && { vat: more.vat }), ...(more.paid !== null && { paid: more.paid }), ...(order.buyerName && { customer: order.buyerName }), ...(more.note && { note: more.note }) };
  }

  /** Sales to wholesale customers, the newest first. */
  trade(): TradeSale[] {
    const rows = this.d.db
      .prepare(
        `SELECT o.platform_order_id AS id, t.customer_id AS customerId, p.name AS customer, o.created_at AS soldAt, o.total, COALESCE(t.paid, o.total) AS paid, o.status, o.items_json AS items
         FROM store_sales t JOIN orders o ON o.shop_id = t.shop_id AND o.platform_order_id = t.order_id JOIN parties p ON p.id = t.customer_id ORDER BY o.created_at DESC, o.platform_order_id DESC`,
      )
      .all() as (Omit<TradeSale, 'pieces' | 'status'> & { status: string; items: string })[];
    return rows.map(({ items, status, ...r }) => ({
      ...r,
      pieces: (JSON.parse(items) as OrderItem[]).reduce((n, i) => n + i.quantity, 0),
      status: status === 'cancelled' ? 'cancelled' : status === 'to_ship' ? 'undelivered' : 'delivered',
    }));
  }

  /** What is counted in the store, by name. */
  stock(): StoreGoods[] {
    const shop = this.d.repo.store();
    if (!shop) return [];
    const price = new Map(this.sold(shop.id).map((g) => [keyOf(g), g.price]));
    return this.counted(shop.id)
      .flatMap((p) => p.variants.map((v): StoreGoods => ({ name: p.name, variant: v.name, sku: v.sku ?? null, price: price.get(keyOf({ name: p.name, variant: v.name })) ?? (v.price || null), stock: v.stock })))
      .toSorted((a, b) => a.name.localeCompare(b.name, 'vi') || a.variant.localeCompare(b.variant, 'vi', { numeric: true }));
  }

  /** The owner counted this in the store, or stops counting it. */
  count(raw: StockInput): void {
    const input = StockInputSchema.parse(raw);
    const opening = this.d.repo.store() === null;
    this.together(() => {
      const shopId = this.d.repo.openStore(platformName.store).id;
      if (opening) this.countFrom(shopId, this.now().getTime());
      const key = keyOf(input);
      const known = this.counted(shopId).find((p) => normalizeVi(p.name) === normalizeVi(input.name));
      const variants = known?.variants ?? [];
      const was = variants.find((v) => keyOf({ name: input.name, variant: v.name }) === key);
      if (!was && input.stock === null) return;
      const rest = variants.filter((v) => v !== was);
      const price = this.sold(shopId).find((g) => keyOf(g) === key)?.price ?? 0;
      this.keep(shopId, known?.name ?? input.name, input.stock === null ? rest : [...rest, { name: was?.name ?? input.variant ?? '', ...((input.sku || was?.sku) && { sku: input.sku || was?.sku }), price, stock: input.stock, countedAt: this.now().toISOString() }]);
      if (was?.stock === input.stock) return;
      this.log('store_stock.counted', shopId, { stock: { item: label(input), was: was?.stock ?? null, is: input.stock } });
    }, opening);
  }

  /** What fits the words typed so far, or the SKU just scanned. Nothing typed: what the store sold last. */
  goods(query: string): StoreGoods[] {
    const shop = this.d.repo.store();
    const found = new Map<string, StoreGoods>();
    const add = (g: StoreGoods) => {
      const key = keyOf(g);
      const known = found.get(key);
      found.set(key, known ? { ...known, sku: known.sku ?? g.sku, price: known.price ?? g.price, stock: known.stock ?? g.stock } : g);
    };
    const shared = this.d.warehouse?.() ?? [];
    const sold = shop ? this.sold(shop.id) : [];
    if (shared.length > 0) return this.fitting(query, [...shared, ...sold.filter((s) => !shared.some((g) => keyOf(g) === keyOf(s)))], () => recentFirst(shared, sold));
    if (shop) [...sold, ...this.stock()].forEach(add);
    const own = found.size;
    const online = this.d.db.prepare("SELECT p.name, p.variants_json AS variants FROM products p JOIN shops s ON s.id = p.shop_id AND s.deleted_at IS NULL AND s.platform <> 'store' ORDER BY p.name_norm").all() as { name: string; variants: string | null }[];
    for (const p of online)
      for (const v of p.variants ? (JSON.parse(p.variants) as ProductVariant[]) : []) add({ name: p.name, variant: v.name === p.name ? '' : v.name, sku: v.sku || null, price: v.price || null, stock: null });

    const all = [...found.values()];
    return this.fitting(query, all, () => all.slice(0, own));
  }

  private fitting(query: string, all: StoreGoods[], suggested: () => StoreGoods[]): StoreGoods[] {
    const words = normalizeVi(query.trim()).split(/\s+/).filter(Boolean);
    if (words.length === 0) return suggested().slice(0, SUGGESTED);
    const scanned = all.filter((g) => [g.sku, g.barcode].some((code) => code && normalizeVi(code) === words.join(' ')));
    if (scanned.length > 0) return scanned.slice(0, SUGGESTED);
    return all.filter((g) => {
      const text = normalizeVi(`${g.name} ${g.variant} ${g.sku ?? ''}`);
      return words.every((w) => text.includes(w));
    }).slice(0, SUGGESTED);
  }

  private checked(raw: SaleInput): SaleInput {
    const input = SaleInputSchema.parse(raw);
    if (Date.parse(input.soldAt) > this.now().getTime() + AHEAD_MS) throw new Error('a sale in the future');
    const { customer: typed, note, ...rest } = input;
    const party = input.customerId ? this.d.parties.get(input.customerId) : null;
    if (party && party.kind !== 'customer') throw new Error('unknown party');
    const customer = party?.name ?? typed;
    const items = input.items.map(({ variant, sku, ...i }): SaleItem => ({ ...i, ...(variant && { variant }), ...(sku && { sku }) }));
    return { ...rest, items, soldAt: new Date(input.soldAt).toISOString(), ...(customer && { customer }), ...(note && { note }) };
  }

  private known(id: string): Sale {
    const sale = this.get(id);
    if (!sale) throw new Error('unknown sale');
    return sale;
  }
  private open(id: string): Sale {
    const sale = this.known(id);
    if (sale.cancelled) throw new Error('cancelled');
    return sale;
  }
  private shopId(): string {
    return this.d.repo.store()!.id;
  }

  /** The change and its line in Nhật ký, or neither. Pages hear of it once it is written. */
  private together<T>(fn: () => T, opening = false): T {
    const out = this.d.db.transaction(fn)();
    const shop = this.d.repo.store()!;
    if (opening) this.d.bus.emit({ type: 'shop.added', shop });
    this.d.bus.emit({ type: 'orders.synced', shopId: shop.id });
    return out;
  }

  private log(action: string, shopId: string, details: { sale: SaleChange } | { stock: StockChange }): void {
    this.d.audit.record({ actor: 'operator', action, shopId, details });
  }

  private write(shopId: string, id: string, s: SaleInput, status: 'completed' | 'to_ship' | 'cancelled' = s.undelivered ? 'to_ship' : 'completed'): void {
    const updatedAt = this.now().toISOString();
    this.d.orders.upsert(shopId, {
      platformOrderId: id,
      buyerId: '',
      ...(s.customer && { buyerName: s.customer }),
      status,
      platformStatus: '',
      total: saleTotal(s),
      currency: 'VND',
      items: s.items.map((i): OrderItem => i),
      createdAt: s.soldAt,
      updatedAt,
    });
    const before = this.d.db.prepare('SELECT customer_id FROM store_sales WHERE shop_id = ? AND order_id = ?').pluck().get(shopId, id) as string | null | undefined;
    this.d.db
      .prepare(
        `INSERT INTO store_sales (shop_id, order_id, discount, payment, note, recorded_at, customer_id, vat, paid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (shop_id, order_id) DO UPDATE SET discount = excluded.discount, payment = excluded.payment, note = excluded.note, customer_id = excluded.customer_id, vat = excluded.vat, paid = excluded.paid`,
      )
      .run(shopId, id, s.discount, s.payment, s.note ?? '', updatedAt, s.customerId ?? null, s.vat ?? 0, s.paid ?? null);
    // A cancelled sale is owed by nobody, and what was paid for it was given back.
    const due = status === 'cancelled' ? 0 : saleTotal(s);
    const paid = status === 'cancelled' ? 0 : (s.paid ?? due);
    this.d.cash.settle('sale', id, { cash: s.payment === 'cash' ? paid : 0, bank: s.payment === 'transfer' || s.payment === 'card' ? paid : 0 }, { ...(s.customerId && { partyId: s.customerId }), at: s.soldAt });
    if (before && before !== s.customerId) this.owes(before, id, 0, 0);
    if (s.customerId) this.owes(s.customerId, id, due, paid);
    this.countFrom(shopId, Date.parse(s.soldAt));
  }

  private owes(customerId: string, saleId: string, due: number, paid: number): void {
    this.d.parties.settle(customerId, 'sale', saleId, due);
    this.d.parties.settle(customerId, 'payment', saleId, -paid);
  }

  /** ShopDesk holds every sale of the store from the day of its earliest one: nothing else records them. */
  private countFrom(shopId: string, at: number): void {
    new ShopSyncStore(this.d.db).recordTypedIn(shopId, new Date(vnDayStart(at)).toISOString(), this.now().toISOString());
  }

  /** The store's last sales, item by item, the newest price first. */
  private sold(shopId: string): StoreGoods[] {
    const rows = this.d.db.prepare("SELECT items_json FROM orders WHERE shop_id = ? AND status <> 'cancelled' ORDER BY updated_at DESC, platform_order_id DESC LIMIT ?").pluck().all(shopId, RECENT_SALES) as string[];
    const seen = new Map<string, StoreGoods>();
    for (const i of rows.flatMap((r) => JSON.parse(r) as OrderItem[])) {
      const key = keyOf(i);
      if (!seen.has(key)) seen.set(key, { name: i.name, variant: i.variant ?? '', sku: i.sku ?? null, price: i.price, stock: null });
    }
    return [...seen.values()];
  }

  /** The store's own count is kept as its products, so stock warnings and Giá vốn know it like any shop's. */
  private counted(shopId: string): { name: string; variants: Counted[] }[] {
    const rows = this.d.db.prepare('SELECT name, variants_json AS variants FROM products WHERE shop_id = ?').all(shopId) as { name: string; variants: string }[];
    return rows.map((r) => ({ name: r.name, variants: JSON.parse(r.variants) as Counted[] }));
  }

  private keep(shopId: string, name: string, variants: Counted[]): void {
    const platformProductId = normalizeVi(name);
    if (variants.length > 0) this.d.products.upsert(shopId, { platformProductId, name, variants });
    else this.d.db.prepare('DELETE FROM products WHERE shop_id = ? AND platform_product_id = ?').run(shopId, platformProductId);
  }

  /**
   * Takes goods out of the count, or puts them back. What isn't counted stays unknown, and what was counted after
   * the sale already is what was left: the sale must not change it a second time.
   */
  private move(shopId: string, { items, soldAt }: Pick<SaleInput, 'items' | 'soldAt'>, by: 1 | -1): void {
    for (const p of this.counted(shopId)) {
      const sold = (v: Counted) => v.countedAt && soldAt < v.countedAt ? 0 : items.filter((i) => keyOf(i) === keyOf({ name: p.name, variant: v.name })).reduce((n, i) => n + i.quantity, 0);
      const next = p.variants.map((v) => ({ ...v, stock: v.stock + by * sold(v) }));
      if (next.some((v, i) => v.stock !== p.variants[i]!.stock)) this.keep(shopId, p.name, next);
    }
  }
}

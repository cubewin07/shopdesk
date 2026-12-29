import { z } from 'zod';
import type { AuditLog } from '../core/audit';
import { PLATFORMS } from '../core/domain';
import { costItems } from '../core/finance/cost-items';
import { CostPricesStore } from '../core/finance/cost-prices-store';
import type { CostRow } from '../core/finance/cost-book';
import { CostsStore, type StoredCost } from '../core/finance/costs-store';
import { costsReport } from '../core/finance/costs-report';
import type { Finance } from '../core/finance/finance';
import { COST_KINDS, type CostChange, type CostInput, type CostPriceChange } from '../core/finance/types';
import { PeriodSpecSchema, VnDateSchema } from '../core/stats/period';
import type { Database } from '../core/store/db';
import { CHANNELS } from '../shared/ipc';
import type { IpcMainLike } from './ipc';

export interface FinanceIpcDeps {
  db: Database;
  finance: Finance;
  audit: AuditLog;
  now?: () => Date;
}

const Id = z.string().min(1).max(200);
const Amount = z.number().int().min(0).max(100_000_000_000);
export const CostsQuerySchema = z.object({ period: PeriodSpecSchema, platform: z.enum(PLATFORMS).optional() });
const Cost = z
  .object({
    kind: z.enum(COST_KINDS),
    amount: Amount,
    spread: z.enum(['day', 'month']),
    onDay: VnDateSchema,
    shopId: Id.optional(),
    platform: z.enum(PLATFORMS).optional(),
    note: z.string().trim().max(500).optional(),
  })
  .refine((c) => !(c.shopId && c.platform), 'a cost belongs to a shop or to a platform');
const Price = z.object({
  items: z
    .array(z.object({ name: z.string().trim().min(1).max(500), variant: z.string().trim().max(500).optional(), sku: z.string().trim().min(1).max(200).optional() }))
    .min(1)
    .max(200),
  cost: Amount,
  appliesFrom: VnDateSchema,
});
const Days = z.number().int().min(1).max(366);

const asInput = (c: StoredCost): CostInput => ({ kind: c.kind, amount: c.amount, spread: c.spread, onDay: c.onDay, ...(c.shopId && { shopId: c.shopId }), ...(c.platform && { platform: c.platform }), ...(c.note && { note: c.note }) });
const nameOf = (r: Pick<CostRow, 'name'> & { variant?: string }): string => (r.variant ? `${r.name} (${r.variant})` : r.name);

/** Chi phí and Giá vốn for the app's renderer. Every change goes into Nhật ký with what was there before. */
export function registerFinanceIpc(ipc: IpcMainLike, { db, finance, audit, now = () => new Date() }: FinanceIpcDeps): void {
  const costs = new CostsStore(db, now);
  const prices = new CostPricesStore(db, now);
  const costChanged = (action: string, cost: CostChange) => audit.record({ actor: 'operator', action, shopId: (cost.is ?? cost.was)?.shopId, details: { cost } });
  const priceChanged = (action: string, costPrice: CostPriceChange, shopId?: string | null) => audit.record({ actor: 'operator', action, shopId: shopId ?? undefined, details: { costPrice } });
  /** The change and its line in Nhật ký, or neither. */
  const together = (fn: () => void) => db.transaction(fn)();
  const costById = (id: unknown): StoredCost => {
    const c = costs.get(Id.parse(id));
    if (!c) throw new Error('unknown cost');
    return c;
  };
  const priceById = (id: unknown): CostRow => {
    const p = prices.get(Id.parse(id));
    if (!p) throw new Error('unknown cost price');
    return p;
  };

  ipc.handle(CHANNELS.financeCosts, (_e, query) => costsReport(db, finance, CostsQuerySchema.parse(query), now().getTime()));
  ipc.handle(CHANNELS.financeAddCost, (_e, raw) => {
    const is = Cost.parse(raw);
    together(() => {
      costs.add(is);
      costChanged('cost.added', { is });
    });
  });
  ipc.handle(CHANNELS.financeChangeCost, (_e, id, raw) => {
    const is = Cost.parse(raw);
    const c = costById(id);
    together(() => {
      costs.change(c.id, is);
      costChanged('cost.changed', { was: asInput(c), is });
    });
  });
  ipc.handle(CHANNELS.financeRemoveCost, (_e, id) => {
    const c = costById(id);
    together(() => {
      costs.remove(c.id);
      costChanged('cost.removed', { was: asInput(c) });
    });
  });

  ipc.handle(CHANNELS.financeCostItems, (_e, days) => costItems(db, finance, Days.parse(days), now().getTime()));
  ipc.handle(CHANNELS.financeSetCostPrice, (_e, raw) => {
    const { items, cost, appliesFrom } = Price.parse(raw);
    together(() => {
      for (const i of items) {
        const row = { ...i, cost, appliesFrom };
        // What it was on that day, wherever that came from; no shop of its own, so only prices for all of them.
        const was = prices.same(row)?.cost ?? finance.costBook().costOf('', i, appliesFrom).cost;
        prices.add([row], 'manual');
        priceChanged(was === null ? 'cost_price.added' : 'cost_price.changed', { item: nameOf(i), was, is: cost, from: appliesFrom });
      }
    });
  });
  ipc.handle(CHANNELS.financeCorrectCostPrice, (_e, id, raw) => {
    const cost = Amount.parse(raw);
    const p = priceById(id);
    together(() => {
      prices.correct(p.id, cost);
      priceChanged('cost_price.corrected', { item: nameOf(p), was: p.cost, is: cost, from: p.appliesFrom }, p.shopId);
    });
  });
  ipc.handle(CHANNELS.financeRemoveCostPrice, (_e, id) => {
    const p = priceById(id);
    together(() => {
      prices.remove(p.id);
      priceChanged('cost_price.removed', { item: nameOf(p), was: p.cost, from: p.appliesFrom }, p.shopId);
    });
  });
}

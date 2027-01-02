import { z } from 'zod';
import type { AuditLog } from '../core/audit';
import type { CashBook } from '../core/cash/cash-book';
import { ACCOUNTS, CashInputSchema } from '../core/cash/types';
import type { EventBus } from '../core/events';
import type { Counts } from '../core/stock/counts';
import type { Returns } from '../core/stock/returns';
import type { StoreSales } from '../core/store-sales/store-sales';
import type { Database } from '../core/store/db';
import type { Parties } from '../core/trade/parties';
import type { Purchases } from '../core/trade/purchases';
import { PARTY_KINDS, PartyInputSchema, PurchaseInputSchema } from '../core/trade/types';
import { vi } from '../renderer/i18n/vi';
import type { AreaHandlers } from '../shared/areas';
import { handleArea } from './area-ipc';
import { slipHtml } from './export/slip-html';
import type { IpcMainLike } from './ipc';

const Id = z.string().min(1).max(200);
const Note = z.string().trim().max(500);
const Money = z.number().int().min(1).max(100_000_000_000);
const Pieces = z.number().int().min(0).max(1_000_000);
const Paying = z.object({ account: z.enum(ACCOUNTS), amount: Money });
const Debt = z.number().int().min(-100_000_000_000).max(100_000_000_000);
const Back = z.array(z.object({ goodsId: Id, quantity: z.number().int().min(1).max(1_000_000) })).min(1).max(500);
const Received = z.array(z.object({ goodsId: Id, sellable: Pieces, damaged: Pieces, missing: Pieces })).min(1).max(200);

export interface TradeIpcDeps {
  db: Database;
  parties: Parties;
  purchases: Purchases;
  counts: Counts;
  returns: Returns;
  store: StoreSales;
  cash: CashBook;
  audit: AuditLog;
  bus: EventBus;
  /** Prints a page to a PDF of this name and opens it in the Mac's own viewer. */
  openPdf: (name: string, page: string) => Promise<void>;
}

/** Suppliers, customers, purchases, counts, returns and the cash book for the app's own window. */
export function registerTradeIpc(ipc: IpcMainLike, d: TradeIpcDeps): void {
  /** The change and its line in Nhật ký, or neither. Names stay out of it: a code is enough to find who. */
  const change = <T>(action: string, fn: () => T, details: (out: T) => unknown): T => {
    const out = d.db.transaction(() => {
      const done = fn();
      d.audit.record({ actor: 'operator', action, details: details(done) });
      return done;
    })();
    d.bus.emit({ type: 'stock.changed' });
    return out;
  };
  const code = (partyId: string) => d.parties.get(partyId).code;

  const trade: AreaHandlers<'trade'> = {
    parties: (kind) => d.parties.all(z.enum(PARTY_KINDS).parse(kind)),
    entries: (id) => d.parties.entries(Id.parse(id)),
    saveParty: (raw, id) => {
      const known = Id.optional().parse(id);
      return change(known ? 'party.changed' : 'party.added', () => d.parties.save(PartyInputSchema.parse(raw), known), (saved) => ({ code: code(saved) }));
    },
    pay: (id, raw, note) => {
      const paying = Paying.parse(raw);
      const party = d.parties.get(Id.parse(id));
      change(party.kind === 'supplier' ? 'party.paid' : 'party.collected', () => d.parties.pay(party.id, paying, Note.parse(note)), () => ({ code: party.code, ...paying }));
    },
    setDebt: (id, debt, note) => {
      const party = d.parties.get(Id.parse(id));
      change('party.debt_set', () => d.parties.setDebt(party.id, Debt.parse(debt), 'adjust', Note.parse(note)), () => ({ code: party.code, was: party.debt, is: debt, note }));
    },
    purchases: () => d.purchases.all(),
    savePurchase: (raw, id) => {
      const known = Id.optional().parse(id);
      const saved = d.purchases.save(PurchaseInputSchema.parse(raw), known);
      d.bus.emit({ type: 'stock.changed' });
      return saved;
    },
    receive: (id, raw) => {
      const purchase = d.purchases.get(Id.parse(id));
      const paying = Paying.optional().parse(raw);
      change('purchase.received', () => d.purchases.receive(purchase.id, paying), () => ({ purchase: purchase.id, supplier: code(purchase.supplierId), total: purchase.total, pieces: purchase.lines.reduce((n, l) => n + l.quantity, 0), paid: paying?.amount ?? 0 }));
    },
    giveBack: (id, raw) => {
      const back = Back.parse(raw);
      change('purchase.given_back', () => d.purchases.giveBack(Id.parse(id), back), () => ({ purchase: id, pieces: back.reduce((n, b) => n + b.quantity, 0) }));
    },
    cancelPurchase: (id) => change('purchase.cancelled', () => d.purchases.cancel(Id.parse(id)), () => ({ purchase: id })),
    sales: () => d.store.trade(),
    slip: async (id) => {
      const sale = d.store.get(Id.parse(id));
      if (!sale?.customerId) throw new Error('unknown sale');
      await d.openPdf(`${vi.trade.slip.file}-${sale.id}.pdf`, slipHtml(sale, d.parties.get(sale.customerId)));
    },
    counts: () => d.counts.all(),
    startCount: () => d.counts.start(),
    putCount: (id, goodsId, counted) => d.counts.put(Id.parse(id), Id.parse(goodsId), Pieces.nullable().parse(counted)),
    finishCount: (id, note) => change('stock.count_finished', () => d.counts.finish(Id.parse(id), Note.parse(note)), (off) => ({ count: id, differences: off, note })),
    dropCount: (id) => d.counts.drop(Id.parse(id)),
    returns: () => {
      const waiting = d.returns.waiting();
      return { waiting, received: d.returns.received(), figures: d.returns.figures(waiting) };
    },
    findReturn: (id) => d.returns.find(Id.parse(id)),
    receiveReturn: (shopId, orderId, raw, note) => {
      const lines = Received.parse(raw);
      const sum = (of: 'sellable' | 'damaged' | 'missing') => lines.reduce((n, l) => n + l[of], 0);
      change('stock.return_received', () => d.returns.receive(Id.parse(shopId), Id.parse(orderId), lines, Note.parse(note)), () => ({ order: orderId, sellable: sum('sellable'), damaged: sum('damaged'), missing: sum('missing') }));
    },
  };
  handleArea(ipc, 'trade', trade);

  const cash: AreaHandlers<'cash'> = {
    page: (from, to) => d.cash.page(z.iso.datetime().parse(from), z.iso.datetime().parse(to)),
    add: (raw) => {
      const entry = CashInputSchema.parse(raw);
      change('cash.added', () => d.cash.add(entry), () => entry);
    },
    move: (from, amount, note) => change('cash.moved', () => d.cash.move(z.enum(ACCOUNTS).parse(from), Money.parse(amount), Note.parse(note)), () => ({ from, amount })),
    count: (account, amount, note) => {
      const to = z.number().int().min(0).max(100_000_000_000).parse(amount);
      return change('cash.counted', () => d.cash.count(z.enum(ACCOUNTS).parse(account), to, Note.parse(note)), (by) => ({ account, is: to, by }));
    },
    undo: (id) => change('cash.undone', () => d.cash.undo(z.number().int().parse(id)), () => ({ line: id })),
  };
  handleArea(ipc, 'cash', cash);
}

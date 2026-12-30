import { beforeEach, describe, expect, test } from 'vitest';
import type { Order } from '../../connectors/types';
import { BankStore } from '../finance/bank-store';
import { readKey, SettlementReads } from '../finance/settlement-reads';
import { SettlementsStore } from '../finance/settlements-store';
import type { SettlementInput } from '../finance/types';
import { OrdersStore } from '../orders/orders-store';
import { openDb, type Database } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { Reconcile } from './reconcile';
import { DEFAULT_RULES } from './rules';

const NOW = new Date('2026-12-29T08:00:00.000Z');
let db: Database;
let repo: ShopsRepo;
let orders: OrdersStore;
let settlements: SettlementsStore;
let bank: BankStore;
let reconcile: Reconcile;
let shop: string;
let tiktok: string;

const at = (d: string) => `2026-${d}T03:00:00.000Z`;
const order = (id: string, over: Partial<Order> = {}, shopId = shop) =>
  orders.upsert(shopId, { platformOrderId: id, buyerId: '', status: 'completed', platformStatus: '', total: 500_000, currency: 'VND', items: [{ name: 'Chảo vân đá', quantity: 1, price: 500_000 }], createdAt: at('12-05'), updatedAt: at('12-05'), ...over });
const settle = (id: string | undefined, over: Partial<SettlementInput> = {}, shopId = shop) =>
  settlements.add(shopId, [{ platformOrderId: id, payoutRef: 'P1', settledAt: at('12-12'), gross: 500_000, commission: 60_000, net: 440_000, naturalKey: `${id}|${over.payoutRef ?? 'P1'}|${over.settledAt ?? ''}`, ...over }]);
/** Payout files that reach from the start of November until today. */
const covered = (shopId = shop) => {
  for (let d = Date.parse('2026-11-01T03:00:00.000Z'); d <= NOW.getTime(); d += 5 * 86_400_000) settlements.addPayouts(shopId, [{ ref: `C${d}`, paidAt: new Date(d).toISOString(), amount: 0 }]);
};
const report = (over: Partial<Parameters<Reconcile['report']>[0]> = {}) => reconcile.report({ period: { kind: 'month' }, ...over });
const ids = (list: { platformOrderId: string | null }[]) => list.map((o) => o.platformOrderId);

beforeEach(() => {
  db = openDb(':memory:');
  repo = new ShopsRepo(db);
  shop = repo.create({ platform: 'shopee', displayName: 'Gia Dụng Hà' }).id;
  tiktok = repo.create({ platform: 'tiktok', displayName: 'Bếp Hà' }).id;
  orders = new OrdersStore(db);
  settlements = new SettlementsStore(db);
  bank = new BankStore(db);
  reconcile = new Reconcile({ db, settlements, bank, rules: () => DEFAULT_RULES, now: () => NOW });
});

describe("fees read from the shop's own page", () => {
  const ask = (id: string, at: string, lines: SettlementInput[] = []) => new SettlementReads(db, () => new Date(at)).record(shop, [{ platformOrderId: id, lines }]);
  const paid = (id: string, day = '12-12'): SettlementInput[] => [{ platformOrderId: id, settledAt: at(day), gross: 500_000, commission: 60_000, net: 440_000, naturalKey: readKey(id) }];

  test('a shop with them needs no file', () => {
    order('ok');
    ask('ok', at('12-13'), paid('ok'));
    expect(report({ shopId: shop })).toMatchObject({ noFile: false, shopsWithoutFile: [], counts: { match: 1 } });
  });

  test("say nothing about an order that wasn't asked about", () => {
    for (let d = 1; d <= 28; d += 3) ask(`p${d}`, at('12-29'), paid(`p${d}`, `12-${String(d).padStart(2, '0')}`));
    order('late', { createdAt: at('12-02') });
    expect(report().orders.overdue).toEqual([]);
    expect(report().orders.unknown.filter((o) => o.platformOrderId === 'late')).toMatchObject([{ missing: 'not_read' }]);
  });

  test('an order still unpaid when asked after its deadline is overdue', () => {
    order('late', { createdAt: at('11-02') });
    order('early', { createdAt: at('11-02') });
    ask('late', at('12-28'));
    ask('early', at('11-03'));
    expect(ids(report({ period: { kind: 'custom', from: '2026-11-01', to: '2026-12-29' } }).orders.overdue)).toEqual(['late']);
  });

  test('an answer nobody understands makes nothing overdue', () => {
    order('odd', { createdAt: at('11-02') });
    new SettlementReads(db, () => NOW).record(shop, [{ platformOrderId: 'odd', lines: null }]);
    expect(report({ period: { kind: 'custom', from: '2026-11-01', to: '2026-12-29' } }).orders.overdue).toEqual([]);
  });
});

describe('orders', () => {
  test("the platform pays for the goods, its own voucher included", () => {
    covered();
    order('voucher', { total: 400_000, sales: 500_000 });
    settle('voucher');
    expect(report().counts).toMatchObject({ match: 1, differs: 0 });
  });

  test('every order has one result, and the wrong ones are totalled, largest first', () => {
    covered();
    for (const id of ['ok', 'short', 'shorter', 'over', 'late', 'nototal', 'new']) order(id, id === 'new' ? { createdAt: at('12-28') } : id === 'nototal' ? { total: 0 } : {});
    settle('ok');
    settle('short', { net: 400_000, commission: 60_000, paymentFee: 0, shippingFee: 0, affiliate: 0, returnCost: 0, tax: 0, otherFee: 0 });
    settle('shorter', { gross: 200_000, commission: 60_000, net: 140_000 });
    settle('over', { net: 460_000 });
    const r = report();
    expect(r.counts).toEqual({ differs: 3, overdue: 2, unknown: 0, waiting: 1, match: 1 });
    expect(ids(r.orders.differs)).toEqual(['shorter', 'short', 'over']);
    expect(r.totals).toEqual({ short: 340_000, over: 20_000, overdue: 500_000, overdueWithoutTotal: 1 });
  });

  test('without a payout file nothing is overdue, and the shop is named', () => {
    order('late');
    order('late', {}, tiktok);
    settle('late');
    const r = report();
    expect(r).toMatchObject({ noFile: false, shopsWithoutFile: [tiktok], counts: { overdue: 0, match: 1, unknown: 1 } });
    expect(r.orders.unknown[0]).toMatchObject({ shopId: tiktok, missing: 'payout_file' });
    expect(report({ shopId: tiktok }).noFile).toBe(true);
  });

  test('the time an import says it covers counts, also where it has no rows', () => {
    order('late');
    db.prepare("INSERT INTO imports (id, kind, shop_id, file_name, rows_added, rows_known, rows_skipped, covers_from, covers_to, created_at) VALUES ('i1', 'payouts', ?, 'a.xlsx', 0, 0, 0, '2026-12-01', '2026-12-25', ?)").run(shop, NOW.toISOString());
    expect(report().counts.overdue).toBe(1);
  });

  test('a settlement of an order ShopDesk does not have is shown, by the day it was settled', () => {
    settle('stranger');
    expect(report().orders.unknown).toMatchObject([{ platformOrderId: 'stranger', status: null, missing: 'order', paid: 440_000 }]);
    expect(report({ period: { kind: 'last_month' } }).orders.unknown).toEqual([]);
  });

  test('an adjustment without an order is listed, and is no order', () => {
    settle(undefined, { gross: undefined, commission: undefined, net: -15_000 });
    const r = report();
    expect(r.adjustments).toMatchObject([{ net: -15_000, platformOrderId: null }]);
    expect(Object.values(r.counts).every((n) => n === 0)).toBe(true);
  });

  test('period, platform and shop are followed, and problems before the period are counted', () => {
    covered();
    covered(tiktok);
    order('dec');
    order('nov', { createdAt: at('11-10'), updatedAt: at('11-10') });
    order('tt', {}, tiktok);
    expect(ids(report().orders.overdue).toSorted()).toEqual(['dec', 'tt']);
    expect(report().earlierProblems).toBe(1);
    expect(ids(report({ platform: 'tiktok' }).orders.overdue)).toEqual(['tt']);
    expect(report({ platform: 'tiktok' }).earlierProblems).toBe(0);
    expect(ids(report({ shopId: shop }).orders.overdue)).toEqual(['dec']);
  });

  test('the delivery date is used where a source gave one', () => {
    covered();
    order('o', { createdAt: at('12-01'), deliveredAt: at('12-20') });
    expect(report().counts).toMatchObject({ waiting: 1, overdue: 0 });
  });

  test('a test shop never sits among real ones, and a removed shop is gone', () => {
    const fake = repo.create({ platform: 'fake', displayName: 'Thử' }).id;
    covered(fake);
    order('f', {}, fake);
    expect(report().counts.overdue).toBe(0);
    repo.remove(shop);
    repo.remove(tiktok);
    expect(ids(report().orders.overdue)).toEqual(['f']);
  });

  test('unusual fees need enough settled orders, and carry both figures', () => {
    order('cancelled', { status: 'cancelled' });
    settle('cancelled', { gross: undefined, commission: undefined, returnCost: 15_000, net: -15_000 });
    for (let i = 0; i < 20; i++) {
      order(`o${i}`);
      settle(`o${i}`);
    }
    order('dear');
    settle('dear', { commission: 150_000, net: 350_000 });
    expect(report().fees).toMatchObject([
      { order: { platformOrderId: 'dear' }, kind: 'high', charged: 150_000, usual: 60_000 },
      { order: { platformOrderId: 'cancelled' }, kind: 'cancelled', part: 'returnCost', charged: 15_000 },
    ]);
  });

  test("the shop's own voucher is a discount, not an unusual fee", () => {
    for (let i = 0; i <= 20; i++) {
      const voucher = i === 0 ? 30_000 : 0;
      order(`o${i}`);
      settle(`o${i}`, { otherFee: 2_700 + voucher, net: 437_300 - voucher, charges: [{ part: 'otherFee', name: 'SELLER_PROTECTION_FEE', label: '', amount: -2_700 }, ...(voucher ? [{ part: 'otherFee' as const, name: 'VOUCHER_DISCOUNT_FROM_SELLER', label: '', amount: -voucher }] : [])] });
    }
    expect(report().fees).toEqual([]);
  });
});

describe('payouts and the bank', () => {
  const entry = (description: string, d: string, amount: number) => bank.add([{ bookedAt: at(d), amount, description, naturalKey: description }]);
  const states = () => Object.fromEntries(report().payouts.map((p) => [p.ref, p.state]));

  test('a payout opens to its orders, and says when they do not add up to it', () => {
    order('a');
    settle('a');
    settle('b', { net: 100_000 });
    settle(undefined, { net: -5_000 });
    settlements.addPayouts(shop, [{ ref: 'P1', paidAt: at('12-13'), amount: 540_000 }]);
    const [p] = report().payouts;
    expect(p).toMatchObject({ ref: 'P1', orders: 2, linesNet: 535_000, amount: 540_000 });
    expect(reconcile.payoutLines(p!.id)).toMatchObject([
      { platformOrderId: 'a', result: 'match', net: 440_000 },
      { platformOrderId: 'b', result: 'unknown', net: 100_000 },
      { platformOrderId: null, result: null, net: -5_000 },
    ]);
    expect(reconcile.payoutLines('nope')).toBeNull();
    settlements.addPayouts(shop, [{ ref: 'newer', paidAt: at('12-28'), amount: 1_000 }]);
    expect(report().payouts.map((x) => x.ref)).toEqual(['P1', 'newer']);
  });

  test('says how each payout stands, those that need a look first', () => {
    const pay = (ref: string, d: string, amount: number) => settlements.addPayouts(shop, [{ ref, paidAt: at(d), amount }]);
    entry('SHOPEE 1', '12-01', 100_000);
    entry('SHOPEE 2A', '12-06', 200_000);
    entry('SHOPEE 2B', '12-06', 200_000);
    entry('LUONG', '12-24', 9_000_000);
    pay('sure', '12-01', 100_000);
    pay('twins', '12-05', 200_000);
    pay('lost', '12-10', 300_000);
    pay('back', '12-12', -20_000);
    pay('late', '12-22', 400_000);
    pay('soon', '12-28', 500_000);
    reconcile.matchCertain();
    // Without an import that says what it covers, only the days with entries are known to be read.
    expect(states()).toMatchObject({ sure: 'matched', twins: 'choose', lost: 'no_statement', back: 'nothing_due', soon: 'waiting' });
    db.prepare("INSERT INTO imports (id, kind, shop_id, file_name, rows_added, rows_known, rows_skipped, covers_from, covers_to, created_at) VALUES ('i1', 'bank', NULL, 's.csv', 4, 0, 0, '2026-12-01', '2026-12-24', ?)").run(NOW.toISOString());
    expect(states()).toMatchObject({ lost: 'missing', late: 'no_statement' });
    expect(report().payouts.slice(0, 2).map((p) => p.ref).toSorted()).toEqual(['lost', 'twins']);
    const r = report();
    expect(r.moneyIn).toMatchObject({ count: 3, total: 9_400_000 });
    const twins = r.payouts.find((p) => p.ref === 'twins')!;
    expect(reconcile.bankChoices(twins.id).map((e) => [e.description, e.fits])).toEqual([['SHOPEE 2B', true], ['SHOPEE 2A', true], ['LUONG', false]]);
  });

  test('an undone match stays undone, and a corrected amount takes an automatic match back', () => {
    entry('CK 1', '12-06', 100_000);
    settlements.addPayouts(shop, [{ ref: 'P1', paidAt: at('12-05'), amount: 100_000 }]);
    reconcile.matchCertain();
    const id = report().payouts[0]!.id;
    expect(report().payouts[0]).toMatchObject({ state: 'matched', matchedBy: 'auto' });
    settlements.addPayouts(shop, [{ ref: 'P1', paidAt: at('12-05'), amount: 120_000 }]);
    reconcile.matchCertain();
    expect(report().payouts[0]!.bank).toBeNull();
    settlements.addPayouts(shop, [{ ref: 'P1', paidAt: at('12-05'), amount: 100_000 }]);
    reconcile.matchCertain();
    settlements.undoMatch(id);
    reconcile.matchCertain();
    expect(report().payouts[0]!.state).toBe('choose');
  });

  test('what each platform paid, month by month', () => {
    settle('a');
    settle('b', { settledAt: at('11-20'), payoutRef: 'P0' });
    settlements.addPayouts(shop, [{ ref: 'P1', paidAt: at('12-13'), amount: 440_000 }]);
    settle('t', { net: 90_000 }, tiktok);
    entry('CK', '12-14', 440_000);
    reconcile.matchCertain();
    expect(report({ period: { kind: 'year' } }).history).toEqual([
      { platform: 'shopee', month: '2026-12', settled: 440_000, payouts: 1, transferred: 440_000, arrived: 440_000 },
      { platform: 'shopee', month: '2026-11', settled: 440_000, payouts: 0, transferred: null, arrived: 0 },
      { platform: 'tiktok', month: '2026-12', settled: 90_000, payouts: 0, transferred: null, arrived: 0 },
    ]);
  });
});

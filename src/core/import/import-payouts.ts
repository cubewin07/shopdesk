import { FEE_PARTS, type PayoutInput, type SettlementInput } from '../finance/types';
import { IS_READ_KEY, isReadKey } from '../finance/settlement-reads';
import { SettlementsStore } from '../finance/settlements-store';
import { SALES } from '../orders/sold';
import { vnDate, vnDateStart } from '../stats/period';
import { DAY_MS } from '../stats/vn-time';
import { daysCovered, SAMPLES, type ImportJob, type Outcome } from './outcome';
import { addUp, readPayouts, ROUNDING, type FeeLine, type FileSettlement } from './read-payouts';
import type { ImportNote } from './types';

/** Fewer orders than this say nothing about what a column means. */
const ENOUGH_ORDERS = 3;

const VALUES = ['gross', 'refund', ...FEE_PARTS, 'net'] as const;
type Values = Partial<Record<(typeof VALUES)[number], number | null>>;
const SELECT = 'id, natural_key AS naturalKey, platform_order_id AS platformOrderId, payout_ref AS payoutRef, gross, refund, commission, payment_fee AS paymentFee, shipping_fee AS shippingFee, affiliate, return_cost AS returnCost, tax, other_fee AS otherFee, net, import_id AS importId, (SELECT file_at FROM imports i WHERE i.id = import_id) AS fileAt';
interface Stored extends Required<Values> {
  id: string;
  naturalKey: string;
  platformOrderId: string | null;
  payoutRef: string | null;
  importId: string | null;
  fileAt: string | null;
}

export function importPayouts({ db, table, options, shop, fileAt, now, importId }: ImportJob): Outcome {
  const shopId = shop!.id;
  const read = readPayouts(table, now);
  const notes: ImportNote[] = [];
  const n = { added: 0, known: 0, updated: 0 };
  if (read.directionUnknown) return { ...n, skips: read.skips, notes, samples: [], directionUnknown: true };

  const fees = read.unknown.values();
  if (fees.length > 0) notes.push({ code: 'unknown_fee', values: fees });
  const unexplained = read.settlements.filter((s) => !s.lines && s.gross !== undefined && FEE_PARTS.some((p) => s[p] !== undefined) && Math.abs(expectedNet(s) - s.net) > ROUNDING).length;
  if (unexplained > 0) notes.push({ code: 'unexplained', count: unexplained });

  const store = new SettlementsStore(db);
  const byKey = db.prepare(`SELECT ${SELECT} FROM settlements WHERE shop_id = ? AND natural_key = ?`);
  // The same money told by another report, which names the payout differently or not at all.
  const byMoney = db.prepare(`SELECT ${SELECT} FROM settlements WHERE shop_id = ? AND platform_order_id = ? AND net = ? AND settled_at >= ? AND settled_at < ?`);
  // An order read from the shop's own page has all its lines, by the day of release. Files may name another day, or tell several as one.
  const byRead = db.prepare(`SELECT ${SELECT} FROM settlements WHERE shop_id = ? AND platform_order_id = ? AND ${IS_READ_KEY} ORDER BY settled_at`);
  const askedAt = db.prepare("SELECT asked_at FROM settlement_reads WHERE shop_id = ? AND platform_order_id = ? AND answer = 'paid'").pluck();
  const remove = db.prepare('DELETE FROM settlements WHERE id = ?');
  const rename = db.prepare('UPDATE settlements SET natural_key = ? WHERE id = ?');

  // Two equal amounts in one file are two amounts, never one told twice.
  const inFile = new Set(read.settlements.map((s) => s.naturalKey));
  const matched = new Set<string>();
  const grossHolds = salesAreOrderTotals(db, shopId, read.settlements);
  if (grossHolds === false) notes.push({ code: 'gross_differs', count: read.settlements.filter((s) => s.gross !== undefined).length });
  for (const f of read.settlements) {
    let s: SettlementInput = f.lines ? { ...f, ...withLines(db, shopId, f.naturalKey, f.lines) } : f;
    if (!grossHolds) s = { ...s, gross: undefined };
    const there = (byKey.get(shopId, s.naturalKey) ?? sameMoney(s)) as Stored | undefined;
    if (!there && toldByRead(s)) {
      n.known += 1;
      continue;
    }
    if (!there) {
      store.add(shopId, [s], importId);
      n.added += 1;
      continue;
    }
    n.known += 1;
    const wasRead = isReadKey(there.naturalKey);
    // Its lines are kept under this file's key, where the next file with lines of it looks.
    if (f.lines && !wasRead && there.naturalKey !== s.naturalKey) {
      rename.run(s.naturalKey, there.id);
      there.naturalKey = s.naturalKey;
    }
    // What was read adds up and names every fee, so a file only names its payout.
    // What this file leaves out stays as it was; what it says otherwise counts only when it is newer. Lines always add up.
    const merged: Values = Object.fromEntries(VALUES.map((v) => [v, wasRead ? there[v] : (s[v] ?? there[v])]));
    const contradicts = VALUES.some((v) => there[v] !== null && merged[v] !== there[v]);
    const names = { platformOrderId: s.platformOrderId ?? there.platformOrderId ?? undefined, payoutRef: s.payoutRef ?? there.payoutRef ?? undefined };
    const changed = VALUES.some((v) => merged[v] !== there[v]) || (there.payoutRef === null && names.payoutRef !== undefined);
    if (!changed || (contradicts && !f.lines && (there.fileAt ?? '') >= fileAt)) continue;
    remove.run(there.id);
    const values = Object.fromEntries(Object.entries(merged).filter(([, v]) => v !== null)) as Partial<SettlementInput>;
    store.add(shopId, [{ ...s, ...names, ...values, naturalKey: there.naturalKey } as SettlementInput], importId);
    n.updated += 1;
  }
  function sameMoney(s: SettlementInput): Stored | undefined {
    if (!s.platformOrderId) return undefined;
    const day = vnDateStart(vnDate(Date.parse(s.settledAt)));
    const rows = byMoney.all(shopId, s.platformOrderId, s.net, new Date(day).toISOString(), new Date(day + DAY_MS).toISOString()) as Stored[];
    rows.push(...(byRead.all(shopId, s.platformOrderId) as Stored[]).filter((r) => r.net === s.net && !rows.some((x) => x.id === r.id)));
    const other = rows.find((r) => r.importId !== importId && !inFile.has(r.naturalKey) && !matched.has(r.id));
    if (other) matched.add(other.id);
    return other;
  }
  /** The platform was asked after that day, or what it said comes to the file's one amount. */
  function toldByRead(s: SettlementInput): boolean {
    const rows = s.platformOrderId ? (byRead.all(shopId, s.platformOrderId) as Stored[]) : [];
    if (rows.length > 0 && s.settledAt <= ((askedAt.get(shopId, s.platformOrderId) as string | undefined) ?? '')) return true;
    return rows.length > 1 && rows.reduce((sum, r) => sum + r.net!, 0) === s.net;
  }

  const totals = options.wholePayouts ? wholePayouts(read.settlements, read.broken) : [];
  const listed = newerPayouts(db, shopId, [...read.payouts, ...totals], fileAt);
  store.addPayouts(shopId, listed.write, importId);
  if (read.settlements.length === 0) Object.assign(n, listed.counts);

  return {
    ...n,
    skips: read.skips,
    notes,
    payouts: totals.length,
    samples: [
      ...read.settlements.map((s) => ({ at: s.settledAt, title: s.platformOrderId ?? s.payoutRef ?? '—', detail: s.platformOrderId ? (s.payoutRef ?? '') : '', amount: s.net })),
      ...read.payouts.map((p) => ({ at: p.paidAt, title: p.ref, detail: '', amount: p.amount })),
    ].slice(0, SAMPLES),
    ...daysCovered([...read.settlements.map((s) => s.settledAt), ...read.payouts.map((p) => p.paidAt)], fileAt),
  };
}

const expectedNet = (s: SettlementInput): number => (s.gross ?? 0) - (s.refund ?? 0) - FEE_PARTS.reduce((sum, p) => sum + (s[p] ?? 0), 0);

type Db = ImportJob['db'];

/**
 * Whether the file's sales mean the same as ShopDesk's order totals. Platforms count sales before or after vouchers and
 * shipping, and their files don't say which: the orders do. Null: no sales in the file, or too few orders to tell, so they are left out.
 */
function salesAreOrderTotals(db: Db, shopId: string, settlements: readonly FileSettlement[]): boolean | null {
  const total = db.prepare(`SELECT ${SALES} FROM orders WHERE shop_id = ? AND platform_order_id = ? AND status NOT IN ('cancelled', 'return_refund') AND ${SALES} > 0`).pluck();
  let [same, all] = [0, 0];
  for (const s of settlements) {
    if (s.gross === undefined || !s.platformOrderId || s.refund) continue;
    const t = total.get(shopId, s.platformOrderId) as number | undefined;
    if (t === undefined) continue;
    all += 1;
    if (Math.abs(t - s.gross) <= ROUNDING) same += 1;
  }
  return all < ENOUGH_ORDERS ? null : same * 2 > all;
}

/** Keeps these lines and adds up all lines of the settlement, those of earlier files included. */
function withLines(db: Db, shopId: string, key: string, lines: readonly FeeLine[]): Pick<SettlementInput, 'net' | 'settledAt'> {
  const save = db.prepare('INSERT INTO settlement_lines (shop_id, settlement_key, line_key, part, amount, settled_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET part = excluded.part');
  for (const l of lines) save.run(shopId, key, l.key, l.part, l.amount, l.settledAt);
  const all = db.prepare('SELECT part, amount, settled_at AS settledAt FROM settlement_lines WHERE shop_id = ? AND settlement_key = ? ORDER BY settled_at').all(shopId, key) as Omit<FeeLine, 'key'>[];
  return { ...addUp(all), settledAt: all.at(-1)!.settledAt };
}

/** What each payout comes to, only for payouts every line of which could be read. */
function wholePayouts(settlements: readonly FileSettlement[], broken: readonly (string | null)[]): PayoutInput[] {
  if (broken.includes(null)) return [];
  const out = new Map<string, PayoutInput>();
  for (const s of settlements) {
    if (!s.payoutRef || broken.includes(s.payoutRef)) continue;
    const p = out.get(s.payoutRef) ?? { ref: s.payoutRef, paidAt: s.settledAt, amount: 0 };
    out.set(s.payoutRef, { ...p, amount: p.amount + s.net, paidAt: s.settledAt > p.paidAt ? s.settledAt : p.paidAt });
  }
  return [...out.values()];
}

function newerPayouts(db: Db, shopId: string, payouts: readonly PayoutInput[], fileAt: string) {
  const find = db.prepare('SELECT amount, (SELECT file_at FROM imports i WHERE i.id = import_id) AS fileAt FROM payouts WHERE shop_id = ? AND ref = ?');
  const counts = { added: 0, known: 0, updated: 0 };
  const write = payouts.filter((p) => {
    const there = find.get(shopId, p.ref) as { amount: number; fileAt: string | null } | undefined;
    counts[there ? 'known' : 'added'] += 1;
    if (!there) return true;
    const newer = there.amount !== p.amount && (there.fileAt ?? '') < fileAt;
    if (newer) counts.updated += 1;
    return newer;
  });
  return { write, counts };
}

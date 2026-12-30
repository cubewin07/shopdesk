import { randomUUID } from 'node:crypto';
import type { Database } from '../store/db';
import { FEE_PARTS, type Added, type Charge, type FeePart, type OrderFees, type PayoutInput, type SettlementInput } from './types';

const COLUMN: Record<FeePart, string> = {
  commission: 'commission',
  paymentFee: 'payment_fee',
  shippingFee: 'shipping_fee',
  affiliate: 'affiliate',
  returnCost: 'return_cost',
  tax: 'tax',
  otherFee: 'other_fee',
};

/** One line of a payout file, as it was stored. Null and missing fees: the file doesn't say. */
export interface SettlementLine {
  shopId: string;
  platformOrderId: string | null;
  payoutRef: string | null;
  settledAt: string;
  gross: number | null;
  refund: number | null;
  fees: Partial<Record<FeePart, number>>;
  net: number;
}

/** A line of the platform's own, of the payment or of the change it belongs to. */
export interface StoredCharge extends Charge {
  platformOrderId: string;
  settlementKey: string;
  settledAt: string;
}

export interface StoredPayout {
  id: string;
  shopId: string;
  ref: string;
  paidAt: string;
  amount: number;
  bankEntryId: string | null;
  /** Null while it is matched to nothing. */
  matchedBy: 'auto' | 'manual' | null;
  /** Bank entries the owner took off this payout. */
  refused: string[];
}

export type MatchError = 'unknown_payout' | 'unknown_entry' | 'already_matched' | 'entry_taken';

/** What the platforms deducted and paid (overview-money design §4, §5). */
export class SettlementsStore {
  constructor(
    private readonly db: Database,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** A line that is already there is left alone, so a file can be read twice. */
  add(shopId: string, lines: readonly SettlementInput[], importId?: string): Added {
    const insert = this.db.prepare(
      `INSERT INTO settlements (id, shop_id, platform_order_id, payout_ref, settled_at, gross, refund, ${FEE_PARTS.map((p) => COLUMN[p]).join(', ')}, net, import_id, natural_key, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ${FEE_PARTS.map(() => '?').join(', ')}, ?, ?, ?, ?) ON CONFLICT (shop_id, natural_key) DO NOTHING`,
    );
    // Also for a line that is already there: it may have been read before its names were kept.
    const name = this.db.prepare('INSERT INTO settlement_charges (shop_id, settlement_key, position, part, name, label, amount) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING');
    const at = this.now().toISOString();
    let added = 0;
    this.db.transaction(() => {
      for (const l of lines) {
        for (const [i, c] of (l.charges ?? []).entries()) name.run(shopId, l.naturalKey, i, c.part, c.name, c.label, c.amount);
        const fees = FEE_PARTS.map((p) => l[p] ?? null);
        added += insert.run(randomUUID(), shopId, l.platformOrderId ?? null, l.payoutRef ?? null, l.settledAt, l.gross ?? null, l.refund ?? null, ...fees, l.net, importId ?? null, l.naturalKey, at).changes;
      }
    })();
    return { added, known: lines.length - added };
  }

  /** A payout that is already there takes the newer amount and date; its bank entry stays matched. */
  addPayouts(shopId: string, payouts: readonly PayoutInput[], importId?: string): Added {
    const known = this.db.prepare('SELECT 1 FROM payouts WHERE shop_id = ? AND ref = ?');
    const upsert = this.db.prepare(
      `INSERT INTO payouts (id, shop_id, ref, paid_at, amount, import_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (shop_id, ref) DO UPDATE SET paid_at = excluded.paid_at, amount = excluded.amount, import_id = excluded.import_id`,
    );
    const at = this.now().toISOString();
    let added = 0;
    this.db.transaction(() => {
      for (const p of payouts) {
        if (!known.get(shopId, p.ref)) added += 1;
        upsert.run(randomUUID(), shopId, p.ref, p.paidAt, p.amount, importId ?? null, at);
      }
    })();
    return { added, known: payouts.length - added };
  }

  /** By order id. An order that is missing hasn't been settled, so its fees are unknown. */
  feesByOrder(shopId: string): Map<string, OrderFees> {
    // SUM over only NULLs is NULL: a deduction no file mentions stays unknown.
    const sums = FEE_PARTS.map((p) => `SUM(${COLUMN[p]}) AS ${p}`).join(', ');
    const rows = this.db
      .prepare(`SELECT platform_order_id AS id, SUM(net) AS net, SUM(gross) AS gross, SUM(refund) AS refund, ${sums} FROM settlements WHERE shop_id = ? AND platform_order_id IS NOT NULL GROUP BY platform_order_id`)
      .all(shopId) as ({ id: string; net: number; gross: number | null; refund: number | null } & Record<FeePart, number | null>)[];
    return new Map(
      rows.map((r) => {
        const known = FEE_PARTS.filter((p) => r[p] !== null);
        return [r.id, { parts: Object.fromEntries(known.map((p) => [p, r[p]])), total: known.reduce((n, p) => n + r[p]!, 0), net: r.net, gross: r.gross, refund: r.refund ?? 0 }] as const;
      }),
    );
  }

  /** The platform's own names for what it paid and took, by order, oldest first. Only for orders it was asked about. */
  charges(shopId: string): Map<string, StoredCharge[]> {
    const rows = this.db
      .prepare(
        `SELECT s.platform_order_id AS platformOrderId, s.natural_key AS settlementKey, s.settled_at AS settledAt, c.part, c.name, c.label, c.amount
         FROM settlement_charges c JOIN settlements s ON s.shop_id = c.shop_id AND s.natural_key = c.settlement_key
         WHERE c.shop_id = ? AND s.platform_order_id IS NOT NULL ORDER BY s.settled_at, s.rowid, c.position`,
      )
      .all(shopId) as StoredCharge[];
    return Map.groupBy(rows, (r) => r.platformOrderId);
  }

  /** Every line, or those of one order or one payout, oldest first. */
  lines(of: { shopId: string; platformOrderId?: string; payoutRef?: string }): SettlementLine[] {
    const where = ['shop_id = ?', ...(of.platformOrderId === undefined ? [] : ['platform_order_id = ?']), ...(of.payoutRef === undefined ? [] : ['payout_ref = ?'])];
    const args = [of.shopId, of.platformOrderId, of.payoutRef].filter((v) => v !== undefined);
    const rows = this.db
      .prepare(`SELECT platform_order_id, payout_ref, settled_at, gross, refund, net, ${FEE_PARTS.map((p) => `${COLUMN[p]} AS ${p}`).join(', ')} FROM settlements WHERE ${where.join(' AND ')} ORDER BY settled_at, rowid`)
      .all(...args) as ({ platform_order_id: string | null; payout_ref: string | null; settled_at: string; gross: number | null; refund: number | null; net: number } & Record<FeePart, number | null>)[];
    return rows.map((r) => ({
      shopId: of.shopId,
      platformOrderId: r.platform_order_id,
      payoutRef: r.payout_ref,
      settledAt: r.settled_at,
      gross: r.gross,
      refund: r.refund,
      fees: Object.fromEntries(FEE_PARTS.filter((p) => r[p] !== null).map((p) => [p, r[p]])),
      net: r.net,
    }));
  }

  /** Every payout, newest first. */
  payouts(): StoredPayout[] {
    const refused = Map.groupBy(this.db.prepare('SELECT payout_id, bank_entry_id FROM payout_match_refusals').all() as { payout_id: string; bank_entry_id: string }[], (r) => r.payout_id);
    const rows = this.db.prepare('SELECT * FROM payouts ORDER BY paid_at DESC, rowid DESC').all() as { id: string; shop_id: string; ref: string; paid_at: string; amount: number; bank_entry_id: string | null; matched_by: 'auto' | 'manual' | null }[];
    return rows.map((r) => ({
      id: r.id,
      shopId: r.shop_id,
      ref: r.ref,
      paidAt: r.paid_at,
      amount: r.amount,
      bankEntryId: r.bank_entry_id,
      matchedBy: r.bank_entry_id === null ? null : r.matched_by,
      refused: (refused.get(r.id) ?? []).map((x) => x.bank_entry_id),
    }));
  }

  /** The owner says which bank entry a payout is. Only an unmatched payout and a free entry of money in. */
  matchByHand(payoutId: string, bankEntryId: string): MatchError | null {
    return this.db.transaction((): MatchError | null => {
      const payout = this.db.prepare('SELECT bank_entry_id FROM payouts WHERE id = ?').get(payoutId) as { bank_entry_id: string | null } | undefined;
      if (!payout) return 'unknown_payout';
      if (payout.bank_entry_id !== null) return 'already_matched';
      if (!this.db.prepare('SELECT 1 FROM bank_entries WHERE id = ? AND amount > 0').get(bankEntryId)) return 'unknown_entry';
      if (this.db.prepare('SELECT 1 FROM payouts WHERE bank_entry_id = ?').get(bankEntryId)) return 'entry_taken';
      this.db.prepare("UPDATE payouts SET bank_entry_id = ?, matched_by = 'manual' WHERE id = ?").run(bankEntryId, payoutId);
      this.db.prepare('DELETE FROM payout_match_refusals WHERE payout_id = ? AND bank_entry_id = ?').run(payoutId, bankEntryId);
      return null;
    })();
  }

  /** Takes a payout's bank entry off it, for good: ShopDesk won't match the two by itself again. Returns the entry, or null when it had none. */
  undoMatch(payoutId: string): string | null {
    return this.db.transaction((): string | null => {
      const row = this.db.prepare('SELECT bank_entry_id FROM payouts WHERE id = ?').get(payoutId) as { bank_entry_id: string | null } | undefined;
      if (!row?.bank_entry_id) return null;
      this.db.prepare('UPDATE payouts SET bank_entry_id = NULL, matched_by = NULL WHERE id = ?').run(payoutId);
      this.db.prepare('INSERT INTO payout_match_refusals (payout_id, bank_entry_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING').run(payoutId, row.bank_entry_id, this.now().toISOString());
      return row.bank_entry_id;
    })();
  }

  /** Makes these the automatic matches, payout id to bank entry id, and no others. Matches by hand stay as they are. */
  setAutoMatches(matches: ReadonlyMap<string, string>): void {
    const now = this.db.prepare("SELECT id, bank_entry_id FROM payouts WHERE matched_by = 'auto' AND bank_entry_id IS NOT NULL").all() as { id: string; bank_entry_id: string }[];
    const same = new Set(now.filter((r) => matches.get(r.id) === r.bank_entry_id).map((r) => r.id));
    this.db.transaction(() => {
      const clear = this.db.prepare('UPDATE payouts SET bank_entry_id = NULL, matched_by = NULL WHERE id = ?');
      for (const r of now) if (!same.has(r.id)) clear.run(r.id);
      const set = this.db.prepare("UPDATE payouts SET bank_entry_id = ?, matched_by = 'auto' WHERE id = ? AND bank_entry_id IS NULL");
      for (const [payoutId, entryId] of matches) if (!same.has(payoutId)) set.run(entryId, payoutId);
    })();
  }
}

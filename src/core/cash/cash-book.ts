import type { Database } from '../store/db';
import { ACCOUNTS, CashInputSchema, type Account, type CashEntry, type CashInput, type CashKind, type CashPage } from './types';

type Written = Exclude<CashKind, 'payout'>;
interface Row {
  id: number | null;
  account: Account;
  amount: number;
  kind: CashKind;
  party: string | null;
  ref: string | null;
  shopId: string | null;
  note: string;
  at: string;
  undoes: number | null;
  undone: number;
}

/**
 * Sổ quỹ: cash and bank, as lines that are never changed. Payouts from the platforms are read where their files put them;
 * bank statements only serve to match them, so no money counts twice.
 */
export class CashBook {
  constructor(
    private readonly db: Database,
    private readonly now: () => Date = () => new Date(),
  ) {}

  write(e: { account: Account; amount: number; kind: Written; partyId?: string; ref?: string; note?: string; at?: string }): void {
    if (e.amount === 0) return;
    const now = this.now().toISOString();
    this.db
      .prepare('INSERT INTO cash_entries (account, amount, kind, party_id, ref, note, at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(e.account, e.amount, e.kind, e.partyId ?? null, e.ref ?? null, e.note ?? '', e.at ?? now, now);
  }

  /** Brings what one document put in an account to what it should be; only the difference is written. */
  settle(kind: Written, ref: string, should: Record<Account, number>, more: { partyId?: string; at?: string } = {}): void {
    for (const account of ACCOUNTS) {
      const had = this.db.prepare('SELECT COALESCE(SUM(amount), 0) FROM cash_entries WHERE kind = ? AND ref = ? AND account = ?').pluck().get(kind, ref, account) as number;
      this.write({ account, amount: should[account] - had, kind, ref, ...more });
    }
  }

  /** Money in or out that belongs to nothing else. */
  add(raw: CashInput): void {
    const { account, amount, note, at } = CashInputSchema.parse(raw);
    if (at && at > this.now().toISOString()) throw new Error('in the future');
    this.write({ account, amount, kind: 'other', note, at });
  }

  /** From one's own pocket to the other. */
  move(from: Account, amount: number, note = ''): void {
    if (amount <= 0) throw new Error('not an amount');
    const to = from === 'cash' ? 'bank' : 'cash';
    this.db.transaction(() => {
      this.write({ account: from, amount: -amount, kind: 'move', note });
      this.write({ account: to, amount, kind: 'move', note });
    })();
  }

  /** The owner counted the money: the difference is written. The first count opens the account, also when lines came before it. */
  count(account: Account, amount: number, note = ''): number {
    return this.db.transaction(() => {
      const opened = this.db.prepare("SELECT 1 FROM cash_entries WHERE account = ? AND kind = 'opening'").get(account) !== undefined;
      const by = amount - (this.balance(account) ?? 0);
      this.db.prepare('INSERT INTO cash_counts (account, counted_at) VALUES (?, ?)').run(account, this.now().toISOString());
      // An account can open empty: a line of 0 isn't kept, so the count is remembered by a pair.
      if (!opened && by === 0) {
        this.write({ account, amount: 1, kind: 'opening', note });
        this.write({ account, amount: -1, kind: 'opening', note });
        return 0;
      }
      this.write({ account, amount: by, kind: opened ? 'count' : 'opening', note });
      return by;
    })();
  }

  /** Takes back a line the owner typed. Both stay in the book. */
  undo(id: number): void {
    const e = this.db.prepare("SELECT account, amount, note FROM cash_entries WHERE id = ? AND kind = 'other' AND undoes IS NULL").get(id) as { account: Account; amount: number; note: string } | undefined;
    if (!e) throw new Error('not a line to take back');
    const now = this.now().toISOString();
    this.db.prepare("INSERT INTO cash_entries (account, amount, kind, note, at, undoes, created_at) VALUES (?, ?, 'other', ?, ?, ?, ?)").run(e.account, -e.amount, e.note, now, id, now);
  }

  /** Null: nothing is written for it yet. */
  balance(account: Account): number | null {
    return this.db.prepare(`SELECT SUM(amount) FROM (${LINES}) WHERE account = ?`).pluck().get(account) as number | null;
  }

  page(from: string, to: string, limit = 500): CashPage {
    const rows = this.db.prepare(`SELECT * FROM (${LINES}) WHERE at >= ? AND at < ? ORDER BY at DESC, id DESC`).all(from, to) as Row[];
    // Money moved between one's own accounts, and lines taken back, are neither earned nor spent.
    const real = rows.filter((r) => r.kind !== 'move' && r.kind !== 'opening' && r.undoes === null && !r.undone);
    const sum = (fits: (n: number) => boolean) => real.reduce((n, r) => n + (fits(r.amount) ? r.amount : 0), 0);
    return {
      balances: { cash: this.balance('cash'), bank: this.balance('bank') },
      in: sum((n) => n > 0),
      out: Math.abs(sum((n) => n < 0)),
      entries: rows.slice(0, limit).map(
        ({ undoes, undone, ...r }): CashEntry => ({ ...r, undone: undone === 1 || undoes !== null, removable: r.id !== null && r.kind === 'other' && undoes === null && undone === 0 }),
      ),
    };
  }
}

/**
 * Payouts count from the moment the bank account was opened here: what came before is in its first balance. So is one
 * that had been paid when the owner counted the bank but was only imported afterwards: that count has it.
 */
const LINES = `
  SELECT e.id, e.account, e.amount, e.kind, p.name AS party, e.ref, NULL AS shopId, e.note, e.at, e.undoes, EXISTS (SELECT 1 FROM cash_entries u WHERE u.undoes = e.id) AS undone
    FROM cash_entries e LEFT JOIN parties p ON p.id = e.party_id
  UNION ALL
  SELECT NULL, 'bank', o.amount, 'payout', NULL, o.ref, o.shop_id, '', o.paid_at, NULL, 0
    FROM payouts o WHERE o.amount <> 0 AND o.paid_at >= (SELECT MIN(at) FROM cash_entries WHERE account = 'bank' AND kind = 'opening')
      AND NOT EXISTS (SELECT 1 FROM cash_counts c WHERE c.account = 'bank' AND o.paid_at < c.counted_at AND c.counted_at < o.created_at)`;

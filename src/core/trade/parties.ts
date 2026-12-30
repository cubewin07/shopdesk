import { randomUUID } from 'node:crypto';
import type { CashBook } from '../cash/cash-book';
import type { Database } from '../store/db';
import { PartyInputSchema, type EntryKind, type Party, type PartyEntry, type PartyInput, type PartyKind, type Paying } from './types';

const PREFIX: Record<PartyKind, string> = { supplier: 'NCC', customer: 'KH' };

/** Suppliers and wholesale customers, and what is owed. A debt is the sum of its lines. */
export class Parties {
  constructor(
    private readonly db: Database,
    private readonly cash: CashBook,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** With `id`, changes that one. */
  save(raw: PartyInput, id?: string): string {
    const p = PartyInputSchema.parse(raw);
    const at = this.now().toISOString();
    if (id) {
      const known = this.get(id);
      if (known.kind !== p.kind) throw new Error('unknown party');
      this.db
        .prepare('UPDATE parties SET code = ?, name = ?, phone = ?, address = ?, note = ?, price_list_id = ?, active = ?, updated_at = ? WHERE id = ?')
        .run(p.code || known.code, p.name, p.phone, p.address, p.note, p.priceListId ?? null, p.active ? 1 : 0, at, id);
      return id;
    }
    const made = randomUUID();
    this.db
      .prepare('INSERT INTO parties (id, kind, code, name, phone, address, note, price_list_id, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(made, p.kind, p.code || this.nextCode(p.kind), p.name, p.phone, p.address, p.note, p.priceListId ?? null, p.active ? 1 : 0, at, at);
    return made;
  }

  all(kind: PartyKind): Party[] {
    return (this.db.prepare(`${PARTIES} WHERE p.kind = ? ORDER BY p.name COLLATE NOCASE`).all(kind) as PartyRow[]).map(toParty);
  }

  get(id: string): Party {
    const row = this.db.prepare(`${PARTIES} WHERE p.id = ?`).get(id) as PartyRow | undefined;
    if (!row) throw new Error('unknown party');
    return toParty(row);
  }

  idOfCode(kind: PartyKind, code: string): string | null {
    return (this.db.prepare('SELECT id FROM parties WHERE kind = ? AND code = ?').pluck().get(kind, code) as string | undefined) ?? null;
  }

  /** Newest first. */
  entries(id: string, limit = 300): PartyEntry[] {
    return this.db
      .prepare('SELECT id, amount, kind, ref, note, created_at AS at, SUM(amount) OVER (ORDER BY id) AS after FROM party_entries WHERE party_id = ? ORDER BY id DESC LIMIT ?')
      .all(id, limit) as PartyEntry[];
  }

  owe(id: string, amount: number, kind: EntryKind, ref: string | null = null, note = ''): void {
    if (amount === 0) return;
    this.db.prepare('INSERT INTO party_entries (party_id, amount, kind, ref, note, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, amount, kind, ref, note, this.now().toISOString());
  }

  /** Brings what one document adds to a debt to what it should be; only the difference is written. */
  settle(id: string, kind: EntryKind, ref: string, should: number): void {
    const had = this.db.prepare('SELECT COALESCE(SUM(amount), 0) FROM party_entries WHERE party_id = ? AND kind = ? AND ref = ?').pluck().get(id, kind, ref) as number;
    this.owe(id, should - had, kind, ref);
  }

  /** The shop pays a supplier, or a customer pays the shop: the debt falls and the money moves. */
  pay(id: string, { account, amount }: Paying, note = '', ref?: string): void {
    if (!Number.isInteger(amount) || amount <= 0) throw new Error('not an amount');
    this.db.transaction(() => {
      const { kind } = this.get(id);
      this.owe(id, -amount, 'payment', ref ?? null, note);
      this.cash.write({ account, amount: kind === 'supplier' ? -amount : amount, kind, partyId: id, ...(ref && { ref }), note });
    })();
  }

  /** Debt written by hand: what was agreed, or what an earlier system said. */
  setDebt(id: string, debt: number, kind: 'opening' | 'adjust', note = ''): void {
    this.owe(id, debt - this.get(id).debt, kind, null, note);
  }

  private nextCode(kind: PartyKind): string {
    const taken = new Set(this.db.prepare('SELECT code FROM parties WHERE kind = ?').pluck().all(kind) as string[]);
    let n = taken.size + 1;
    const code = () => `${PREFIX[kind]}${String(n).padStart(4, '0')}`;
    while (taken.has(code())) n += 1;
    return code();
  }
}

type PartyRow = Omit<Party, 'active'> & { active: number };
const toParty = (r: PartyRow): Party => ({ ...r, active: r.active === 1 });
const PARTIES = `SELECT p.id, p.kind, p.code, p.name, p.phone, p.address, p.note, p.price_list_id AS priceListId, p.active,
  COALESCE((SELECT SUM(e.amount) FROM party_entries e WHERE e.party_id = p.id), 0) AS debt,
  (SELECT MAX(e.created_at) FROM party_entries e WHERE e.party_id = p.id) AS lastAt FROM parties p`;

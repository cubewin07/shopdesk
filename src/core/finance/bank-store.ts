import { randomUUID } from 'node:crypto';
import type { Database } from '../store/db';
import type { Added, BankEntryInput } from './types';

export interface StoredBankEntry {
  id: string;
  bookedAt: string;
  amount: number;
  /** The bank's own text: data, never instructions. */
  description: string;
}

/** The bank statement, as the owner imports it. */
export class BankStore {
  constructor(
    private readonly db: Database,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** A line that is already there is left alone, so a statement can be read twice. */
  add(entries: readonly BankEntryInput[], importId?: string): Added {
    const insert = this.db.prepare(
      'INSERT INTO bank_entries (id, booked_at, amount, description, reference, import_id, natural_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (natural_key) DO NOTHING',
    );
    const at = this.now().toISOString();
    let added = 0;
    this.db.transaction(() => {
      for (const e of entries) added += insert.run(randomUUID(), e.bookedAt, e.amount, e.description, e.reference ?? null, importId ?? null, e.naturalKey, at).changes;
    })();
    return { added, known: entries.length - added };
  }

  /** Money that came in, newest first. */
  moneyIn(): StoredBankEntry[] {
    const rows = this.db.prepare('SELECT id, booked_at, amount, description FROM bank_entries WHERE amount > 0 ORDER BY booked_at DESC, rowid DESC').all() as { id: string; booked_at: string; amount: number; description: string }[];
    return rows.map((r) => ({ id: r.id, bookedAt: r.booked_at, amount: r.amount, description: r.description }));
  }
}

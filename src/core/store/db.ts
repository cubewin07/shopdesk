import BetterSqlite3 from 'better-sqlite3';
import { storedOrderSearchText } from '../orders/search-text';
import { normalizeVi } from '../policy/normalize';

export type Database = BetterSqlite3.Database;

// Vite (app bundle) and Vitest both resolve this at build time.
const files = import.meta.glob('./migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

export interface Migration {
  version: number;
  sql: string;
}
const MIGRATIONS: Migration[] = Object.entries(files)
  .map(([file, sql]) => ({ version: Number(/(\d+)_[^/]+\.sql$/.exec(file)?.[1]), sql }))
  .sort((a, b) => a.version - b.version);

export const MIGRATION_COUNT = MIGRATIONS.length;

/** Marks a migration that rebuilds a table others point at. */
const REBUILDS = '-- foreign_keys: off';

export function openDb(file: string): Database {
  const db = connect(file);
  migrate(db);
  // Not in a migration: one that rebuilds this table (PR #46) would drop it on a database that already had it.
  db.exec('CREATE INDEX IF NOT EXISTS escalations_by_conversation ON escalations (conversation_id)');
  return db;
}

/** The file with what queries and migrations need, before any migration. */
export function connect(file: string): Database {
  const db = new BetterSqlite3(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  // Used by migrations and queries. Never by an index or trigger: other programs couldn't open the file then.
  db.function('normalize_vi', { deterministic: true }, (v: unknown) => (typeof v === 'string' ? normalizeVi(v) : null));
  db.function('order_search_text', { deterministic: true }, storedOrderSearchText);
  return db;
}

/** Runs what this file hasn't had yet, each migration completely or not at all. `upTo` is for tests. */
export function migrate(db: Database, upTo = Infinity): void {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY)');
  const applied = new Set((db.prepare('SELECT version FROM schema_migrations').all() as { version: number }[]).map((r) => r.version));
  for (const m of MIGRATIONS) if (!applied.has(m.version) && m.version <= upTo) run(db, m);
}

export function run(db: Database, m: Migration): void {
  const rebuilds = m.sql.startsWith(REBUILDS);
  const strays = () => db.pragma('foreign_key_check') as { table: string }[];
  // A row that pointed at nothing before is not this migration's doing, and must not keep the app from opening.
  const before = rebuilds ? strays().length : 0;
  // SQLite ignores this pragma inside a transaction.
  if (rebuilds) db.pragma('foreign_keys = OFF');
  try {
    db.transaction(() => {
      db.exec(m.sql);
      const after = rebuilds ? strays() : [];
      if (after.length > before) throw new Error(`migration ${m.version}: ${after.length - before} rows lost what they point at, in ${[...new Set(after.map((r) => r.table))].join(', ')}`);
      db.prepare('INSERT INTO schema_migrations (version) VALUES (?)').run(m.version);
    })();
  } finally {
    if (rebuilds) db.pragma('foreign_keys = ON');
  }
}

import BetterSqlite3 from 'better-sqlite3';
import { storedOrderSearchText } from '../orders/search-text';
import { normalizeVi } from '../policy/normalize';

export type Database = BetterSqlite3.Database;

// Vite (app bundle) and Vitest both resolve this at build time.
const files = import.meta.glob('./migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

const MIGRATIONS: { version: number; sql: string }[] = Object.entries(files)
  .map(([file, sql]) => ({ version: Number(/(\d+)_[^/]+\.sql$/.exec(file)?.[1]), sql }))
  .sort((a, b) => a.version - b.version);

export const MIGRATION_COUNT = MIGRATIONS.length;

export function openDb(file: string): Database {
  const db = new BetterSqlite3(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  // Used by migrations and queries. Never by an index or trigger: other programs couldn't open the file then.
  db.function('normalize_vi', { deterministic: true }, (v: unknown) => (typeof v === 'string' ? normalizeVi(v) : null));
  db.function('order_search_text', { deterministic: true }, storedOrderSearchText);
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY)');
  const applied = new Set((db.prepare('SELECT version FROM schema_migrations').all() as { version: number }[]).map((r) => r.version));
  for (const m of MIGRATIONS) {
    if (applied.has(m.version)) continue;
    db.transaction(() => {
      db.exec(m.sql);
      db.prepare('INSERT INTO schema_migrations (version) VALUES (?)').run(m.version);
    })();
  }
  return db;
}

import { expect, test } from 'vitest';
import { connect, migrate, openDb, run } from './db';

const at = '2026-12-20T03:00:00.000Z';
const all = (db: ReturnType<typeof connect>, sql: string) => db.prepare(sql).all() as Record<string, unknown>[];
const tables = (db: ReturnType<typeof connect>) => all(db, "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").map((t) => t.name as string);
/** Tables that point at `shops`, directly or through another table. */
function underShops(db: ReturnType<typeof connect>): string[] {
  const parents = new Map(tables(db).map((t) => [t, (all(db, `PRAGMA foreign_key_list(${t})`) as { table: string }[]).map((f) => f.table)]));
  const found = new Set<string>(['shops']);
  for (let before = 0; before !== found.size; ) {
    before = found.size;
    for (const [t, up] of parents) if (up.some((p) => found.has(p))) found.add(t);
  }
  return [...found].filter((t) => t !== 'shops').sort();
}

/** One row in every table under `shops`, as the app wrote them at schema 24. */
function filled() {
  const db = connect(':memory:');
  migrate(db, 24);
  db.exec(`
    INSERT INTO shops (id, platform, display_name, partition, proxy_json, mode, status, platform_shop_id, color, created_at, source, sapo_page_id, shopmanager_id, dry_run, last_page)
      VALUES ('s1', 'shopee', 'Bếp Hà', 'persist:shop-s1', '{"host":"h"}', 'auto', 'degraded', '77', '#f97316', '${at}', 'sapo', 'p1', 'm1', 1, 'https://banhang.shopee.vn/x');
    INSERT INTO shops (id, platform, display_name, partition, color, created_at, deleted_at) VALUES ('s2', 'tiktok', 'Đã gỡ', 'persist:shop-s2', '#0ea5e9', '${at}', '${at}');
    INSERT INTO conversations (id, shop_id, platform_conversation_id) VALUES ('c1', 's1', 'pc1');
    INSERT INTO messages (id, shop_id, conversation_id, platform_message_id, sender, kind, sent_at, origin) VALUES ('m1', 's1', 'c1', 'pm1', 'buyer', 'text', '${at}', 'observed');
    INSERT INTO orders (shop_id, platform_order_id, status) VALUES ('s1', 'o1', 'to_ship');
    INSERT INTO products (shop_id, platform_product_id, name) VALUES ('s1', 'p1', 'Chảo');
    INSERT INTO escalations (id, conversation_id, category, reason, created_at) VALUES ('e1', 'c1', 'returns', 'r', '${at}');
    INSERT INTO outbox (id, conversation_id, text, origin, created_at) VALUES ('b1', 'c1', 'Dạ', 'human_app', '${at}');
    INSERT INTO answers (id, conversation_id, kind, question_json, text, outbox_ids_json, created_at) VALUES ('a1', 'c1', 'auto', '[]', 'Dạ', '[]', '${at}');
    INSERT INTO order_sync (shop_id, complete_from, synced_at) VALUES ('s1', '${at}', '${at}');
    INSERT INTO shop_today (shop_id, updated_at) VALUES ('s1', '${at}');
    INSERT INTO reviews (shop_id, platform_order_id, platform_product_id, product_name, rating, comment, replied, created_at) VALUES ('s1', 'o1', 'p1', 'Chảo', 5, '', 0, '${at}');
    INSERT INTO review_sync (shop_id, complete_from, synced_at, full_at) VALUES ('s1', '${at}', '${at}', '${at}');
    INSERT INTO imports (id, kind, shop_id, file_name, rows_added, rows_known, rows_skipped, created_at) VALUES ('i1', 'orders', 's1', 'f.xlsx', 1, 0, 0, '${at}');
    INSERT INTO cost_prices (id, shop_id, name, name_norm, cost, applies_from, source, created_at) VALUES ('g1', 's1', 'Chảo', 'chao', 1, '2026-01-01', 'manual', '${at}');
    INSERT INTO costs (id, kind, amount, spread, on_day, shop_id, source, import_id, created_at, updated_at) VALUES ('k1', 'ads', 1, 'day', '2026-12-20', 's1', 'file', 'i1', '${at}', '${at}');
    INSERT INTO settlements (id, shop_id, settled_at, net, natural_key, created_at) VALUES ('t1', 's1', '${at}', 1, 'n1', '${at}');
    INSERT INTO settlement_lines (shop_id, settlement_key, line_key, part, amount, settled_at) VALUES ('s1', 'n1', 'l1', 'tax', 1, '${at}');
    INSERT INTO bank_entries (id, booked_at, amount, description, import_id, natural_key, created_at) VALUES ('v1', '${at}', 1, 'CK', 'i1', 'n1', '${at}');
    INSERT INTO payouts (id, shop_id, ref, paid_at, amount, bank_entry_id, matched_by, created_at) VALUES ('y1', 's1', 'P1', '${at}', 1, 'v1', 'auto', '${at}');
    INSERT INTO order_spans (shop_id, from_at, to_at) VALUES ('s1', '${at}', '${at}');
    INSERT INTO order_flags (shop_id, platform_order_id, reason, detail, first_seen_at, active) VALUES ('s1', 'o1', 'late', 'd', '${at}', 1);
    INSERT INTO order_flag_shops (shop_id, first_at) VALUES ('s1', '${at}');
    INSERT INTO chat_sync (shop_id, complete_from, synced_at) VALUES ('s1', '${at}', '${at}');
    INSERT INTO wait_warnings (conversation_id, warned_at) VALUES ('c1', '${at}');
  `);
  return db;
}

test('letting a shop be a store keeps every shop and every row that belongs to one', () => {
  const db = filled();
  const names = underShops(db);
  const snapshot = () => Object.fromEntries(['shops', ...names].map((t) => [t, all(db, `SELECT * FROM ${t}`)]));
  const before = snapshot();
  expect(names.filter((t) => before[t]!.length === 0)).toEqual([]);
  const others = "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name <> 'shops' AND name NOT LIKE 'sqlite_%' ORDER BY type, name";
  const schema = all(db, others);
  const columns = all(db, 'PRAGMA table_info(shops)');

  migrate(db, 25);
  expect(snapshot()).toEqual(before);
  // Every column, index, trigger and reference is still there, and only the store's own table is new.
  expect(all(db, 'PRAGMA table_info(shops)')).toEqual(columns);
  expect(all(db, others).filter((x) => x.tbl_name !== 'store_sales')).toEqual(schema);
  expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
  expect(db.pragma('foreign_key_check')).toEqual([]);

  const add = (id: string, platform: string, name = id) => db.prepare("INSERT INTO shops (id, platform, display_name, partition, color, created_at) VALUES (?, ?, ?, ?, '#fff', ?)").run(id, platform, name, id, at);
  add('s3', 'store');
  expect(() => add('s4', 'ebay')).toThrow(/CHECK/);
  expect(() => add('s5', 'shopee', 'Bếp Hà')).toThrow(/UNIQUE/);
  // Removing a shop with its data still takes everything with it.
  db.prepare("DELETE FROM shops WHERE id = 's1'").run();
  expect(names.filter((t) => t !== 'bank_entries' && all(db, `SELECT * FROM ${t}`).length > 0)).toEqual([]);
});

test('a rebuild that loses a shop changes nothing', () => {
  const db = filled();
  expect(() => run(db, { version: 99, sql: "-- foreign_keys: off\nDELETE FROM shops WHERE id = 's1';" })).toThrow(/products/);
  expect(all(db, 'SELECT MAX(version) AS v FROM schema_migrations')).toEqual([{ v: 24 }]);
  expect(all(db, 'SELECT id FROM shops')).toHaveLength(2);
  expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
});

test('a stray row from before keeps nobody from opening the app', () => {
  const db = filled();
  db.pragma('foreign_keys = OFF');
  db.prepare("INSERT INTO products (shop_id, platform_product_id, name) VALUES ('gone', 'p', 'x')").run();
  db.pragma('foreign_keys = ON');
  migrate(db, 25);
  expect(all(db, 'SELECT * FROM products')).toHaveLength(2);
});

test('a new database takes a store straight away', () => {
  const db = openDb(':memory:');
  db.prepare("INSERT INTO shops (id, platform, display_name, partition, color, created_at) VALUES ('q', 'store', 'Tại cửa hàng', 'q', '#fff', ?)").run(at);
  expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
});

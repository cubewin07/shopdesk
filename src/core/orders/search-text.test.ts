import Sqlite from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { openDb } from '../store/db';
import { OrdersStore } from './orders-store';

test('orders stored before this version are found too, and one with broken items stops nothing', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'shopdesk-orders-'));
  const file = path.join(dir, 'db.sqlite');
  try {
    openDb(file).close();
    // Back to how the last version left it.
    const old = new Sqlite(file);
    old.exec(`DROP TABLE order_flags; DROP TABLE order_flag_shops; DROP INDEX conversations_by_buyer;
      ALTER TABLE orders DROP COLUMN buyer_name; ALTER TABLE orders DROP COLUMN search_norm; DELETE FROM schema_migrations WHERE version = 23;
      INSERT INTO shops (id, platform, display_name, partition, color, created_at) VALUES ('s', 'fake', 'S', 'p', '#000', '2026-12-01');
      INSERT INTO orders (shop_id, platform_order_id, buyer_id, status, items_json, created_at) VALUES
        ('s', 'OLD1', 'u1', 'completed', '[{"name":"Chảo vân đá","sku":"CVD","quantity":1,"price":1}]', '2026-12-01'), ('s', 'OLD2', NULL, 'completed', '{oops', '2026-12-01');`);
    old.close();
    const db = openDb(file);
    const find = (search: string) => db.prepare('SELECT platform_order_id FROM orders WHERE search_norm LIKE ?').pluck().all(`%${search}%`);
    expect(find('chao van da')).toEqual(['OLD1']);
    expect(find('cvd')).toEqual(['OLD1']);
    expect(find('old2')).toEqual(['OLD2']);
    expect(new OrdersStore(db).get('s', 'OLD1')).toMatchObject({ buyerId: 'u1' });
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

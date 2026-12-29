import BetterSqlite3 from 'better-sqlite3';
import { expect, test } from 'vitest';

const files = import.meta.glob('./migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const names = Object.keys(files).sort();
const version = (n: string) => Number(/(\d+)_/.exec(n)![1]);

test('020 keeps every row, its order, the indexes and the cascade, and allows the new statuses', () => {
  const db = new BetterSqlite3(':memory:');
  db.pragma('foreign_keys = ON');
  for (const n of names.filter((x) => version(x) < 20)) db.exec(files[n]!);
  db.exec(`INSERT INTO shops (id,platform,display_name,partition,color,created_at) VALUES ('s','fake','S','p','#000','t');
    INSERT INTO conversations (id,shop_id,platform_conversation_id) VALUES ('c','s','pc');
    INSERT INTO outbox (id,conversation_id,text,origin,status,guard_result_json,attempts,created_at,sent_at,based_on_message_id,platform_message_id,error,dismissed_at) VALUES
      ('o2','c','hai','ai_auto','sent','{}',2,'t','t2','b','pm',NULL,NULL),
      ('o1','c','mot','human_app','failed',NULL,1,'t',NULL,'b',NULL,'stale','d');
    INSERT INTO escalations (id,conversation_id,category,reason,draft_text,holding_sent,status,owner_text,telegram_message_id,created_at,resolved_at,instruction_used_at,reminded_at,holding_due_at,based_on_message_id)
      VALUES ('e','c','x','y','nháp',1,'instructed','ok','tm','t','r','u','rm','h','b');`);
  const dump = () =>
    ['outbox', 'escalations'].map((t) =>
      (db.prepare(`SELECT rowid AS r, * FROM ${t} ORDER BY rowid`).all() as Record<string, unknown>[]).map((row) => Object.fromEntries(Object.entries(row).sort())),
    );
  const before = dump();
  db.transaction(() => db.exec(files[names.find((n) => version(n) === 20)!]!))();
  expect(dump()).toEqual(before);

  const indexes = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all() as { name: string }[]).map((r) => r.name);
  expect(indexes).toEqual(expect.arrayContaining(['outbox_status_created', 'outbox_by_conversation', 'escalations_by_status']));
  db.exec("UPDATE outbox SET status = 'superseded', origin = 'owner_phone' WHERE id = 'o2'; UPDATE escalations SET status = 'answered'");
  expect(() => db.exec("UPDATE outbox SET status = 'nonsense'")).toThrow(/CHECK/);

  db.exec("DELETE FROM shops WHERE id = 's'");
  expect(dump()).toEqual([[], []]);
});

test('020 also runs on a database that already has the later ones', () => {
  const db = new BetterSqlite3(':memory:');
  db.pragma('foreign_keys = ON');
  db.function('normalize_vi', (v) => v);
  db.function('order_search_text', { varargs: true }, () => '');
  for (const n of names.filter((x) => version(x) !== 20)) {
    // As `run` in db.ts does for the ones that rebuild a table others point at.
    db.pragma(`foreign_keys = ${files[n]!.startsWith('-- foreign_keys: off') ? 'OFF' : 'ON'}`);
    db.exec(files[n]!);
  }
  db.pragma('foreign_keys = ON');
  db.exec(`INSERT INTO shops (id,platform,display_name,partition,color,created_at) VALUES ('s','fake','S','p','#000','t');
    INSERT INTO conversations (id,shop_id,platform_conversation_id) VALUES ('c','s','pc');
    INSERT INTO outbox (id,conversation_id,text,origin,status,created_at) VALUES ('o','c','mot','ai_auto','sent','t');`);
  db.transaction(() => db.exec(files[names.find((n) => version(n) === 20)!]!))();
  db.exec("UPDATE outbox SET status = 'superseded'");
  expect(db.prepare('SELECT id, status FROM outbox').all()).toEqual([{ id: 'o', status: 'superseded' }]);
  expect(db.pragma('foreign_key_check')).toEqual([]);
});

test('every migration has its own number: a repeated one would be skipped on a Mac that has run the other', () => {
  expect(new Set(names.map(version)).size).toBe(names.length);
});

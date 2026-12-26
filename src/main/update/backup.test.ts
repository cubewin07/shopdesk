import { existsSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, vi } from 'vitest';
import { openDb, type Database } from '../../core/store/db';
import { backupDb } from './backup';

const folder = () => path.join(mkdtempSync(path.join(tmpdir(), 'shopdesk-backup-')), 'backups');

test('copies the open database, keeping the newest three', async () => {
  const dir = folder();
  const db = openDb(path.join(path.dirname(dir), 'shopdesk.sqlite'));
  db.prepare("INSERT INTO settings (key, value) VALUES ('a', '1')").run();
  for (const day of [1, 2, 3, 4]) await backupDb(db, dir, 'abcdef1234', new Date(Date.UTC(2026, 11, day)));
  const files = readdirSync(dir).sort();
  expect(files).toEqual(['shopdesk-20261202T000000-abcdef1.sqlite', 'shopdesk-20261203T000000-abcdef1.sqlite', 'shopdesk-20261204T000000-abcdef1.sqlite']);
  expect(openDb(path.join(dir, files[2]!)).prepare("SELECT value FROM settings WHERE key = 'a'").get()).toEqual({ value: '1' });
});

test('a copy that fails throws and leaves the older copies alone', async () => {
  const dir = folder();
  const db = openDb(':memory:');
  const old = await backupDb(db, dir, 'abcdef1234', new Date(Date.UTC(2026, 11, 1)));
  const failing = {
    backup: vi.fn(async (file: string) => {
      writeFileSync(file, 'half');
      throw new Error('disk full');
    }),
  } as unknown as Database;
  await expect(backupDb(failing, dir, 'abcdef1234', new Date(Date.UTC(2026, 11, 2)))).rejects.toThrow('disk full');
  expect(existsSync(old)).toBe(true);
  expect(readdirSync(dir)).toHaveLength(1);
});

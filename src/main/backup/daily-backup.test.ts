import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, expect, test } from 'vitest';
import { EventBus } from '../../core/events';
import { Settings } from '../../core/settings';
import { openDb, type Database } from '../../core/store/db';
import { DailyBackup } from './daily-backup';

const DAY = 86_400_000;
let now: number;
let dir: string;
let own: string;
let drive: string;
let db: Database;
let settings: Settings;
let backup: DailyBackup;

beforeEach(() => {
  now = Date.parse('2027-01-01T02:00:00.000Z');
  dir = mkdtempSync(path.join(tmpdir(), 'shopdesk-daily-'));
  own = path.join(dir, 'own');
  drive = path.join(dir, 'drive');
  mkdirSync(drive);
  db = openDb(path.join(dir, 'shopdesk.sqlite'));
  settings = new Settings(db, new EventBus());
  backup = new DailyBackup({ db, settings, fallbackDir: own, now: () => now });
});

test('one copy a day that opens as it was, for its owner only; the newest fourteen stay', async () => {
  settings.set('a', '1');
  await backup.ifDue();
  await backup.ifDue();
  expect(readdirSync(own)).toEqual(['shopdesk-ngay-2027-01-01.sqlite']);
  const file = backup.state().last!.file;
  expect(statSync(file).mode & 0o777).toBe(0o600);
  expect(new Settings(openDb(file), new EventBus()).get('a')).toBe('1');
  rmSync(own, { recursive: true });
  for (let i = 1; i <= 16; i++) {
    now += DAY;
    await backup.ifDue();
  }
  expect(readdirSync(own)).toHaveLength(14);
  expect(readdirSync(own).sort()[0]).toBe('shopdesk-ngay-2027-01-04.sqlite');
});

test('a day starts at midnight in Vietnam', async () => {
  now = Date.parse('2027-01-01T16:59:00.000Z');
  await backup.ifDue();
  now += 2 * 60_000;
  await backup.ifDue();
  expect(readdirSync(own).sort()).toEqual(['shopdesk-ngay-2027-01-01.sqlite', 'shopdesk-ngay-2027-01-02.sqlite']);
});

test('goes to the folder the owner picks; while that is away, to ShopDesk’s own, and back again', async () => {
  expect(await backup.choose(drive)).toMatchObject({ folder: drive, last: { elsewhere: false }, failed: false });
  expect(readdirSync(drive)).toHaveLength(1);
  rmSync(drive, { recursive: true });
  now += DAY;
  await backup.ifDue();
  expect(existsSync(drive)).toBe(false);
  expect(backup.state().last).toMatchObject({ elsewhere: true, file: path.join(own, 'shopdesk-ngay-2027-01-02.sqlite') });
  mkdirSync(drive);
  await backup.ifDue();
  expect(readdirSync(drive)).toEqual(['shopdesk-ngay-2027-01-02.sqlite']);
});

test('says so when nothing could be written, and keeps the last good copy’s time', async () => {
  await backup.ifDue();
  const last = backup.state().last;
  const broken = new DailyBackup({ db: { backup: async () => Promise.reject(new Error('disk full')) } as unknown as Database, settings, fallbackDir: own, now: () => now + DAY });
  expect(await broken.run()).toEqual({ folder: null, last, failed: true });
});

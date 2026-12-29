import { mkdtempSync, rmSync, truncateSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { importFixture } from '../core/import/test-helpers';
import type { OpenedFile } from '../core/import/types';
import { CHANNELS } from '../shared/ipc';
import { registerImportIpc } from './import-ipc';

const CSV = 'Mã đơn hàng;Ngày đặt hàng;Trạng thái đơn hàng;Tổng tiền\nA1;05/12/2026;Hoàn thành;199.000\n';
const bytes = new TextEncoder().encode(CSV);

let dir: string;
let chosen: string | null;
let f: ReturnType<typeof importFixture>;
const handlers = new Map<string, (e: unknown, ...args: unknown[]) => unknown>();
const call = async (channel: string, ...args: unknown[]) => handlers.get(channel)!({}, ...args);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'shopdesk-import-'));
  f = importFixture();
  registerImportIpc({ handle: (c, fn) => void handlers.set(c, fn), on: () => {} }, { importer: f.importer, choosePath: async () => chosen });
});
afterEach(() => rmSync(dir, { recursive: true }));

test('a chosen file is read in the main process, with the day it was made', async () => {
  chosen = join(dir, 'don-thang-12.csv');
  writeFileSync(chosen, CSV);
  utimesSync(chosen, new Date('2026-12-20T00:00:00Z'), new Date('2026-12-20T00:00:00Z'));
  const file = (await call(CHANNELS.importsChoose)) as OpenedFile & { ok: true };
  expect(file).toEqual({ ok: true, id: expect.any(String), name: 'don-thang-12.csv', guess: 'orders' });
  const o = { kind: 'orders', shopId: f.shop.id, complete: true };
  expect(await call(CHANNELS.importsPreview, file.id, o)).toMatchObject({ counts: { added: 1 } });
  expect(await call(CHANNELS.importsRun, file.id, o)).toMatchObject({ counts: { added: 1 } });
  expect(await call(CHANNELS.importsHistory)).toMatchObject([{ fileName: 'don-thang-12.csv' }]);
  expect(f.db.prepare('SELECT file_at FROM imports').pluck().get()).toBe('2026-12-20T00:00:00.000Z');
  await call(CHANNELS.importsClose, file.id);
  await expect(call(CHANNELS.importsPreview, file.id, o)).rejects.toThrow('import_file_gone');
});

test('closing the dialog does nothing; a folder and a huge file are refused before they are read', async () => {
  chosen = null;
  expect(await call(CHANNELS.importsChoose)).toBeNull();
  chosen = dir;
  expect(await call(CHANNELS.importsChoose)).toMatchObject({ ok: false, problem: 'not_a_sheet' });
  chosen = join(dir, 'to.xlsx');
  writeFileSync(chosen, '');
  truncateSync(chosen, 31 * 1024 * 1024);
  expect(await call(CHANNELS.importsChoose)).toEqual({ ok: false, name: 'to.xlsx', problem: 'too_big' });
});

test('a dropped file comes as bytes; a path is refused', async () => {
  expect(await call(CHANNELS.importsOpen, { name: 'don.csv', modifiedAt: 0, bytes })).toMatchObject({ ok: true, name: 'don.csv' });
  await expect(call(CHANNELS.importsOpen, { name: 'don.csv', modifiedAt: 0, path: '/etc/passwd' })).rejects.toThrow();
  await expect(call(CHANNELS.importsOpen, '/etc/passwd')).rejects.toThrow();
  expect(await call(CHANNELS.importsOpen, { name: 'to.csv', modifiedAt: 0, bytes: new Uint8Array(31 * 1024 * 1024) })).toMatchObject({ problem: 'too_big' });
});

test('options that make no sense are refused', async () => {
  const file = (await call(CHANNELS.importsOpen, { name: 'don.csv', modifiedAt: 0, bytes })) as OpenedFile & { ok: true };
  for (const o of [{ kind: 'nothing' }, { kind: 'orders', from: '2026-02-30' }, { kind: 'orders', columns: { 0: 5 } }, { kind: 'ads', month: '2026-13' }, { kind: 'orders', path: 'x' }]) await expect(call(CHANNELS.importsPreview, file.id, o), JSON.stringify(o)).rejects.toThrow();
  expect(await call(CHANNELS.importsPreview, file.id, { kind: 'orders', shopId: f.shop.id, columns: { 0: null } })).toMatchObject({ missing: [['orderId']] });
});

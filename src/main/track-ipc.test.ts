import { beforeEach, expect, test, vi } from 'vitest';
import { AuditLog } from '../core/audit';
import { EventBus, type AppEvent } from '../core/events';
import { openDb } from '../core/store/db';
import { ShopsRepo } from '../core/store/shops-repo';
import type { Receipts } from '../core/tracking/receipts';
import type { Tracking } from '../core/tracking/tracking';
import type { ReturnPhotos } from './return-photos';
import { registerTrackIpc } from './track-ipc';

let call: (channel: string, ...args: unknown[]) => Promise<unknown>;
let audit: AuditLog;
let shop: string;
let events: AppEvent['type'][];
const mark = vi.fn();
const settle = vi.fn();
const page = vi.fn(() => 'page');
const add = vi.fn(async () => 2);
let chosen: string[];

beforeEach(() => {
  vi.clearAllMocks();
  const db = openDb(':memory:');
  const bus = new EventBus();
  events = [];
  bus.on('returns.changed', (e) => void events.push(e.type));
  bus.on('stock.changed', (e) => void events.push(e.type));
  audit = new AuditLog(db);
  shop = new ShopsRepo(db).create({ platform: 'shopee', displayName: 'Bếp Thử' }).id;
  chosen = [];
  const handlers = new Map<string, (e: unknown, ...a: unknown[]) => unknown>();
  registerTrackIpc({ handle: (c, fn) => void handlers.set(c, fn), on: () => {} } as Parameters<typeof registerTrackIpc>[0], {
    db, bus, audit,
    tracking: { page, settle, order: (shopId: string, id: string) => (shopId === shop && id === 'A' ? { shopId, platformOrderId: id } : null) } as unknown as Tracking,
    receipts: { mark } as unknown as Receipts,
    photos: { add, count: async () => 0, folder: () => '/x' } as unknown as ReturnPhotos,
    choosePhotos: async () => chosen,
    openFolder: async () => undefined,
  });
  call = async (c, ...a) => handlers.get(c)!({}, ...a);
});

test('receiving and settling are written to Nhật ký, and both pages look again', async () => {
  await call('track:receive', shop, 'A', 'damaged', ' vỡ nắp ');
  expect(mark).toHaveBeenCalledWith(shop, 'A', 'damaged', 'vỡ nắp');
  await call('track:settle', shop, 'A', 'claimed', '');
  await call('track:settle', shop, 'A', null, '');
  expect(settle.mock.calls).toEqual([[shop, 'A', 'claimed', ''], [shop, 'A', null, '']]);
  expect(audit.recent(10).map((e) => e.action).toSorted()).toEqual(['track.claimed', 'track.received', 'track.reopened']);
  expect(events).toEqual(['returns.changed', 'stock.changed', 'returns.changed', 'returns.changed']);
});

test('a change that fails leaves no line and no news', async () => {
  mark.mockImplementationOnce(() => { throw new Error('already received'); });
  await expect(call('track:receive', shop, 'A', 'good', '')).rejects.toThrow('already received');
  expect(audit.recent(10)).toEqual([]);
  expect(events).toEqual([]);
});

test('takes only what it knows', async () => {
  await expect(call('track:receive', shop, 'B', 'good', '')).rejects.toThrow('unknown order');
  await expect(call('track:receive', shop, 'A', 'sold', '')).rejects.toThrow();
  await expect(call('track:settle', shop, 'A', 'won', '')).rejects.toThrow();
  await expect(call('track:page', { month: "2026-12' --" })).rejects.toThrow();
  expect(await call('track:page', undefined)).toBe('page');
});

test('photos: none picked keeps what is there', async () => {
  expect(await call('track:addPhotos', shop, 'A')).toBe(0);
  chosen = ['/tmp/a.jpg'];
  expect(await call('track:addPhotos', shop, 'A')).toBe(2);
  expect(add).toHaveBeenCalledWith(shop, 'A', ['/tmp/a.jpg']);
});

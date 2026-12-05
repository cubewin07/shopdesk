import { beforeEach, describe, expect, test } from 'vitest';
import { AuditLog } from '../core/audit';
import { EventBus } from '../core/events';
import { MemorySecretStore } from '../core/secrets';
import { openDb } from '../core/store/db';
import { ShopsRepo } from '../core/store/shops-repo';
import { CHANNELS } from '../shared/ipc';
import { registerIpc, type IpcMainLike } from './ipc';
import { ShopManager } from './shops/shop-manager';
import type { ViewHost } from './shops/view-host';

const noopViews: ViewHost = {
  createShopViews: async () => {},
  show: () => {},
  destroyShopViews: async () => {},
  clearPartition: async () => {},
  workerPage: () => ({ executeJavaScript: async () => undefined as never, url: () => '', loadURL: async () => {} }),
  loadWorkspace: async () => {},
};

class FakeIpcMain implements IpcMainLike {
  handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
  handle(channel: string, fn: (event: unknown, ...args: unknown[]) => unknown) {
    this.handlers.set(channel, fn);
  }
  on(channel: string, fn: (event: unknown, ...args: unknown[]) => void) {
    this.handlers.set(channel, fn);
  }
  async invoke(channel: string, ...args: unknown[]) {
    return this.handlers.get(channel)!({}, ...args);
  }
}

let ipc: FakeIpcMain;
let bus: EventBus;
let sent: { channel: string; payload: unknown }[];
let bounds: unknown[];

beforeEach(() => {
  const db = openDb(':memory:');
  bus = new EventBus();
  const manager = new ShopManager({ repo: new ShopsRepo(db), bus, audit: new AuditLog(db), secrets: new MemorySecretStore(), views: noopViews, userAgent: 'UA' });
  ipc = new FakeIpcMain();
  sent = [];
  bounds = [];
  registerIpc(ipc, manager, bus, {
    send: (channel, payload) => sent.push({ channel, payload }),
    setContentBounds: (b) => bounds.push(b),
  });
});

describe('registerIpc', () => {
  test('shops:add returns the new shop and shops:list lists it', async () => {
    const res = (await ipc.invoke(CHANNELS.shopsAdd, { platform: 'fake', displayName: 'Shop thử' })) as { ok: boolean };
    expect(res).toMatchObject({ ok: true, shop: { displayName: 'Shop thử' } });
    expect(await ipc.invoke(CHANNELS.shopsList)).toHaveLength(1);
  });

  test('duplicate name maps to the Vietnamese error', async () => {
    await ipc.invoke(CHANNELS.shopsAdd, { platform: 'fake', displayName: 'A' });
    expect(await ipc.invoke(CHANNELS.shopsAdd, { platform: 'fake', displayName: 'A' })).toEqual({ ok: false, error: 'Tên shop đã tồn tại trên sàn này' });
  });

  test('invalid payload maps to the Vietnamese validation error', async () => {
    expect(await ipc.invoke(CHANNELS.shopsAdd, { platform: 'amazon', displayName: '' })).toEqual({ ok: false, error: 'Thông tin shop không hợp lệ' });
    expect(await ipc.invoke(CHANNELS.shopsAdd, 'garbage')).toEqual({ ok: false, error: 'Thông tin shop không hợp lệ' });
  });

  test('shops:remove rejects a non-string id', async () => {
    await expect(ipc.invoke(CHANNELS.shopsRemove, 42, false)).rejects.toThrow();
  });

  test('bus events are forwarded to the renderer', () => {
    bus.emit({ type: 'shop.removed', shopId: 's1' });
    expect(sent).toEqual([{ channel: CHANNELS.events, payload: { type: 'shop.removed', shopId: 's1' } }]);
  });

  test("layout bounds are validated and passed to the view host", async () => {
    await ipc.invoke(CHANNELS.layoutBounds, { x: 220, y: 48, width: 800, height: 600 });
    await ipc.invoke(CHANNELS.layoutBounds, { x: "nope" });
    expect(bounds).toEqual([{ x: 220, y: 48, width: 800, height: 600 }]);
  });
});

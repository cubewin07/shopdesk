import { beforeEach, describe, expect, test, vi } from 'vitest';
import { AuditLog } from '../../core/audit';
import type { NavCommand } from '../../core/browser';
import { shopStage, type Shop } from '../../core/domain';
import { EventBus } from '../../core/events';
import { MemorySecretStore } from '../../core/secrets';
import { openDb } from '../../core/store/db';
import { ShopsRepo } from '../../core/store/shops-repo';
import type { PageHandle } from '../../connectors/types';
import { ShopManager } from './shop-manager';
import { chromeUserAgent } from './user-agent';
import type { ViewHost } from './view-host';

class FakeViewHost implements ViewHost {
  calls: string[] = [];
  created: { shopId: string; proxyRules: string | null; userAgent: string }[] = [];
  loaded: { shopId: string; url: string }[] = [];
  visible: string | null = null;
  async createShopViews(shop: Shop, opts: { userAgent: string; proxyRules: string | null }) {
    this.calls.push(`create:${shop.id}`);
    this.created.push({ shopId: shop.id, ...opts });
  }
  show(shopId: string | null) {
    this.calls.push(`show:${shopId}`);
    this.visible = shopId;
  }
  async destroyShopViews(shopId: string) {
    this.calls.push(`destroy:${shopId}`);
  }
  async clearPartition(partition: string) {
    this.calls.push(`clear:${partition}`);
  }
  workerPage(): PageHandle {
    return { executeJavaScript: async () => undefined as never, url: () => '', loadURL: async () => {}, onDomReady: () => () => {} };
  }
  async loadWorkspace(shopId: string, url: string) {
    this.loaded.push({ shopId, url });
  }
  navigated: { shopId: string; homeUrl: string }[] = [];
  navigate(shopId: string, _cmd: NavCommand, homeUrl: string) {
    this.navigated.push({ shopId, homeUrl });
  }
  navState() {
    return null;
  }
}

let views: FakeViewHost;
let secrets: MemorySecretStore;
let repo: ShopsRepo;
let bus: EventBus;
let manager: ShopManager;
let audit: AuditLog;

beforeEach(() => {
  const db = openDb(':memory:');
  views = new FakeViewHost();
  secrets = new MemorySecretStore();
  repo = new ShopsRepo(db);
  bus = new EventBus();
  audit = new AuditLog(db);
  manager = new ShopManager({ repo, bus, audit, secrets, views, userAgent: 'UA' });
});

describe('ShopManager.add', () => {
  test('creates views with proxy rules for an http proxy and loads the login page', async () => {
    const shop = await manager.add({ platform: 'shopee', displayName: 'S1', proxy: { scheme: 'http', host: '1.2.3.4', port: 8080 } });
    expect(views.created).toEqual([{ shopId: shop.id, proxyRules: 'http://1.2.3.4:8080', userAgent: 'UA' }]);
    expect(views.loaded).toEqual([{ shopId: shop.id, url: 'https://banhang.shopee.vn/' }]);
  });

  test('creates views with no proxy rules when no proxy is given', async () => {
    await manager.add({ platform: 'fake', displayName: 'F' });
    expect(views.created[0]!.proxyRules).toBeNull();
  });

  test('stores the proxy password only in the secret store', async () => {
    const shop = await manager.add({
      platform: 'shopee',
      displayName: 'S1',
      proxy: { scheme: 'socks5', host: 'p', port: 1080, username: 'u', password: 'pw' },
    });
    expect(secrets.get(`proxy-password:${shop.id}`)).toBe('pw');
    expect(repo.get(shop.id)!.proxy).toEqual({ scheme: 'socks5', host: 'p', port: 1080, username: 'u', hasPassword: true });
  });

  test('emits shop.added', async () => {
    const seen: string[] = [];
    bus.on('shop.added', (e) => seen.push(e.shop.displayName));
    await manager.add({ platform: 'fake', displayName: 'F' });
    expect(seen).toEqual(['F']);
  });

  test('rejects invalid input without creating views', async () => {
    await expect(manager.add({ platform: 'fake', displayName: '  ' })).rejects.toThrow();
    expect(views.created).toHaveLength(0);
  });
});

describe('ShopManager.remove', () => {
  test('removing the visible shop hides it before destroying its views', async () => {
    const shop = await manager.add({ platform: 'fake', displayName: 'F' });
    manager.show(shop.id);
    await manager.remove(shop.id, { deleteData: false });
    expect(views.calls.indexOf('show:null')).toBeLessThan(views.calls.indexOf(`destroy:${shop.id}`));
    expect(manager.visibleShopId()).toBeNull();
    expect(views.calls).toContain(`clear:persist:shop-${shop.id}`);
    expect(manager.list()).toEqual([]);
  });

  test('removing a hidden shop leaves the visible one alone', async () => {
    const a = await manager.add({ platform: 'fake', displayName: 'A' });
    const b = await manager.add({ platform: 'fake', displayName: 'B' });
    manager.show(a.id);
    await manager.remove(b.id, { deleteData: true });
    expect(manager.visibleShopId()).toBe(a.id);
  });

  test('deletes the proxy secret and emits shop.removed', async () => {
    const shop = await manager.add({ platform: 'shopee', displayName: 'S', proxy: { scheme: 'http', host: 'h', port: 1, username: 'u', password: 'pw' } });
    const removed: string[] = [];
    bus.on('shop.removed', (e) => removed.push(e.shopId));
    await manager.remove(shop.id, { deleteData: false });
    expect(secrets.get(`proxy-password:${shop.id}`)).toBeNull();
    expect(removed).toEqual([shop.id]);
  });
});

describe('ShopManager.proxyCredentialsFor', () => {
  test('returns credentials only for the proxied shop partition, and nothing after removal', async () => {
    const proxied = await manager.add({ platform: 'shopee', displayName: 'P', proxy: { scheme: 'http', host: 'h', port: 1, username: 'u', password: 'pw' } });
    const plain = await manager.add({ platform: 'shopee', displayName: 'N' });
    expect(manager.proxyCredentialsFor(proxied.partition)).toEqual({ username: 'u', password: 'pw' });
    expect(manager.proxyCredentialsFor(plain.partition)).toBeNull();
    expect(manager.proxyCredentialsFor('persist:shop-unknown')).toBeNull();
    await manager.remove(proxied.id, { deleteData: false });
    expect(manager.proxyCredentialsFor(proxied.partition)).toBeNull();
  });
});

describe('ShopManager.proxyCredentialsFor when the keychain fails', () => {
  test('returns null instead of throwing inside the proxy login handler', async () => {
    const shop = await manager.add({ platform: 'shopee', displayName: 'P', proxy: { scheme: 'http', host: 'h', port: 1, username: 'u', password: 'pw' } });
    secrets.get = () => {
      throw new Error('keychain locked');
    };
    expect(manager.proxyCredentialsFor(shop.partition)).toBeNull();
  });
});

describe('ShopManager.start', () => {
  test('recreates views for every stored shop and loads their home page', async () => {
    repo.create({ platform: 'fake', displayName: 'A' });
    repo.create({ platform: 'shopee', displayName: 'B' });
    await manager.start();
    expect(views.created).toHaveLength(2);
    expect(views.loaded.map((l) => l.url)).toContain('https://banhang.shopee.vn/');
  });

  test('every shop has its page before the first one has connected', async () => {
    const shops = [repo.create({ platform: 'shopee', displayName: 'A' }), repo.create({ platform: 'tiktok', displayName: 'B' })];
    const connecting: string[] = [];
    const slow = new ShopManager({ repo, bus, audit, secrets, views, userAgent: 'UA', onShopReady: (shop) => (connecting.push(shop.id), new Promise(() => {})) });
    void slow.start();
    await vi.waitFor(() => expect(connecting).toHaveLength(1));
    expect(views.loaded.map((l) => l.shopId).toSorted()).toEqual(shops.map((x) => x.id).toSorted());
  });

  test('a shop whose page cannot be made does not keep the others from opening', async () => {
    const bad = repo.create({ platform: 'shopee', displayName: 'A' });
    const good = repo.create({ platform: 'tiktok', displayName: 'B' });
    const create = views.createShopViews.bind(views);
    views.createShopViews = async (shop, opts) => {
      if (shop.id === bad.id) throw new Error('no proxy');
      return create(shop, opts);
    };
    const ready: string[] = [];
    await new ShopManager({ repo, bus, audit, secrets, views, userAgent: 'UA', onShopReady: async (shop) => void ready.push(shop.id) }).start();
    expect(views.loaded).toEqual([{ shopId: good.id, url: 'https://seller-vn.tiktok.com/' }]);
    expect(ready).toEqual([good.id]);
    expect(audit.recent(10).filter((e) => e.action === 'shop.ready_failed').map((e) => e.shopId)).toEqual([bad.id]);
  });
});

describe('the page a shop was on', () => {
  const ORDERS = 'https://banhang.shopee.vn/portal/sale/order?type=toship';
  const went = (shopId: string, url: string) => bus.emit({ type: 'browser.state', state: { shopId, url, title: '', canGoBack: false, canGoForward: false, loading: false } });
  /** ShopDesk started again on the same data. */
  const restart = async () => {
    views.loaded = [];
    await new ShopManager({ repo, bus: new EventBus(), audit, secrets, views, userAgent: 'UA' }).start();
    return views.loaded;
  };

  test('is opened again on the next start', async () => {
    const { shop } = repo.upsertShopManagerShop({ smShopId: 'sm-1', platform: 'shopee', name: 'FS', sellerId: '1' });
    went(shop.id, ORDERS);
    expect(await restart()).toEqual([{ shopId: shop.id, url: ORDERS }]);
  });

  test('a blank or login page after it does not replace it', async () => {
    const shop = repo.create({ platform: 'shopee', displayName: 'A' });
    went(shop.id, ORDERS);
    went(shop.id, 'about:blank');
    went(shop.id, 'https://banhang.shopee.vn/account/signin');
    expect(await restart()).toEqual([{ shopId: shop.id, url: ORDERS }]);
  });

  test('is kept per shop', async () => {
    const a = repo.create({ platform: 'shopee', displayName: 'A' });
    const b = repo.create({ platform: 'lazada', displayName: 'B' });
    went(a.id, ORDERS);
    expect(await restart()).toEqual([
      { shopId: a.id, url: ORDERS },
      { shopId: b.id, url: 'https://sellercenter.lazada.vn/' },
    ]);
  });

  test('of a removed shop is ignored', () => {
    expect(() => went('gone', ORDERS)).not.toThrow();
  });
});

describe('Home and blank pages', () => {
  test('Home goes to the seller page, also for a ShopManager shop', () => {
    const { shop } = repo.upsertShopManagerShop({ smShopId: 'sm-1', platform: 'tiktok', name: 'TT', sellerId: null });
    manager.navigate(shop.id, { kind: 'home' });
    expect(views.navigated).toEqual([{ shopId: shop.id, homeUrl: 'https://seller-vn.tiktok.com/' }]);
  });

  test('a workspace that went blank goes to the seller page', () => {
    const shop = repo.create({ platform: 'shopee', displayName: 'A' });
    manager.leaveBlankPage(shop.id);
    expect(views.loaded).toEqual([{ shopId: shop.id, url: 'https://banhang.shopee.vn/' }]);
  });

  test('a removed shop going blank is left alone', () => {
    manager.leaveBlankPage('gone');
    expect(views.loaded).toEqual([]);
  });
});

describe('chromeUserAgent', () => {
  test('strips the Electron and app tokens but keeps Chrome', () => {
    const ua = chromeUserAgent(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) shopdesk/0.1.0 Chrome/130.0.0.0 Electron/33.0.0 Safari/537.36',
      'shopdesk',
    );
    expect(ua).not.toContain('Electron/');
    expect(ua).not.toContain('shopdesk/');
    expect(ua).toContain('Chrome/130.0.0.0');
    expect(ua).not.toMatch(/\s{2,}/);
  });
});

describe('ShopManager connector hooks', () => {
  test('a shop is announced ready after its views exist, on add and on start, and removed before its views go', async () => {
    const db = openDb(':memory:');
    const hookRepo = new ShopsRepo(db);
    const v = new FakeViewHost();
    const m = new ShopManager({
      repo: hookRepo,
      bus: new EventBus(),
      audit: new AuditLog(db),
      secrets: new MemorySecretStore(),
      views: v,
      userAgent: 'UA',
      onShopReady: async (s) => void v.calls.push(`ready:${s.id}`),
      onShopRemoved: async (id) => void v.calls.push(`removed:${id}`),
    });
    const shop = await m.add({ platform: 'fake', displayName: 'A' });
    expect(v.calls).toEqual([`create:${shop.id}`, `ready:${shop.id}`]);
    v.calls = [];
    await m.start();
    expect(v.calls).toEqual([`create:${shop.id}`, `ready:${shop.id}`]);
    v.calls = [];
    await m.remove(shop.id, { deleteData: true });
    expect(v.calls[0]).toBe(`removed:${shop.id}`);
    expect(v.calls).toContain(`destroy:${shop.id}`);
  });

  test('adding a shop does not wait for the connector backfill', async () => {
    const db = openDb(':memory:');
    const m = new ShopManager({
      repo: new ShopsRepo(db),
      bus: new EventBus(),
      audit: new AuditLog(db),
      secrets: new MemorySecretStore(),
      views: new FakeViewHost(),
      userAgent: 'UA',
      onShopReady: () => new Promise(() => {}),
    });
    const added = await Promise.race([m.add({ platform: 'fake', displayName: 'A' }).then(() => 'added'), new Promise((r) => setTimeout(() => r('blocked'), 100))]);
    expect(added).toBe('added');
  });

  test('a failing ready hook does not undo or break adding the shop', async () => {
    const db = openDb(':memory:');
    const m = new ShopManager({
      repo: new ShopsRepo(db),
      bus: new EventBus(),
      audit: new AuditLog(db),
      secrets: new MemorySecretStore(),
      views: new FakeViewHost(),
      userAgent: 'UA',
      onShopReady: async () => {
        throw new Error('backfill exploded');
      },
    });
    const shop = await m.add({ platform: 'fake', displayName: 'A' });
    expect(m.list().map((s) => s.id)).toEqual([shop.id]);
  });
});

describe('ShopManager.setMode', () => {
  test('a web-only shop (no data connector yet) cannot be set to auto', async () => {
    const shop = await manager.add({ platform: 'tiktok', displayName: 'TikTok shop' });
    expect(() => manager.setMode(shop.id, 'auto')).toThrow('web_only');
    expect(repo.get(shop.id)?.mode).toBe('draft_only');
    expect(manager.setMode(shop.id, 'off').mode).toBe('off');
  });

  test('a connected shop can be set to auto', async () => {
    const shop = await manager.add({ platform: 'fake', displayName: 'Shop thử' });
    expect(manager.setMode(shop.id, 'auto').mode).toBe('auto');
  });
});

describe('Sapo shops', () => {
  test('adoptExternalShop opens the seller page, announces the shop and gets it ready', async () => {
    const ready: string[] = [];
    const added: string[] = [];
    bus.on('shop.added', (e) => added.push(e.shop.id));
    manager = new ShopManager({ repo, bus, audit: new AuditLog(openDb(':memory:')), secrets, views, userAgent: 'UA', onShopReady: async (s) => void ready.push(s.id) });
    const { shop } = repo.upsertSapoShop({ pageId: 'p1', platform: 'shopee', name: 'Shop A' });
    await manager.adoptExternalShop(shop);
    expect(views.loaded).toEqual([{ shopId: shop.id, url: 'https://banhang.shopee.vn/' }]);
    expect(added).toEqual([shop.id]);
    expect(ready).toEqual([shop.id]);
  });

  test('start opens the seller page of a Sapo shop, never a blank one', async () => {
    const { shop } = repo.upsertSapoShop({ pageId: 'p1', platform: 'shopee', name: 'Shop A' });
    await manager.start();
    expect(views.loaded).toEqual([{ shopId: shop.id, url: 'https://banhang.shopee.vn/' }]);
  });
});

describe('ShopManager (AutoShopee) shops', () => {
  test('start opens the seller page of a ShopManager shop, never a blank one', async () => {
    const { shop } = repo.upsertShopManagerShop({ smShopId: 'sm-1', platform: 'shopee', name: 'shopee FS', sellerId: '1' });
    await manager.start();
    expect(views.loaded).toEqual([{ shopId: shop.id, url: 'https://banhang.shopee.vn/' }]);
  });

  test('adoptExternalShop audits a ShopManager shop with its source', async () => {
    const audit = new AuditLog(openDb(':memory:'));
    manager = new ShopManager({ repo, bus, audit, secrets, views, userAgent: 'UA' });
    const { shop } = repo.upsertShopManagerShop({ smShopId: 'sm-1', platform: 'tiktok', name: 'TT', sellerId: null });
    await manager.adoptExternalShop(shop);
    expect(views.loaded).toEqual([{ shopId: shop.id, url: 'https://seller-vn.tiktok.com/' }]);
    expect(audit.recent(10).find((e) => e.action === 'shop.add')?.details).toMatchObject({ source: 'shopmanager' });
  });
});

describe('ShopManager.setStage', () => {
  test('a connected shop moves Chạy thử → Duyệt hết → Tự động, audited and announced', async () => {
    const shop = await manager.add({ platform: 'fake', displayName: 'Shop thử' });
    expect(shopStage(manager.setStage(shop.id, 'shadow'))).toBe('shadow');
    expect(repo.get(shop.id)).toMatchObject({ mode: 'auto', dryRun: true });
    expect(shopStage(manager.setStage(shop.id, 'approve_all'))).toBe('approve_all');
    expect(shopStage(manager.setStage(shop.id, 'auto'))).toBe('auto');
    expect(audit.recent(10).filter((r) => r.action === 'shop.stage_set').map((r) => (r.details as { stage: string }).stage)).toEqual(['auto', 'approve_all', 'shadow']);
  });

  test('Tự động cannot be chosen straight from Chạy thử', async () => {
    const shop = await manager.add({ platform: 'fake', displayName: 'Shop thử' });
    manager.setStage(shop.id, 'shadow');
    expect(() => manager.setStage(shop.id, 'auto')).toThrow('stage_skip');
    expect(shopStage(repo.get(shop.id)!)).toBe('shadow');
  });

  test('Tắt is no shortcut from Chạy thử to Tự động', async () => {
    const shop = await manager.add({ platform: 'fake', displayName: 'Shop thử' });
    manager.setStage(shop.id, 'shadow');
    manager.setStage(shop.id, 'off');
    expect(() => manager.setStage(shop.id, 'auto')).toThrow('stage_skip');
    manager.setStage(shop.id, 'approve_all');
    manager.setStage(shop.id, 'off');
    expect(shopStage(manager.setStage(shop.id, 'auto'))).toBe('auto');
  });

  test('a web-only shop can only be in Chạy thử or Tắt', async () => {
    const shop = await manager.add({ platform: 'tiktok', displayName: 'TikTok shop' });
    expect(shopStage(shop)).toBe('shadow');
    expect(() => manager.setStage(shop.id, 'approve_all')).toThrow('web_only');
    expect(() => manager.setStage(shop.id, 'auto')).toThrow('web_only');
    expect(shopStage(manager.setStage(shop.id, 'off'))).toBe('off');
    expect(shopStage(manager.setStage(shop.id, 'shadow'))).toBe('shadow');
  });

  test('a Shopee shop ShopDesk answers itself (phase 10) starts in Chạy thử and goes through Duyệt hết before Tự động', async () => {
    const shop = await manager.add({ platform: 'shopee', displayName: 'Kimcook' });
    expect(shopStage(shop)).toBe('shadow');
    expect(() => manager.setStage(shop.id, 'auto')).toThrow();
    expect(shopStage(manager.setStage(shop.id, 'approve_all'))).toBe('approve_all');
    expect(shopStage(manager.setStage(shop.id, 'auto'))).toBe('auto');
    expect(shopStage(manager.setStage(shop.id, 'shadow'))).toBe('shadow');
  });
});

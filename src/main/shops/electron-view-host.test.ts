import { EventEmitter } from 'node:events';
import type { BaseWindow } from 'electron';
import { beforeEach, expect, test, vi } from 'vitest';
import type { Shop } from '../../core/domain';

class FakeContents extends EventEmitter {
  static next = 1;
  id = FakeContents.next++;
  url = '';
  loading = false;
  loads: string[] = [];
  reloads = 0;
  getURL = () => this.url;
  getTitle = () => '';
  isLoading = () => this.loading;
  isDestroyed = () => false;
  setWindowOpenHandler = () => {};
  navigationHistory = { canGoBack: () => false, canGoForward: () => false };
  loadURL = async (url: string) => {
    this.loads.push(url);
    this.loading = true;
  };
  reload = () => void this.reloads++;
  /** The page arrives. */
  arrive(url: string) {
    this.url = url;
    this.emit('did-navigate', {}, url);
    this.stop();
  }
  stop() {
    this.loading = false;
    this.emit('did-stop-loading');
  }
}

vi.mock('electron', () => ({
  app: {},
  BrowserWindow: class {},
  session: { fromPartition: () => ({ setUserAgent: () => {}, setProxy: async () => {}, protocol: { isProtocolHandled: () => true } }) },
  WebContentsView: class {
    webContents = new FakeContents();
    setBounds = () => {};
  },
}));
const { ElectronViewHost } = await import('./electron-view-host');

const HOME = 'https://banhang.shopee.vn/';
const ORDERS = `${HOME}portal/sale/order`;
const SHOP = { id: 'a', partition: 'persist:a', platform: 'shopee', displayName: 'A' } as Shop;
type Views = InstanceType<typeof ElectronViewHost>;

let onScreen: unknown[];
let blank: string[];
let host: Views;
const page = () => host.workspaceContents('a') as unknown as FakeContents;

beforeEach(() => {
  onScreen = [];
  blank = [];
  const contentView = { addChildView: (v: unknown) => void onScreen.push(v), removeChildView: (v: unknown) => void (onScreen = onScreen.filter((x) => x !== v)) };
  // As in the app: a blank page is sent to the seller page.
  host = new ElectronViewHost({ contentView } as unknown as BaseWindow, {
    onBlankPage: (id) => {
      blank.push(id);
      void host.loadWorkspace(id, HOME);
    },
  });
});
const create = () => host.createShopViews(SHOP, { userAgent: 'UA', proxyRules: null });

test('a shop opened before its page exists is put on screen once it does', async () => {
  host.show('a');
  expect(onScreen).toHaveLength(0);
  await create();
  expect(onScreen).toHaveLength(1);
});

test('a first load that never arrives leaves no empty address: the seller page opens instead', async () => {
  await create();
  await host.loadWorkspace('a', ORDERS);
  page().emit('did-fail-load', {}, -3, 'ERR_ABORTED', ORDERS, true);
  page().stop();
  expect(page().loads).toEqual([ORDERS, HOME]);
});

test('a seller page that does not arrive either is not loaded over and over', async () => {
  await create();
  await host.loadWorkspace('a', ORDERS);
  for (let i = 0; i < 5; i++) page().stop();
  expect(blank).toEqual(['a']);
  // Opening the shop again is a new try.
  host.show('a');
  expect(blank).toEqual(['a', 'a']);
});

test('a page that arrived is left alone, and may be rescued again later', async () => {
  await create();
  await host.loadWorkspace('a', ORDERS);
  page().arrive(ORDERS);
  host.show('a');
  expect(blank).toEqual([]);
  page().arrive('about:blank');
  page().arrive(HOME);
  page().arrive('about:blank');
  expect(blank).toEqual(['a', 'a']);
});

test('Reload on an empty page opens the seller page, on a failed one it tries that page again', async () => {
  await create();
  host.navigate('a', { kind: 'reload' }, HOME);
  expect(page().loads).toEqual([HOME]);

  page().emit('did-fail-load', {}, -106, 'ERR_INTERNET_DISCONNECTED', ORDERS, true);
  page().arrive(page().loads.at(-1)!);
  expect(page().url).toMatch(/^data:/);
  host.navigate('a', { kind: 'reload' }, HOME);
  expect(page().loads.at(-1)).toBe(ORDERS);

  page().arrive(ORDERS);
  host.navigate('a', { kind: 'reload' }, HOME);
  expect(page().reloads).toBe(1);
});

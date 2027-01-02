// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Shop } from '../core/domain';
import type { AppEvent } from '../core/events';
import type { AlertTarget } from '../core/owner-alerts/types';
import { DEFAULT_LIMITS } from '../core/orders/unusual';
import { DEFAULT_SERVICE_SETTINGS } from '../core/stats/service-settings';
import type { ShopDeskApi } from '../shared/ipc';
import { App } from './App';
import { emptyReport, finance } from './components/overview/test-helpers';

const shop: Shop = {
  id: 's1',
  platform: 'fake',
  displayName: 'Shop thử',
  partition: 'persist:shop-s1',
  proxy: null,
  mode: 'draft_only',
  dryRun: false,
  status: 'active',
  platformShopId: null,
  color: '#f97316',
  createdAt: '2026-12-05T00:00:00.000Z',
  source: 'native',
  sapoPageId: null,
  shopManagerId: null,
};

let listeners: ((e: AppEvent) => void)[];
let shops: Shop[];
let api: ShopDeskApi;

beforeEach(() => {
  listeners = [];
  shops = [];
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
    unobserve() {}
  } as unknown as typeof ResizeObserver;
  api = {
    shops: {
      list: vi.fn(async () => [...shops]),
      add: vi.fn(async () => {
        // main adds the shop; the list refresh arrives later via the event
        setTimeout(() => {
          shops = [shop];
          listeners.forEach((l) => l({ type: 'shop.added', shop }));
        }, 20);
        return { ok: true as const, shop };
      }),
      remove: vi.fn(async () => {
        shops = [];
        listeners.forEach((l) => l({ type: 'shop.removed', shopId: shop.id }));
      }),
      show: vi.fn(async () => {}),
      setMode: vi.fn(async () => shop),
      setStage: vi.fn(async () => shop),
    },
    inbox: {
      list: vi.fn(async () => []),
      countsByShop: vi.fn(async () => ({})),
      counts: vi.fn(async () => ({ all: 0, unread: 0, needs_reply: 0, waiting_owner: 0 })),
      messages: vi.fn(async () => []),
      markRead: vi.fn(async () => {}),
      markUnread: vi.fn(async () => {}),
      send: vi.fn(async () => ({ status: 'queued' as const, outboxId: 'o1', outboxIds: ['o1'] })),
      unsent: vi.fn(async () => []),
      dismiss: vi.fn(async () => {}), typing: vi.fn(async () => {}),
    },
    dev: { simulateBuyerMessage: vi.fn(async () => {}), simulateOrderUpdate: vi.fn(async () => {}) },
    overview: { get: vi.fn(async (period) => emptyReport(period)) },
    store: {
      record: vi.fn(() => new Promise<never>(() => {})),
      change: vi.fn(() => new Promise<never>(() => {})),
      cancel: vi.fn(() => new Promise<never>(() => {})),
      sale: vi.fn(async () => null),
      goods: vi.fn(async () => []),
      stock: vi.fn(async () => []),
      count: vi.fn(async () => {}),
    },
    finance: {
      costs: vi.fn(() => new Promise<never>(() => {})),
      addCost: vi.fn(async () => {}),
      changeCost: vi.fn(async () => {}),
      removeCost: vi.fn(async () => {}),
      costItems: vi.fn(() => new Promise<never>(() => {})),
      setCostPrice: vi.fn(async () => {}),
      correctCostPrice: vi.fn(async () => {}),
      removeCostPrice: vi.fn(async () => {}),
    },
    reconcile: {} as ShopDeskApi['reconcile'],
    reviews: { list: vi.fn(async () => []), summary: vi.fn(async () => ({ counts: [], reads: [] })) },
    service: {
      replies: vi.fn(async () => ({ bucket: 'day' as const, total: null, shops: [], columns: [], hours: [] })),
      questions: vi.fn(async () => null),
      askedChats: vi.fn(async () => []),
      waiting: vi.fn(async () => []),
      complaints: vi.fn(async () => []),
      badlyRated: vi.fn(async () => []),
      settings: vi.fn(async () => DEFAULT_SERVICE_SETTINGS),
      setSettings: vi.fn(async () => {}),
    },
    orders: { list: vi.fn(async () => []), forConversation: vi.fn(async () => []), reads: vi.fn(async () => []), page: vi.fn(async () => ({ orders: [], counts: {}, unusual: 0 })), buyerGap: vi.fn(async () => null), dismissUnusual: vi.fn(async () => true), unusualLimits: vi.fn(async () => DEFAULT_LIMITS), setUnusualLimits: vi.fn(async () => {}) },
    products: { search: vi.fn(async () => []) },
    policy: { limits: vi.fn(async () => ({ maxLength: 600 })) },
    browser: { navigate: vi.fn(async () => {}), state: vi.fn(async () => null), showInFolder: vi.fn(async () => {}), openPdf: vi.fn(async () => {}) },
    escalations: { list: vi.fn(async () => []), act: vi.fn(async () => ({ status: 'done' as const })) },
    handbooks: {
      get: vi.fn(async (scope) => ({ scope, content: '', version: 0, updatedAt: null })),
      save: vi.fn(async () => 1),
      proposals: vi.fn(async () => []),
      decide: vi.fn(async () => {}),
    },
    imports: { choose: vi.fn(async () => null), open: vi.fn(), preview: vi.fn(), run: vi.fn(), close: vi.fn(async () => {}), history: vi.fn(async () => []) },
    exports: { save: vi.fn(async () => null), reveal: vi.fn(async () => {}) },
    audit: { recent: vi.fn(async () => []) },
    claude: { paused: vi.fn(async () => false), setPaused: vi.fn(async () => {}) },
    answers: { list: vi.fn(async () => []), correct: vi.fn(async () => {}) },
    replies: { holdingDelay: vi.fn(async () => '10' as const), setHoldingDelay: vi.fn(async () => {}) },
    sapo: { info: vi.fn(async () => ({ enabled: true, port: 47820, dryRun: true, token: 'st' })) },
    stock: { openedAt: vi.fn(async () => null), page: vi.fn(() => new Promise<never>(() => {})) } as unknown as ShopDeskApi['stock'],
    trade: {} as ShopDeskApi['trade'],
    cash: {} as ShopDeskApi['cash'],
    track: {} as ShopDeskApi['track'],
    backup: { state: vi.fn(async () => ({ folder: null, last: null, failed: false })), now: vi.fn(), choose: vi.fn(), show: vi.fn() },
    update: {
      state: vi.fn(async () => ({ current: { commit: null, date: null }, unsupported: 'dev' as const, phase: { kind: 'idle' as const, checkedAt: null } })),
      check: vi.fn(async () => {}),
      start: vi.fn(async () => {}),
      takeNotice: vi.fn(async () => null),
    },
    shopManager: { status: vi.fn(async () => ({ enabled: true, readOnly: false, hasToken: false, dryRun: true, connected: false, shops: 0, autoShops: 0 })) },
    mcp: {
      info: vi.fn(async () => ({ running: true, port: 47321, url: 'http://127.0.0.1:47321/mcp', error: null, token: 't' })),
      rotateToken: vi.fn(async () => ({ running: true, port: 47321, url: 'http://127.0.0.1:47321/mcp', error: null, token: 't2' })),
    },
    telegram: {
      status: vi.fn(async () => ({ configured: false, state: 'off' as const, botUsername: null, error: null, chats: [] })),
      setToken: vi.fn(async () => {}),
      clearToken: vi.fn(async () => {}),
      pairingCode: vi.fn(async () => ({ code: 'ABCDEFGH', expiresAt: '2026-12-05T10:10:00.000Z' })),
      removeChat: vi.fn(async () => {}),
      sendTest: vi.fn(async () => ({ sent: 0, error: null })),
    },
    autopilot: {
      status: vi.fn(async () => ({ keyState: 'none' as const, enabled: false, model: 'claude-opus-5-6' as const, shops: [], today: { runs: 0, sent: 0, escalated: 0, estimatedUsd: 0 }, lastError: null })),
      setKey: vi.fn(async () => ({ ok: true as const })),
      clearKey: vi.fn(async () => {}),
      setEnabled: vi.fn(async () => ({ ok: true })),
      setModel: vi.fn(async () => {}),
      setDuty: vi.fn(async () => {}),
    },
    feedback: {
      context: vi.fn(async () => ({ commit: 'a'.repeat(40), macos: '27.2' })),
      send: vi.fn(async () => ({ ok: true as const, number: 18, labelled: true })),
      open: vi.fn(async () => {}),
    },
    layout: { setContentBounds: vi.fn() },
    onEvent: (fn) => {
      listeners.push(fn);
      return () => {};
    },
  };
  (window as unknown as { shopdesk: ShopDeskApi }).shopdesk = api;
});

afterEach(cleanup);

test('a newly added shop stays open even though the list refreshes later', async () => {
  render(<App />);
  fireEvent.click(screen.getByTestId('add-shop'));
  fireEvent.change(screen.getByLabelText('Tên shop'), { target: { value: 'Shop thử' } });
  fireEvent.click(screen.getByRole('button', { name: 'Thêm shop' }));
  await screen.findByTestId('shop-item-Shop thử');
  await act(async () => new Promise((r) => setTimeout(r, 30)));
  expect(screen.queryByText('Chọn một shop bên trái để mở Kênh Người Bán.')).toBeNull();
  expect(api.shops.show).toHaveBeenLastCalledWith('s1');
});

test('a first run opens on the welcome, whose button starts adding a shop', async () => {
  render(<App />);
  expect(await screen.findByTestId('welcome')).toBeTruthy();
  fireEvent.click(screen.getByTestId('welcome-add-shop'));
  expect(screen.getByRole('dialog')).toBeTruthy();
});

test('with shops, the app opens on Tổng quan', async () => {
  shops = [shop];
  render(<App />);
  expect(await screen.findByTestId('overview')).toBeTruthy();
  expect(screen.getByTestId('tab-overview').getAttribute('aria-current')).toBe('page');
  expect(screen.queryByTestId('welcome')).toBeNull();
});

test('orders to ship open from Tổng quan already filtered; the rail opens them all', async () => {
  shops = [shop];
  api.overview.get = vi.fn(async (period) => emptyReport(period, { todo: { ...emptyReport().todo, toShip: 3 } }));
  render(<App />);
  fireEvent.click(await screen.findByTestId('todo-toShip'));
  expect(screen.getByTestId('status-chip-to_ship').getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(screen.getByTestId('tab-orders'));
  expect(screen.getByTestId('status-chip-all').getAttribute('aria-pressed')).toBe('true');
});

test('a link from Tổng quan opens its part of Thu chi; opened by itself it starts at the first', async () => {
  shops = [shop];
  api.overview.get = vi.fn(async (period) => emptyReport(period, { totals: { ...emptyReport().totals, revenue: 1, orders: 1 }, finance: finance({ net: null, gaps: ['goods'] }) }));
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Điền giá vốn' }));
  const part = (name: string) => screen.getByRole('radio', { name }).getAttribute('aria-checked');
  expect(part('Giá vốn')).toBe('true');
  fireEvent.click(screen.getByTestId('tab-overview'));
  fireEvent.click(screen.getByTestId('part-money'));
  expect(part('Chi phí')).toBe('true');
});

test('a click on a notification opens what it is about, also over another page', async () => {
  shops = [shop];
  const chat = { id: 'c1', shopId: 's1', platformConversationId: 'p1', buyerId: null, buyerName: 'Lan', lastMessageAt: null, lastMessageFrom: 'buyer' as const, lastText: 'Alo', unreadCount: 0, needsReply: true, state: 'open' as const, counterpart: 'buyer' as const };
  api.inbox.list = vi.fn(async () => [chat]);
  api.track = { page: vi.fn(() => new Promise<never>(() => {})), order: vi.fn(async () => null) } as unknown as ShopDeskApi['track'];
  render(<App />);
  await screen.findByTestId('overview');
  const open = (target: AlertTarget) => act(async () => listeners.forEach((l) => l({ type: 'alert.open', target })));
  const page = () => document.querySelector('[data-testid^="tab-"][aria-current="page"]')?.getAttribute('data-testid') ?? null;

  await open({ to: 'conversation', conversationId: 'c1' });
  expect(page()).toBe('tab-inbox');
  expect(api.inbox.messages).toHaveBeenCalledWith('c1');
  await open({ to: 'order', shopId: 's1', orderId: '2781' });
  expect((screen.getByTestId('orders-search') as HTMLInputElement).value).toBe('2781');
  expect(api.orders.page).toHaveBeenLastCalledWith(expect.objectContaining({ shopId: 's1', search: '2781' }));
  await open({ to: 'return', shopId: 's1', orderId: 'R1' });
  expect(api.track.order).toHaveBeenCalledWith('s1', 'R1');
  await open({ to: 'shop', shopId: 's1' });
  expect(api.shops.show).toHaveBeenLastCalledWith('s1');
  await open({ to: 'settings', section: 'settings-mcp' });
  expect(page()).toBe('tab-settings');
  await open({ to: 'approvals' });
  expect(page()).toBe('tab-approvals');
  await open({ to: 'waiting' });
  expect(page()).toBe('tab-reviews');
  await open({ to: 'inbox' });
  expect(page()).toBe('tab-inbox');
  await open({ to: 'orders' });
  expect(api.orders.page).toHaveBeenLastCalledWith(expect.objectContaining({ unusual: true }));
  await open({ to: 'returns' });
  expect(screen.getByTestId('track')).toBeTruthy();
  await open({ to: 'stock' });
  expect(api.stock.page).toHaveBeenCalled();
  await open({ to: 'today' });
  expect(screen.getByTestId('overview')).toBeTruthy();
});

test('removing the only shop falls back to the welcome', async () => {
  shops = [shop];
  render(<App />);
  fireEvent.click(await screen.findByTestId('shop-item-Shop thử'));
  await act(async () => {
    await api.shops.remove('s1', false);
  });
  expect(await screen.findByTestId('welcome')).toBeTruthy();
});

test('the approvals tab shows a badge with the pending count', async () => {
  api.escalations.list = vi.fn(async () => [
    {
      id: 'e1',
      conversationId: 'c1',
      shopId: 's1',
      category: 'returns',
      reason: 'x',
      draftText: 'nháp',
      holdingSent: false,
      holdingDueAt: null,
      basedOnMessageId: null,
      status: 'pending' as const,
      ownerText: null,
      createdAt: new Date().toISOString(),
      resolvedAt: null,
      shopName: 'S',
      buyerName: 'B',
      lastBuyerTexts: [],
      orders: [],
    },
  ]);
  render(<App />);
  expect((await screen.findByTestId('approvals-badge')).textContent).toBe('1');
  fireEvent.click(screen.getByTestId('tab-approvals'));
  expect(await screen.findByTestId('escalation-e1')).toBeTruthy();
});

test('opening a dialog while a shop is active hides the shop view and restores it on close', async () => {
  shops = [shop];
  render(<App />);
  fireEvent.click(await screen.findByTestId('shop-item-Shop thử'));
  await waitFor(() => expect(api.shops.show).toHaveBeenLastCalledWith('s1'));

  fireEvent.click(screen.getByTestId('add-shop'));
  expect(screen.getByRole('dialog')).toBeTruthy();
  await waitFor(() => expect(api.shops.show).toHaveBeenLastCalledWith(null));

  fireEvent.click(screen.getByRole('button', { name: 'Hủy' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  await waitFor(() => expect(api.shops.show).toHaveBeenLastCalledWith('s1'));
});

test('toasts render inside the browser toolbar without changing content bounds while a shop is open', async () => {
  shops = [shop];
  render(<App />);
  fireEvent.click(await screen.findByTestId('shop-item-Shop thử'));
  await waitFor(() => expect(api.shops.show).toHaveBeenLastCalledWith('s1'));

  const toolbar = screen.getByTestId('browser-toolbar');
  const mainColumn = toolbar.parentElement!;
  const initialChildCount = mainColumn.children.length;
  const setBoundsCallsBefore = (api.layout.setContentBounds as ReturnType<typeof vi.fn>).mock.calls.length;

  act(() => {
    for (const l of listeners) l({ type: 'download.done', shopId: 's1', downloadId: 'd1', filename: 'export.csv', state: 'completed' });
  });

  const strip = screen.getByTestId('toast-strip');
  expect(toolbar.contains(strip)).toBe(true);
  expect(strip.className).toContain('absolute');
  expect(strip.textContent).toContain('Đã tải xuống “export.csv”');
  expect(screen.queryByTestId('toast-viewport')).toBeNull();
  expect(mainColumn.children.length).toBe(initialChildCount);
  expect((api.layout.setContentBounds as ReturnType<typeof vi.fn>).mock.calls.length).toBe(setBoundsCallsBefore);

  fireEvent.click(screen.getByTestId('tab-settings'));
  expect(screen.queryByTestId('toast-strip')).toBeNull();
  // Elsewhere toasts take their own space in the rail, so they cover nothing.
  expect(screen.getByTestId('shop-rail').contains(screen.getByTestId('toast-viewport'))).toBe(true);
  expect(screen.getByTestId('toast-viewport').textContent).toContain('Đã tải xuống “export.csv”');
});

test('command palette opens on ⌘K, hides the shop view, and restores it on Escape', async () => {
  shops = [shop];
  render(<App />);
  fireEvent.click(await screen.findByTestId('shop-item-Shop thử'));
  await waitFor(() => expect(api.shops.show).toHaveBeenLastCalledWith('s1'));

  fireEvent.keyDown(document, { key: 'k', metaKey: true });
  expect(await screen.findByTestId('command-palette')).toBeTruthy();
  await waitFor(() => expect(api.shops.show).toHaveBeenLastCalledWith(null));

  fireEvent.keyDown(document, { key: 'Escape' });
  await waitFor(() => expect(api.shops.show).toHaveBeenLastCalledWith('s1'));
  await waitFor(() => expect(screen.queryByTestId('command-palette')).toBeNull());
});

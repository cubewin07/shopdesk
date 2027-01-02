import { useEffect, useRef, useState } from 'react';
import { isOnline, type Platform, type Shop } from '../core/domain';
import type { AlertTarget } from '../core/owner-alerts/types';
import { ActivityView } from './components/activity/ActivityView';
import { AddShopDialog } from './components/AddShopDialog';
import { ApprovalsView } from './components/approvals/ApprovalsView';
import { BrowserToolbar } from './components/BrowserToolbar';
import { DownloadToast } from './components/DownloadToast';
import { FeedbackDialog } from './components/FeedbackDialog';
import { EmptyState } from './components/EmptyState';
import { HandbooksView } from './components/handbooks/HandbooksView';
import { HistoryView } from './components/history/HistoryView';
import { InboxView } from './components/inbox/InboxView';
import { OrdersView, type OrdersStart } from './components/orders/OrdersView';
import { BusinessNav, PART_KEYS, PARTS, type Part } from './components/overview/BusinessNav';
import { OverviewView } from './components/overview/OverviewView';
import { RemoveShopDialog } from './components/RemoveShopDialog';
import { SettingsView } from './components/SettingsView';
import { Rail } from './components/Rail';
import { ShopStatusBanner } from './components/ShopStatusBanner';
import { UpdateToast } from './components/UpdateSettings';
import { WelcomeView } from './components/WelcomeView';
import { StockView, type StockSection } from './components/stock/StockView';
import { PurchasesView } from './components/trade/PurchasesView';
import { TrackView, type OpenedOrder } from './components/track/TrackView';
import { WholesaleView } from './components/trade/WholesaleView';
import { MoneyView, type MoneySection } from './components/money/MoneyView';
import { TAB_IDS, tabKey, type TabId } from './components/PageNav';
import { CommandPalette } from './components/ui/CommandPalette';
import { OverlayProvider, useOverlayOpen, useOverlayStore } from './components/ui/overlay';
import { ToastProvider, ToastStrip } from './components/ui/Toast';
import { vi } from './i18n/vi';
import { useEscalations } from './state/useEscalations';
import { useHotkeys } from './state/useHotkeys';
import { ratingFigures } from './components/reviews/figures';
import { ReviewsView, type CareSection } from './components/reviews/ReviewsView';
import { useReviewSummary } from './state/useReviews';
import { useInbox, useInboxCounts } from './state/useInbox';
import { useNavState } from './state/useNavState';
import { useShops } from './state/useShops';
import { useUpdate } from './state/useUpdate';

export function App() {
  return (
    <OverlayProvider>
      <ToastProvider>
        <AppShell />
      </ToastProvider>
    </OverlayProvider>
  );
}

function AppShell() {
  const api = window.shopdesk;
  const { shops, everyShop, loaded } = useShops();
  const [tab, setTab] = useState<TabId | null>('overview');
  const [activeShopId, setActiveShopId] = useState<string | null>(null);
  const firstRun = loaded && everyShop.length === 0;
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<Shop | null>(null);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [openConversation, setOpenConversation] = useState<{ id: string; seq: number } | null>(null);
  // Platforms whose ShopManager shops say that replies are only recorded: both in its shadow week,
  // TikTok alone while ShopManager is read-only (Shopee then sends by itself).
  const [shopManagerDryRun, setShopManagerDryRun] = useState<readonly Platform[]>([]);
  useEffect(() => {
    void api.shopManager.status().then((s) => setShopManagerDryRun(s.readOnly ? ['tiktok'] : s.enabled && s.dryRun ? ['shopee', 'tiktok'] : []));
  }, [api]);
  /** Which orders Đơn hàng starts with: those asked for from Tổng quan, or all of them from the rail. */
  const [ordersStart, setOrdersStart] = useState<{ filter: OrdersStart; shopId?: string; order?: { shopId: string; orderId: string }; seq: number }>({ filter: '', seq: 0 });
  /** The part of Tổng quan that is open. */
  const [part, setPart] = useState<Part>('today');
  const [stockStart, setStockStart] = useState<{ section: StockSection; seq: number }>({ section: 'goods', seq: 0 });
  /** The part Thu chi opens at, when a link asked for one. */
  const [moneyStart, setMoneyStart] = useState<{ section: MoneySection; seq: number }>({ section: 'costs', seq: 0 });
  /** The order Theo dõi đơn opens on, when a notification was about one. */
  const [trackStart, setTrackStart] = useState<{ order: OpenedOrder | null; seq: number }>({ order: null, seq: 0 });
  /** The part of Đánh giá a link asked for. */
  const [careStart, setCareStart] = useState<{ section: CareSection; seq: number }>({ section: 'ratings', seq: 0 });
  /** The section Cài đặt opens at, when a link asked for one. */
  const [settingsStart, setSettingsStart] = useState<{ section: string; seq: number } | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const navState = useNavState(activeShopId);
  const escalations = useEscalations();
  const updateReady = useUpdate()?.phase.kind === 'available';
  const unreadItems = useInbox('unread').items;
  // The same number as the list's own heading: unanswered buyers and drafts to approve.
  const inboxCounts = useInboxCounts();
  const waiting = inboxCounts.needs_reply + inboxCounts.waiting_owner;
  const reviewSummary = useReviewSummary();
  const unread: Record<string, number> = {};
  for (const it of unreadItems) unread[it.shopId] = (unread[it.shopId] ?? 0) + it.unreadCount;

  // The shop's Seller Center is a native view laid over this area; keep main informed of its bounds.
  useEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    const report = () => {
      const r = el.getBoundingClientRect();
      api.layout.setContentBounds({ x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) });
    };
    report();
    const ro = new ResizeObserver(report);
    ro.observe(el);
    window.addEventListener('resize', report);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', report);
    };
  }, [api]);

  // A removed shop that was open falls back to the empty state. Driven by the event, not by the
  // list, because a freshly added shop can be opened before the list has refreshed.
  useEffect(
    () =>
      api.onEvent((e) => {
        if (e.type === 'shop.removed') setActiveShopId((cur) => (cur === e.shopId ? null : cur));
      }),
    [api],
  );

  /** What a click on a notification shows. Kept in a ref: the listener below outlives every render. */
  const openAlert = useRef<(target: AlertTarget) => void>(() => {});
  useEffect(
    () =>
      api.onEvent((e) => {
        if (e.type === 'alert.open') openAlert.current(e.target);
      }),
    [api],
  );

  const openShop = (id: string) => {
    // The store has no website: its orders are its page.
    if (everyShop.some((s) => s.id === id && !isOnline(s))) return openStore(id);
    setActiveShopId(id);
    setTab(null);
  };
  const openTab = (t: TabId) => {
    setTab(t);
    setActiveShopId(null);
    setSettingsStart(null);
    if (t === 'orders') setOrdersStart((cur) => (cur.filter === '' && !cur.shopId && !cur.order ? cur : { filter: '', seq: cur.seq + 1 }));
    if (t === 'overview') setPart('today');
    if (t === 'reviews') setCareStart((cur) => (cur.section === 'ratings' ? cur : { section: 'ratings', seq: cur.seq + 1 }));
  };
  const openSettings = (section: string) => {
    openTab('settings');
    setSettingsStart((cur) => ({ section, seq: (cur?.seq ?? 0) + 1 }));
  };
  const openUpdate = () => openSettings('settings-update');
  const openOrders = (filter: OrdersStart) => {
    openTab('orders');
    setOrdersStart((cur) => ({ filter, seq: cur.seq + 1 }));
  };
  const openStore = (shopId: string) => {
    openTab('orders');
    setOrdersStart((cur) => ({ filter: '', shopId, seq: cur.seq + 1 }));
  };
  const openPart = (p: Part) => {
    openTab('overview');
    setPart(p);
    if (p === 'track') setTrackStart((cur) => (cur.order === null ? cur : { order: null, seq: cur.seq + 1 }));
    if (p === 'money') setMoneyStart((cur) => (cur.section === 'costs' ? cur : { section: 'costs', seq: cur.seq + 1 }));
  };
  const openStock = (section: StockSection) => {
    openPart('stock');
    setStockStart((cur) => ({ section, seq: cur.seq + 1 }));
  };
  const openMoney = (section: MoneySection) => {
    openPart('money');
    setMoneyStart((cur) => ({ section, seq: cur.seq + 1 }));
  };
  const openCare = (section: CareSection) => {
    openTab('reviews');
    setCareStart((cur) => ({ section, seq: cur.seq + 1 }));
  };
  const openConversationInInbox = (id: string) => {
    setOpenConversation((cur) => ({ id, seq: (cur?.seq ?? 0) + 1 }));
    openTab('inbox');
  };
  openAlert.current = (target) => {
    switch (target.to) {
      case 'conversation':
        return openConversationInInbox(target.conversationId);
      case 'order':
        openTab('orders');
        return setOrdersStart((cur) => ({ filter: '', order: target, seq: cur.seq + 1 }));
      case 'return':
        openPart('track');
        return setTrackStart((cur) => ({ order: { shopId: target.shopId, platformOrderId: target.orderId }, seq: cur.seq + 1 }));
      case 'shop':
        return openShop(target.shopId);
      case 'settings':
        return openSettings(target.section);
      case 'approvals':
        return openTab('approvals');
      case 'waiting':
        return openCare('replies');
      case 'inbox':
        return openTab('inbox');
      case 'orders':
        return openOrders('unusual');
      case 'returns':
        return openPart('track');
      case 'stock':
        return openStock('listings');
      case 'today':
        return openTab('overview');
    }
  };
  // Native views draw above HTML: hide the shop while any overlay is open.
  const overlayStore = useOverlayStore();
  const overlayOpen = useOverlayOpen();
  useEffect(() => {
    void api.shops.show(overlayOpen ? null : activeShopId);
  }, [overlayOpen, activeShopId, api]);

  useHotkeys({
    'mod+k': (e) => {
      if (!paletteOpen && overlayStore.isOpen()) return;
      e.preventDefault();
      setPaletteOpen((v) => !v);
    },
    ...Object.fromEntries(
      [...TAB_IDS.map((id) => [tabKey(id), () => openTab(id)] as const), ...PARTS.flatMap((p) => (PART_KEYS[p] ? [[PART_KEYS[p], () => openPart(p)] as const] : []))].map(([key, open]) => [
        `mod+${key}`,
        (e: KeyboardEvent) => {
          if (overlayStore.isOpen()) return;
          e.preventDefault();
          open();
        },
      ]),
    ),
  });

  return (
    <div className="flex h-screen overflow-hidden bg-table text-ink">
      <Rail
        shops={shops}
        activeTab={tab}
        activeShopId={activeShopId}
        badges={{ inbox: waiting, approvals: escalations.items.length, reviews: ratingFigures(reviewSummary?.counts ?? []).lowUnanswered }}
        unread={unread}
        onSelectTab={openTab}
        onSelectShop={openShop}
        onAddShop={() => setAdding(true)}
        onOpenPalette={() => setPaletteOpen(true)}
        updateReady={updateReady}
        onOpenUpdate={openUpdate}
        onOpenFeedback={() => setFeedbackOpen(true)}
      />
      {/* A shop's own page is a native view with square corners, so the tray gives it square ones at the bottom. */}
      <div className={`tray my-2.5 mr-2.5 flex min-w-0 flex-1 flex-col overflow-hidden ${activeShopId ? 'rounded-t-[26px] rounded-b-[4px]' : 'rounded-[26px]'}`}>
        {activeShopId && <BrowserToolbar state={navState} onCommand={(cmd) => api.browser.navigate(activeShopId, cmd)} overlay={<ToastStrip />} />}
        {activeShopId && <ShopStatusBanner shop={shops.find((s) => s.id === activeShopId)} shopManagerDryRun={shopManagerDryRun} />}
        <div ref={contentRef} className="relative flex-1 overflow-auto">
          {tab === 'settings' && <SettingsView shops={shops} onSetStage={(id, stage) => api.shops.setStage(id, stage)} onRemove={setRemoving} startAt={settingsStart} />}
          {firstRun && (tab === 'overview' || tab === 'inbox' || (tab === null && !activeShopId)) && <WelcomeView onAddShop={() => setAdding(true)} />}
          {tab === 'overview' && loaded && !firstRun && <BusinessNav part={part} onPart={openPart} />}
          {tab === 'overview' && part === 'today' && loaded && !firstRun && <OverviewView shops={everyShop} onOpenTab={openTab} onOpenOrders={openOrders} onOpenShop={openShop} onOpenMoney={openMoney} onOpenStock={openStock} onOpenCare={openCare} onOpenTracking={() => openPart('track')} onOpenConversation={openConversationInInbox} onOpenSettings={openSettings} />}
          {tab === 'inbox' && loaded && !firstRun && (
            <InboxView
              shopManagerDryRun={shopManagerDryRun}
              onOpenShop={openShop}
              key={openConversation?.seq ?? 0}
              shops={shops}
              openConversationId={openConversation?.id ?? null}
            />
          )}
          {tab === 'orders' && <OrdersView key={ordersStart.seq} initialFilter={ordersStart.filter} initialShopId={ordersStart.shopId} initialOrder={ordersStart.order} shops={everyShop} onOpenConversation={openConversationInInbox} onOpenShop={openShop} />}
          {tab === 'reviews' && loaded && <ReviewsView key={`care-${careStart.seq}`} startAt={careStart.section} shops={shops} onOpenShop={openShop} onOpenConversation={openConversationInInbox} />}
          {tab === 'overview' && part === 'stock' && loaded && !firstRun && <StockView key={`stock-${stockStart.seq}`} startAt={stockStart.section} shops={everyShop} onOpenShop={openShop} />}
          {tab === 'overview' && part === 'purchases' && loaded && !firstRun && <PurchasesView onOpenStock={() => openStock('goods')} />}
          {tab === 'overview' && part === 'wholesale' && loaded && !firstRun && <WholesaleView onOpenStock={() => openStock('goods')} />}
          {tab === 'overview' && part === 'track' && loaded && !firstRun && <TrackView key={`track-${trackStart.seq}`} startAt={trackStart.order} shops={everyShop} onOpenShop={openShop} />}
          {tab === 'overview' && part === 'money' && loaded && !firstRun && <MoneyView key={moneyStart.seq} startAt={moneyStart.section} shops={everyShop} />}
          {tab === 'approvals' && <ApprovalsView items={escalations.items} onChanged={escalations.refresh} onOpenConversation={openConversationInInbox} />}
          {tab === 'history' && <HistoryView shops={shops} onOpenConversation={openConversationInInbox} />}
          {tab === 'handbooks' && <HandbooksView shops={shops} />}
          {tab === 'activity' && <ActivityView shops={everyShop} />}
          {tab === null && !activeShopId && loaded && !firstRun && <EmptyState text={vi.pickShop} />}
        </div>
      </div>
      {adding && <AddShopDialog add={api.shops.add} onAdded={(s) => openShop(s.id)} onClose={() => setAdding(false)} />}
      <FeedbackDialog open={feedbackOpen} page={tab ?? shops.find((s) => s.id === activeShopId)?.platform ?? null} onClose={() => setFeedbackOpen(false)} />
      <DownloadToast />
      <UpdateToast />
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        shops={shops}
        onSelectTab={openTab}
        onSelectPart={openPart}
        onSelectShop={openShop}
        onSelectConversation={openConversationInInbox}
      />
      {removing && <RemoveShopDialog shop={removing} onConfirm={(deleteData) => api.shops.remove(removing.id, deleteData)} onClose={() => setRemoving(null)} />}
    </div>
  );
}

import type { Shop } from '../../core/domain';
import { vi } from '../i18n/vi';
import { MAIN_TABS, MORE_TABS, PageNav, type TabId } from './PageNav';
import { PauseToggle } from './PauseToggle';
import { ShopList } from './ShopList';
import { Kbd } from './ui/Kbd';
import { ToastSlot } from './ui/Toast';

interface Props {
  shops: Shop[];
  activeTab: TabId | null;
  activeShopId: string | null;
  badges: Partial<Record<TabId, number>>;
  /** Unread buyer messages per shop id. */
  unread: Record<string, number>;
  onSelectTab: (t: TabId) => void;
  onSelectShop: (id: string) => void;
  onAddShop: () => void;
  onOpenPalette: () => void;
}

/**
 * The one place to go anywhere: pages, shops, and the pause switch. A shop's native view never covers
 * it, so it looks and works the same whatever is open. Only the shop list scrolls.
 */
export function Rail({ shops, activeTab, activeShopId, badges, unread, onSelectTab, onSelectShop, onAddShop, onOpenPalette }: Props) {
  return (
    <div data-testid="shop-rail" className="flex w-[232px] shrink-0 flex-col overflow-hidden bg-ink pt-4 pb-3 pl-3 text-rail-text">
      <div className="flex shrink-0 items-center justify-between pr-3 pl-1.5">
        <span className="font-display text-[22px] font-bold tracking-tight text-paper">{vi.appName}</span>
        <button
          type="button"
          data-testid="open-command-palette"
          onClick={onOpenPalette}
          aria-label={vi.palette.trigger}
          className="inline-flex h-9 items-center gap-1.5 rounded-[9px] px-2 text-rail-muted transition-colors duration-[var(--dur-fast)] hover:bg-ink-soft hover:text-paper"
        >
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <Kbd dark>⌘K</Kbd>
        </button>
      </div>

      <div className="mt-3 shrink-0">
        <PageNav label={vi.tabsLabel} tabs={MAIN_TABS} active={activeTab} onSelect={onSelectTab} badges={badges} />
      </div>

      <div className="mt-4 flex shrink-0 items-center justify-between pr-3 pl-3">
        <h2 className="text-[13px] font-semibold text-rail-muted">{vi.rail.shops(shops.length)}</h2>
        <button
          type="button"
          data-testid="add-shop"
          onClick={onAddShop}
          aria-label={vi.addShop.open}
          className="min-h-8 rounded-lg px-2 text-[13px] font-semibold text-rail-text transition-colors duration-[var(--dur-fast)] hover:bg-ink-soft hover:text-paper"
        >
          {vi.addShop.openShort}
        </button>
      </div>
      <div className="mt-1 min-h-0 flex-1 overflow-y-auto">
        <ShopList shops={shops} activeShopId={activeShopId} onSelect={onSelectShop} unread={unread} />
      </div>

      <ToastSlot />

      <div className="mt-2 shrink-0 border-t border-ink-soft pt-2">
        <PageNav label={vi.moreTabsLabel} tabs={MORE_TABS} active={activeTab} onSelect={onSelectTab} compact />
      </div>
      <div className="mt-2 shrink-0 pr-3">
        <PauseToggle />
      </div>
    </div>
  );
}

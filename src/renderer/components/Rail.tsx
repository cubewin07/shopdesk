import type { Shop } from '../../core/domain';
import { vi } from '../i18n/vi';
import { APP_TABS, CLAUDE_TABS, MAIN_TABS, PageNav, type TabId } from './PageNav';
import { PauseToggle } from './PauseToggle';
import { RAIL_ROW, RailGroup, RailIcon, railRowTone } from './rail-row';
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
  /** A newer ShopDesk is ready to install. */
  updateReady: boolean;
  onOpenUpdate: () => void;
  onOpenFeedback: () => void;
}

// speech bubble with a plus; arrow down into a tray
const FEEDBACK_ICON = 'M4 5h16v11H11l-5 4v-4H4zM12 8v5M9.5 10.5h5';
const UPDATE_ICON = 'M12 4v11M7.5 10.5 12 15l4.5-4.5M4 19.5h16';

/**
 * The one place to go anywhere: pages, shops, and the pause switch. A shop's native view never covers
 * it, so it looks and works the same whatever is open. Only the shop list scrolls.
 */
export function Rail({ shops, activeTab, activeShopId, badges, unread, onSelectTab, onSelectShop, onAddShop, onOpenPalette, updateReady, onOpenUpdate, onOpenFeedback }: Props) {
  return (
    <div data-testid="shop-rail" className="flex w-[232px] shrink-0 flex-col overflow-hidden px-3 pt-4 pb-3">
      <div className="flex shrink-0 items-center justify-between pl-3">
        <span className="font-display text-[27px] leading-none font-bold tracking-tight text-cobalt">{vi.appName}</span>
        <button
          type="button"
          data-testid="open-command-palette"
          onClick={onOpenPalette}
          aria-label={vi.palette.trigger}
          className="inline-flex h-9 items-center gap-1.5 rounded-full px-2 text-quiet transition-colors duration-[var(--dur-fast)] hover:bg-table-deep hover:text-cobalt"
        >
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <Kbd>⌘K</Kbd>
        </button>
      </div>

      <div className="mt-3 shrink-0">
        <PageNav label={vi.tabsLabel} tabs={MAIN_TABS} active={activeTab} onSelect={onSelectTab} badges={badges} />
      </div>

      <div className="mt-2 flex shrink-0 items-center justify-between border-t border-table-deep pt-1.5 pr-1 pl-3">
        <h2 className="text-[12.5px] font-semibold text-muted">{vi.rail.shops(shops.length)}</h2>
        <button
          type="button"
          data-testid="add-shop"
          onClick={onAddShop}
          aria-label={vi.addShop.open}
          className="min-h-8 rounded-full px-2.5 text-[13.5px] font-semibold text-cobalt transition-colors duration-[var(--dur-fast)] hover:bg-table-deep"
        >
          {vi.addShop.openShort}
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <ShopList shops={shops} activeShopId={activeShopId} onSelect={onSelectShop} unread={unread} />
      </div>

      <ToastSlot />

      <RailGroup label={vi.rail.claude}>
        <PageNav label={vi.rail.claude} tabs={CLAUDE_TABS} active={activeTab} onSelect={onSelectTab} />
        <div className="mt-1">
          <PauseToggle />
        </div>
      </RailGroup>

      <RailGroup label={vi.rail.app}>
        <PageNav label={vi.rail.app} tabs={APP_TABS} active={activeTab} onSelect={onSelectTab} />
        <button type="button" data-testid="open-feedback" onClick={onOpenFeedback} className={`mt-0.5 ${RAIL_ROW} ${railRowTone(false)}`}>
          <RailIcon path={FEEDBACK_ICON} />
          {vi.feedback.open}
        </button>
        {updateReady && (
          <button
            type="button"
            data-testid="rail-update"
            onClick={onOpenUpdate}
            className={`mt-0.5 ${RAIL_ROW} border-transparent font-semibold text-cobalt hover:bg-table-deep`}
          >
            <RailIcon path={UPDATE_ICON} />
            {vi.update.railLink}
          </button>
        )}
      </RailGroup>
    </div>
  );
}

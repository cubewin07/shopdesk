import { useEffect, useState } from 'react';
import type { Shop } from '../../core/domain';
import { vi } from '../i18n/vi';
import { MAIN_TABS, MORE_TABS, PageNav, SETTINGS_TABS, type TabId } from './PageNav';
import { PauseToggle } from './PauseToggle';
import { RAIL_ROW, RailIcon, railRowTone } from './rail-row';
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

// three dots, speech bubble with a plus, arrow down into a tray
const MORE_ICON = 'M5.7 12a.7.7 0 1 1-1.4 0 .7.7 0 0 1 1.4 0zM12.7 12a.7.7 0 1 1-1.4 0 .7.7 0 0 1 1.4 0zM19.7 12a.7.7 0 1 1-1.4 0 .7.7 0 0 1 1.4 0z';
const FEEDBACK_ICON = 'M4 5h16v11H11l-5 4v-4H4zM12 8v5M9.5 10.5h5';
const UPDATE_ICON = 'M12 4v11M7.5 10.5 12 15l4.5-4.5M4 19.5h16';

/**
 * The one place to go anywhere: pages, shops, and the pause switch. A shop's native view never covers
 * it, so it looks and works the same whatever is open. Only the shop list scrolls.
 */
export function Rail({ shops, activeTab, activeShopId, badges, unread, onSelectTab, onSelectShop, onAddShop, onOpenPalette, updateReady, onOpenUpdate, onOpenFeedback }: Props) {
  // Folded until asked for, or while one of its pages is open (⌘5–⌘7 and ⌘K open them too).
  const onMorePage = activeTab !== null && MORE_TABS.includes(activeTab);
  const [moreOpen, setMoreOpen] = useState(onMorePage);
  useEffect(() => setMoreOpen(onMorePage), [onMorePage]);

  return (
    <div data-testid="shop-rail" className="flex w-[232px] shrink-0 flex-col overflow-hidden px-3 pt-4 pb-3 [@media(max-height:760px)]:pt-2">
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

      <div className="mt-5 shrink-0 [@media(max-height:760px)]:mt-2">
        <PageNav label={vi.tabsLabel} tabs={MAIN_TABS} active={activeTab} onSelect={onSelectTab} badges={badges} />
      </div>

      <div className="mt-5 flex shrink-0 items-center justify-between pr-1 pl-3 [@media(max-height:760px)]:mt-2">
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
      <div className="mt-1 min-h-0 flex-1 overflow-y-auto">
        <ShopList shops={shops} activeShopId={activeShopId} onSelect={onSelectShop} unread={unread} />
      </div>

      <ToastSlot />

      <div data-testid="rail-bottom" className="mt-3 flex shrink-0 flex-col gap-1 border-t border-table-deep pt-3 [@media(max-height:760px)]:mt-2 [@media(max-height:760px)]:gap-0.5 [@media(max-height:760px)]:pt-2">
        <button
          type="button"
          data-testid="rail-more"
          aria-expanded={moreOpen}
          aria-controls={moreOpen ? 'rail-more-items' : undefined}
          onClick={() => setMoreOpen((v) => !v)}
          /* Closed on one of its own pages, it takes that page's mark. */
          className={`${RAIL_ROW} ${railRowTone(onMorePage && !moreOpen)}`}
        >
          <RailIcon path={MORE_ICON} />
          <span className="min-w-0 flex-1 truncate">{vi.rail.more}</span>
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={`mr-1 shrink-0 text-muted ${moreOpen ? 'rotate-180' : ''}`}>
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
        {moreOpen && (
          <div id="rail-more-items" className="flex flex-col gap-1 pl-3 [@media(max-height:760px)]:gap-0.5">
            <PageNav label={vi.rail.more} tabs={MORE_TABS} active={activeTab} onSelect={onSelectTab} />
            <button type="button" data-testid="open-feedback" onClick={onOpenFeedback} className={`${RAIL_ROW} ${railRowTone(false)}`}>
              <RailIcon path={FEEDBACK_ICON} />
              {vi.feedback.open}
            </button>
          </div>
        )}
        <PageNav label={vi.tabs.settings} tabs={SETTINGS_TABS} active={activeTab} onSelect={onSelectTab} />
        {updateReady && (
          <button type="button" data-testid="rail-update" onClick={onOpenUpdate} className={`${RAIL_ROW} border-transparent font-semibold text-cobalt hover:bg-table-deep`}>
            <RailIcon path={UPDATE_ICON} />
            {vi.update.railLink}
          </button>
        )}
        <div className="mt-2 [@media(max-height:760px)]:mt-1">
          <PauseToggle />
        </div>
      </div>
    </div>
  );
}

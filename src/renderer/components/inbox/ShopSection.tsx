import type { ReactNode } from 'react';
import type { Shop } from '../../../core/domain';
import { vi } from '../../i18n/vi';
import { PlatformBadge } from '../PlatformBadge';
import { displayStatus } from '../shop-display';

interface Props {
  shop: Shop;
  /** Buyers waiting for the shop: unanswered, or with a draft to approve. */
  waiting: number;
  total: number;
  open: boolean;
  onToggle: () => void;
  onOpenShop?: (shopId: string) => void;
  children: ReactNode;
}

/** One shop's chats under a heading that stays in view while they scroll, and folds them away. */
export function ShopSection({ shop, waiting, total, open, onToggle, onOpenShop, children }: Props) {
  const t = vi.inbox.shops;
  const shown = displayStatus(shop);
  const listId = `inbox-shop-chats-${shop.id}`;
  return (
    <li className="flex flex-col">
      <h3 className="sticky top-0 z-10 bg-sheet py-0.5">
        <button
          type="button"
          data-testid={`inbox-shop-${shop.displayName}`}
          aria-expanded={open}
          aria-controls={listId}
          onClick={onToggle}
          className="flex min-h-9 w-full min-w-0 items-center gap-2 rounded-full bg-paper px-2.5 text-left transition-colors duration-[var(--dur-fast)] hover:bg-line-soft"
        >
          <PlatformBadge platform={shop.platform} size="xs" />
          <span className="min-w-0 flex-1 truncate text-[13.5px] font-bold text-cobalt">{shop.displayName}</span>
          {waiting > 0 && <span className="pill shrink-0 bg-turmeric-tint text-turmeric">{t.waiting(waiting)}</span>}
          <span aria-label={t.total(total)} className="shrink-0 text-xs font-semibold text-muted tabular-nums">
            {total}
          </span>
          <svg
            aria-hidden="true"
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`shrink-0 text-muted transition-transform duration-[var(--dur-fast)] ${open ? '' : '-rotate-90'}`}
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
      </h3>
      {open && (
        <div id={listId}>
          {shown !== 'active' && (
            <p data-testid={`inbox-shop-note-${shop.displayName}`} className="px-3 pt-1 pb-1.5 text-[13px] text-muted">
              {t.note[shown]}{' '}
              {onOpenShop && (
                <button type="button" onClick={() => onOpenShop(shop.id)} className="font-semibold text-cobalt hover:underline">
                  {t.openShop}
                </button>
              )}
            </p>
          )}
          {children}
        </div>
      )}
    </li>
  );
}

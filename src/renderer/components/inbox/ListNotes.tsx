import { shopProblem, type Shop } from '../../../core/domain';
import { shopProblemText } from '../../../shared/labels.vi';
import { vi } from '../../i18n/vi';
import { displayStatus, shopLabel, type DisplayStatus } from '../shop-display';

/** Shops whose chats may be missing from the list, and why: a missing shop is never a riddle. */
export function ListNotes({ shops, allShops, statuses, onOpenShop }: { shops: Shop[]; allShops: Shop[]; statuses: readonly DisplayStatus[]; onOpenShop?: (shopId: string) => void }) {
  const t = vi.inbox.shops;
  return shops.map((shop) => {
    const status = displayStatus(shop);
    if (status === 'active' || !statuses.includes(status)) return null;
    const problem = shopProblem(shop);
    const text = problem && shopProblemText(problem, shop.platform);
    const urgent = text !== null;
    return (
      <p key={shop.id} data-testid={`inbox-shop-note-${shop.displayName}`} className={`py-2 text-note ${urgent ? 'bg-turmeric-tint px-6 text-turmeric' : 'px-3 text-muted'}`}>
        <span className="font-semibold">{shopLabel(shop, allShops)}</span>: {text ? `${text.short}. ${text.body}` : t.note[status as Exclude<typeof status, 'needs_login' | 'degraded'>]}{' '}
        {onOpenShop && (
          <button type="button" onClick={() => onOpenShop(shop.id)} className="font-semibold text-cobalt hover:underline">
            {t.openShop}
          </button>
        )}
      </p>
    );
  });
}

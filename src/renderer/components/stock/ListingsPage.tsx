import { useState } from 'react';
import type { Shop } from '../../../core/domain';
import type { ListingToChange } from '../../../core/stock/listings';
import type { StockPage } from '../../../core/stock/stock-page';
import { vi } from '../../i18n/vi';
import { formatCount, vnDate, vnTime } from '../overview/format';
import { PlatformBadge } from '../PlatformBadge';
import { More, numeric, PAGE, td, th } from './parts';

const t = vi.stock.listings;

/** Kho → Cần sửa trên sàn: ShopDesk can't write to the shops, so it says exactly what to change there. */
export function ListingsPage({ page, shops, onOpenShop, onLink }: { page: StockPage; shops: Shop[]; onOpenShop: (id: string) => void; onLink: () => void }) {
  const [shown, setShown] = useState(PAGE);
  const [failed, setFailed] = useState(false);
  const shopOf = (id: string) => shops.find((s) => s.id === id);
  const names = (ids: string[]) => ids.flatMap((id) => shopOf(id)?.displayName ?? []).join(', ');
  const unread = names(page.unread.filter((id) => !page.blind.includes(id)));
  const blind = names(page.blind);
  const compared = page.unlinked.length === 0 && page.blind.length === 0;
  const done = async (l: ListingToChange) => {
    try {
      await window.shopdesk.stock.checked({ shopId: l.shopId, name: l.name, variant: l.variant }, l.sellable > 0);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  };
  return (
    <div data-testid="stock-listings" className="flex flex-col gap-5">
      <div className="flex max-w-[76ch] flex-col gap-1">
        <p>{t.intro}</p>
        {unread && <p className="text-note text-muted">{t.unread(unread)}</p>}
      </div>
      {!compared && (
        <div data-testid="listings-unlinked" className="flex max-w-[76ch] flex-col gap-1 font-semibold text-turmeric">
          {page.unlinked.length > 0 && (
            <p>
              {t.unlinked(formatCount(page.unlinked.length))}{' '}
              <button type="button" className="underline underline-offset-4" onClick={onLink}>
                {t.link}
              </button>
            </p>
          )}
          {blind && <p>{t.blind(blind)}</p>}
        </div>
      )}
      {failed && (
        <p role="alert" className="font-semibold text-lacquer">
          {vi.stock.failed}
        </p>
      )}
      {page.toChange.length === 0 ? (
        <p className={`border-y border-line py-3.5 font-semibold ${compared ? 'text-jade' : 'text-muted'}`}>{compared ? t.none : t.noneLinked}</p>
      ) : (
        <table className="w-full table-fixed border-collapse">
          <thead>
            <tr className="border-b border-line text-left">
              <th className={th}>{t.columns.listing}</th>
              <th className={`${th} w-[132px] ${numeric}`}>{t.columns.listed}</th>
              <th className={`${th} w-[112px] ${numeric}`}>{t.columns.should}</th>
              <th className={`${th} w-[236px]`}>
                <span className="sr-only">{t.columns.action}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {page.toChange.slice(0, shown).map((l) => {
              const shop = shopOf(l.shopId);
              return (
                <tr key={`${l.shopId}|${l.platformProductId}|${l.name}|${l.variant}`} data-testid="listing-to-change" className="border-b border-line">
                  <td className={td}>
                    <span className="flex items-center gap-3">
                      {shop && <PlatformBadge platform={shop.platform} />}
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate font-semibold" title={l.name}>
                          {l.name}
                          {l.variant && <span className="font-normal text-muted">, {l.variant}</span>}
                        </span>
                        <span className="truncate text-note text-muted">{shop?.displayName}</span>
                      </span>
                    </span>
                  </td>
                  <td className={`${td} ${numeric}`}>
                    {l.listed === null ? <span className="text-note text-muted">{t.unknown}</span> : formatCount(l.listed)}
                    {l.listed !== null && l.readAt && <span className="block text-note text-muted">{t.readAt(`${vnDate(l.readAt)} ${vnTime(l.readAt)}`)}</span>}
                  </td>
                  <td className={`${td} ${numeric} text-xl font-semibold ${l.why === 'oversell' ? 'text-lacquer' : 'text-jade'}`}>{formatCount(l.sellable)}</td>
                  <td className={`${td} text-right`}>
                    <span className="inline-flex gap-2">
                      {l.listed === null && (
                        <button type="button" className="btn-secondary min-h-9 px-4 text-sm" aria-label={t.doneOf(l.name)} onClick={() => void done(l)}>
                          {t.done}
                        </button>
                      )}
                      <button type="button" className="btn-secondary min-h-9 px-4 text-sm" aria-label={t.openOf(l.name)} onClick={() => onOpenShop(l.shopId)}>
                        {t.open}
                      </button>
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <More left={page.toChange.length - shown} onMore={() => setShown((n) => n + PAGE)} />
    </div>
  );
}

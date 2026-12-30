import { useState } from 'react';
import type { Shop } from '../../../core/domain';
import type { ListingToChange } from '../../../core/stock/listings';
import type { StockPage, StockRow } from '../../../core/stock/stock-page';
import { vi } from '../../i18n/vi';
import { formatCount, vnDate } from '../overview/format';
import { PlatformBadge } from '../PlatformBadge';
import { More, numeric, PAGE, td, th } from './parts';

const t = vi.stock.listings;
const DAY_MS = 86_400_000;

/** Kho → Cần sửa trên sàn: ShopDesk can't write to the shops, so it says exactly what to change there. */
export function ListingsPage({ page, shops, onOpenShop, onLink }: { page: StockPage; shops: Shop[]; onOpenShop: (id: string) => void; onLink: () => void }) {
  const [shown, setShown] = useState(PAGE);
  const [failed, setFailed] = useState(false);
  const [now] = useState(Date.now);
  const shopOf = (id: string) => shops.find((s) => s.id === id);
  const names = (ids: string[]) => ids.flatMap((id) => shopOf(id)?.displayName ?? []).join(', ');
  const unread = names(page.unread.filter((id) => !page.blind.includes(id)));
  const blind = names(page.blind);
  const compared = page.unlinked.length === 0 && page.blind.length === 0;
  // One number to write in several shops is one job. The first of each keeps its place: the scarcest stay on top.
  const groups = [...Map.groupBy(page.toChange, (l) => l.goodsId)];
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
              <th className={th}>{t.columns.goods}</th>
              <th className={`${th} w-[84px] ${numeric}`}>{t.columns.should}</th>
              <th className={`${th} w-[38%] pl-8`}>{t.columns.listing}</th>
              <th className={`${th} w-[84px] ${numeric}`}>{t.columns.listed}</th>
              <th className={`${th} ${page.toChange.some((l) => l.listed === null) ? 'w-[204px]' : 'w-[112px]'}`}>
                <span className="sr-only">{t.columns.action}</span>
              </th>
            </tr>
          </thead>
          {groups.slice(0, shown).map(([goodsId, listings]) => (
            <tbody key={goodsId} data-testid="goods-to-change" className="border-b border-line">
              {listings.map((l, i) => {
                const shop = shopOf(l.shopId);
                const what = l.variant ? `${l.name}, ${l.variant}` : l.name;
                return (
                  <tr key={`${l.shopId}|${l.platformProductId}|${l.name}|${l.variant}`} data-testid="listing-to-change">
                    {i === 0 && (
                      <>
                        <th scope="rowgroup" rowSpan={listings.length} className="py-3.5 pr-3 text-left align-top font-semibold">
                          <Goods row={page.rows.find((r) => r.id === goodsId)} />
                        </th>
                        <td rowSpan={listings.length} className={`px-3 py-3 align-top font-display text-[23px] leading-tight font-bold ${numeric} ${l.sellable > 0 ? 'text-jade' : 'text-lacquer'}`}>
                          {formatCount(l.sellable)}
                        </td>
                      </>
                    )}
                    <td className="py-2.5 pr-3 pl-8">
                      <span className="flex items-center gap-3">
                        {shop && <PlatformBadge platform={shop.platform} />}
                        <span className="flex min-w-0 flex-col">
                          <span className="truncate">{shop?.displayName}</span>
                          <span className="line-clamp-2 text-note text-muted" title={what}>
                            {what}
                          </span>
                        </span>
                      </span>
                    </td>
                    <td className={`${td} ${numeric}`}>
                      {l.listed === null ? <span className="text-note text-muted">{t.unknown}</span> : formatCount(l.listed)}
                      {/* Only an old reading is worth a word: the shop may have been corrected since. */}
                      {l.listed !== null && now - Date.parse(l.readAt) > DAY_MS && <span className="block text-note text-turmeric">{t.readOn(vnDate(l.readAt))}</span>}
                    </td>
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
          ))}
        </table>
      )}
      <More left={groups.length - shown} onMore={() => setShown((n) => n + PAGE)} />
    </div>
  );
}

const Goods = ({ row }: { row: StockRow | undefined }) => (
  <>
    <span className="line-clamp-3" title={row?.name}>
      {row?.name}
    </span>
    <span className="block text-note font-normal text-muted">{row?.sku}</span>
  </>
);

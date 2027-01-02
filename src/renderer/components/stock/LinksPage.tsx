import { useMemo, useState } from 'react';
import type { Shop } from '../../../core/domain';
import type { StockPage } from '../../../core/stock/stock-page';
import { lacksSize, suggester, type ToPlace } from '../../../core/stock/suggest';
import type { OrderOutcome, OrderToCheck } from '../../../core/stock/types';
import { normalizeVi } from '../../text/normalize';
import { vi } from '../../i18n/vi';
import { formatCount, formatPct, vnDate } from '../overview/format';
import { List } from '../overview/List';
import { PlatformBadge } from '../PlatformBadge';
import { shopLabel } from '../shop-display';
import { ListingRow } from './ListingRow';
import { MatchDialog } from './MatchDialog';
import { More, PAGE } from './parts';

const t = vi.stock.links;
const DAY_MS = 86_400_000;
/** While what the platforms show is still what the old stock app wrote there. Later an equal number is a coincidence. */
const SAME_NUMBERS_DAYS = 3;
type Listing = ToPlace & { shopId: string; variant: string };

/** Kho → Liên kết: what was sold and took nothing from stock, because nothing says which goods it is. */
export function LinksPage({ page, shops }: { page: StockPage; shops: Shop[] }) {
  const [now] = useState(Date.now);
  const [shown, setShown] = useState(PAGE);
  const [shownUnlinked, setShownUnlinked] = useState(PAGE);
  const [query, setQuery] = useState('');
  const [failed, setFailed] = useState(false);
  const [matching, setMatching] = useState(false);
  const justOpened = page.openedAt !== null && now - Date.parse(page.openedAt) < SAME_NUMBERS_DAYS * DAY_MS;
  const suggest = useMemo(() => suggester(page.rows), [page.rows]);
  const shopOf = (id: string) => shops.find((s) => s.id === id);
  const act = async (fn: () => Promise<void>) => {
    try {
      await fn();
      setFailed(false);
    } catch {
      setFailed(true);
    }
  };
  const link = (u: Listing, goodsId: string | null) => act(() => window.shopdesk.stock.link({ shopId: u.shopId, name: u.name, variant: u.variant }, goodsId));
  const decide = (o: OrderToCheck, outcome: OrderOutcome) => act(() => window.shopdesk.stock.decide(o.shopId, o.platformOrderId, outcome));
  const row = (u: Listing, detail: string, testId: string) => (
    <ListingRow key={`${u.shopId}|${u.name}|${u.variant}`} testId={testId} listing={u} shop={shopOf(u.shopId)} detail={[u.sku && `SKU ${u.sku}`, detail, lacksSize(u) && t.noSize].filter(Boolean).join(' · ')} guesses={suggest.likely(u)} rows={page.rows} onLink={(goodsId) => void link(u, goodsId)} />
  );
  const words = normalizeVi(query.trim()).split(/\s+/).filter(Boolean);
  const unlinked = page.unlinked.filter((u) => words.every((w) => normalizeVi(`${u.name} ${u.variant} ${u.sku ?? ''}`).includes(w)));
  const nothing = page.unknown.length === 0 && page.unlinked.length === 0 && page.toCheck.length === 0;
  return (
    <div data-testid="stock-links" className="flex flex-col gap-9">
      {failed && (
        <p role="alert" className="font-semibold text-lacquer">
          {vi.stock.failed}
        </p>
      )}
      {justOpened && page.unlinked.length > 0 && (
        <div className="flex items-center justify-between gap-x-8 rounded-[14px] bg-cobalt-tint px-5 py-4">
          <p className="max-w-[76ch]">{vi.stock.match.offer}</p>
          <button type="button" data-testid="match-find" className="btn-primary shrink-0" onClick={() => setMatching(true)}>
            {vi.stock.match.find}
          </button>
        </div>
      )}
      {nothing && <p className="border-y border-line py-3.5 font-semibold text-jade">{t.allKnown}</p>}
      <LinkedShares page={page} shops={shops} />
      {page.unknown.length > 0 && (
        <div className="flex flex-col gap-3">
          <List title={t.unknown(formatCount(page.unknown.length))} note={t.intro} empty={null}>
            {page.unknown.slice(0, shown).map((u) => row(u, t.sold(formatCount(u.quantity), formatCount(u.orders)), 'unknown-listing'))}
          </List>
          <More left={page.unknown.length - shown} onMore={() => setShown((n) => n + PAGE)} />
        </div>
      )}
      {page.unnamed > 0 && (
        <p data-testid="unnamed-pieces" className="-mt-4 max-w-[76ch] text-note text-muted">
          {t.unnamed(formatCount(page.unnamed))}
        </p>
      )}
      {page.toCheck.length > 0 && (
        <List title={t.toCheck(formatCount(page.toCheck.length))} note={t.toCheckWhy} empty={null}>
          {page.toCheck.map((o) => (
            <li key={`${o.shopId}|${o.platformOrderId}`} data-testid="order-to-check" className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line py-3">
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="font-semibold">#{o.platformOrderId}</span>
                <span className="text-note text-muted">
                  {[shopOf(o.shopId)?.displayName, vnDate(o.createdAt), o.items.map((i) => `${formatCount(i.quantity)} × ${page.rows.find((r) => r.id === i.goodsId)?.name ?? ''}`).join(', ')].filter(Boolean).join(' · ')}
                </span>
              </span>
              <button type="button" className="btn-secondary min-h-9 px-4 text-sm" onClick={() => void decide(o, 'left')}>
                {t.left}
              </button>
              <button type="button" className="btn-secondary min-h-9 px-4 text-sm" onClick={() => void decide(o, 'stayed')}>
                {t.stayed}
              </button>
            </li>
          ))}
        </List>
      )}
      {page.unlinked.length > 0 && (
        <div className="flex flex-col gap-3">
          <List
            title={t.unlinked(formatCount(page.unlinked.length))}
            note={t.unlinkedWhy}
            aside={
              <input
                type="search"
                aria-label={t.search}
                placeholder={t.search}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setShownUnlinked(PAGE);
                }}
                className="field w-[280px] max-w-full"
              />
            }
            empty={unlinked.length === 0 ? t.notFound(query.trim()) : null}
          >
            {unlinked.slice(0, shownUnlinked).map((u) => row(u, [u.sold > 0 ? t.soldLately(formatCount(u.sold)) : u.soldInAll > 0 && t.soldInAll(formatCount(u.soldInAll)), t.listed(formatCount(u.listed))].filter(Boolean).join(' · '), 'unlinked-listing'))}
          </List>
          <More left={unlinked.length - shownUnlinked} onMore={() => setShownUnlinked((n) => n + PAGE)} />
        </div>
      )}
      {matching && <MatchDialog unlinked={page.unlinked} suggest={suggest} shops={shops} onClose={() => setMatching(false)} />}
    </div>
  );
}

/** How far each shop is. Nothing to say once all of them are done. */
function LinkedShares({ page, shops }: { page: StockPage; shops: Shop[] }) {
  if (page.linked.every((l) => l.onSale !== null && l.linked === l.onSale && l.soldUnlinked === 0)) return null;
  return (
    <List title={t.byShop} note={t.byShopWhy} empty={null}>
      {page.linked.map((l) => {
        const shop = shops.find((s) => s.id === l.shopId);
        if (!shop) return null;
        const share = l.onSale ? l.linked / l.onSale : 0;
        return (
          <li key={l.shopId} data-testid="linked-share" className="flex min-h-12 flex-wrap items-center gap-x-4 gap-y-1 border-b border-line py-2.5">
            <PlatformBadge platform={shop.platform} size="sm" />
            <span className="w-[200px] shrink-0 truncate font-semibold">{shopLabel(shop, shops)}</span>
            {l.onSale ? (
              <>
                <span aria-hidden="true" className="h-2 w-[200px] shrink-0 overflow-hidden rounded-full bg-cobalt-tint">
                  <span className="block h-full rounded-full bg-cobalt" style={{ width: `${share * 100}%` }} />
                </span>
                <span className="tabular-nums">
                  {t.share(formatCount(l.linked), formatCount(l.onSale))} <span className="text-note text-muted">({formatPct(share)})</span>
                </span>
              </>
            ) : (
              <span className="text-note text-muted">{l.onSale === null ? t.shareUnread(formatCount(l.linked)) : t.nothingOnSale}</span>
            )}
            {l.soldUnlinked > 0 && <span className="ml-auto text-note font-semibold text-lacquer">{t.soldUnlinked(formatCount(l.soldUnlinked))}</span>}
          </li>
        );
      })}
    </List>
  );
}

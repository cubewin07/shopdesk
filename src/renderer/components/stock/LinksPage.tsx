import { useMemo, useState } from 'react';
import type { Shop } from '../../../core/domain';
import type { StockPage } from '../../../core/stock/stock-page';
import { lacksSize, suggester, type ToPlace } from '../../../core/stock/suggest';
import type { OrderOutcome, OrderToCheck } from '../../../core/stock/types';
import { normalizeVi } from '../../text/normalize';
import { vi } from '../../i18n/vi';
import { formatCount, vnDate } from '../overview/format';
import { List } from '../overview/List';
import { PlatformBadge } from '../PlatformBadge';
import { GoodsFinder } from './GoodsFinder';
import { MatchDialog } from './MatchDialog';
import { More, PAGE } from './parts';

const t = vi.stock.links;
const DAY_MS = 86_400_000;
/** While what the platforms show is still what the old stock app wrote there. Later an equal number is a coincidence. */
const SAME_NUMBERS_DAYS = 3;
/** What sources call the only variant of a product: it says nothing. */
const NO_VARIANT = /^(mặc định|default)$/i;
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
  const ask = (u: Listing, detail: string, testId: string) => {
    const shop = shopOf(u.shopId);
    // Only suggestions: similar names are never linked by themselves.
    const guesses = suggest.likely(u);
    const variant = NO_VARIANT.test(u.variant) ? '' : u.variant;
    const name = variant ? `${u.name}, ${variant}` : u.name;
    return (
      <li key={`${u.shopId}|${u.name}|${u.variant}`} data-testid={testId} className="grid grid-cols-[minmax(0,3fr)_minmax(240px,2fr)_auto] items-start gap-4 border-b border-line py-3">
        <span className="flex min-w-0 items-center gap-3">
          {shop && <PlatformBadge platform={shop.platform} />}
          <span className="flex min-w-0 flex-col">
            <span className="line-clamp-2 font-semibold" title={name}>
              {u.name}
              {variant && <span className="font-normal text-muted">, {variant}</span>}
            </span>
            <span className="text-note text-muted">{[shop?.displayName, u.sku && `SKU ${u.sku}`, detail, lacksSize(u) && t.noSize].filter(Boolean).join(' · ')}</span>
          </span>
        </span>
        <span className="flex min-w-0 flex-col gap-1">
          <GoodsFinder rows={page.rows} label={t.pickFor(name)} hideLabel onPick={(g) => void link(u, g.id)} />
          {guesses.length > 0 && <span className="text-note text-muted">{t.guesses}</span>}
          {guesses.map((g) => (
            <button key={g.id} type="button" title={g.name} aria-label={t.guess(name, g.name)} onClick={() => void link(u, g.id)} className="flex min-w-0 items-baseline gap-2 text-left text-note">
              <span className="line-clamp-2 min-w-0 font-semibold text-cobalt underline decoration-control underline-offset-4">
                {g.sku} · {g.name}
              </span>
              <span className="shrink-0 text-muted">{t.stockLeft(formatCount(g.sellable))}</span>
            </button>
          ))}
        </span>
        <button type="button" aria-label={t.ignoreOf(name)} title={t.ignoreHint} onClick={() => void link(u, null)} className="min-h-10 text-note font-semibold text-muted hover:text-ink">
          {t.ignore}
        </button>
      </li>
    );
  };
  const words = normalizeVi(query.trim()).split(/\s+/).filter(Boolean);
  const unlinked = page.unlinked.filter((u) => words.every((w) => normalizeVi(`${u.name} ${u.variant} ${u.sku ?? ''}`).includes(w)));
  return (
    <div data-testid="stock-links" className="flex flex-col gap-8">
      {failed && (
        <p role="alert" className="font-semibold text-lacquer">
          {vi.stock.failed}
        </p>
      )}
      <div className="flex flex-col gap-3">
        <p className="max-w-[76ch]">{t.intro}</p>
        <List title={t.unknown(formatCount(page.unknown.length))} empty={page.unknown.length === 0 ? t.allKnown : null}>
          {page.unknown.slice(0, shown).map((u) => ask(u, t.sold(formatCount(u.quantity), formatCount(u.orders)), 'unknown-listing'))}
        </List>
        {page.unnamed > 0 && (
          <p data-testid="unnamed-pieces" className="max-w-[76ch] text-note text-muted">
            {t.unnamed(formatCount(page.unnamed))}
          </p>
        )}
        <More left={page.unknown.length - shown} onMore={() => setShown((n) => n + PAGE)} />
      </div>
      {page.unlinked.length > 0 && (
        <div className="flex flex-col gap-3">
          <List title={t.unlinked(formatCount(page.unlinked.length))} empty={null}>
            <li className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-line py-3">
              <input
                type="search"
                aria-label={t.search}
                placeholder={t.search}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setShownUnlinked(PAGE);
                }}
                className="field w-[300px] max-w-full"
              />
              <span className="min-w-0 flex-1 text-note text-muted">{t.unlinkedWhy}</span>
            </li>
            {justOpened && (
              <li className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-line py-3">
                <span className="min-w-0 flex-1">{vi.stock.match.offer}</span>
                <button type="button" data-testid="match-find" className="btn-primary min-h-10" onClick={() => setMatching(true)}>
                  {vi.stock.match.find}
                </button>
              </li>
            )}
            {unlinked.slice(0, shownUnlinked).map((u) => ask(u, [u.sold > 0 ? t.soldLately(formatCount(u.sold)) : u.soldInAll > 0 && t.soldInAll(formatCount(u.soldInAll)), t.listed(formatCount(u.listed))].filter(Boolean).join(' · '), 'unlinked-listing'))}
          </List>
          <More left={unlinked.length - shownUnlinked} onMore={() => setShownUnlinked((n) => n + PAGE)} />
        </div>
      )}
      {matching && <MatchDialog unlinked={page.unlinked} suggest={suggest} shops={shops} onClose={() => setMatching(false)} />}
      {page.toCheck.length > 0 && (
        <div className="flex flex-col gap-3">
          <List title={t.toCheck(formatCount(page.toCheck.length))} empty={null}>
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
          <p className="max-w-[76ch] text-note text-muted">{t.toCheckWhy}</p>
        </div>
      )}
    </div>
  );
}

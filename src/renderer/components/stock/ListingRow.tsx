import { useState } from 'react';
import type { Shop } from '../../../core/domain';
import type { StockRow } from '../../../core/stock/stock-page';
import { vi } from '../../i18n/vi';
import { formatCount } from '../overview/format';
import { PlatformBadge } from '../PlatformBadge';
import { GoodsFinder } from './GoodsFinder';
import { variantOf } from './parts';

const t = vi.stock.links;

/** One listing that no goods are linked to, with the likeliest beside it. Everything else waits behind "Chọn mã khác". */
export function ListingRow({ listing: l, shop, detail, guesses, rows, testId, onLink }: { listing: { name: string; variant: string }; shop: Shop | undefined; detail: string; guesses: readonly StockRow[]; rows: readonly StockRow[]; testId: string; onLink: (goodsId: string | null) => void }) {
  const [choosing, setChoosing] = useState(false);
  const variant = variantOf(l.variant);
  const name = variant ? `${l.name}, ${variant}` : l.name;
  const [best, ...others] = guesses;
  const goods = (g: StockRow) => (
    <>
      <span className="line-clamp-2 [overflow-wrap:anywhere]" title={g.name}>
        {g.name}
      </span>
      <span className="block text-note text-muted">{`${g.sku}, ${t.stockLeft(formatCount(g.sellable))}`}</span>
    </>
  );
  const linkTo = (g: StockRow) => (
    <button type="button" aria-label={t.guess(name, g.name)} onClick={() => onLink(g.id)} className="btn-secondary min-h-9 shrink-0 px-4 text-sm">
      {t.link}
    </button>
  );
  return (
    <li data-testid={testId} className="grid grid-cols-2 items-center gap-x-8 gap-y-3 border-b border-line py-3">
      <span className="flex min-w-0 items-center gap-3">
        {shop && <PlatformBadge platform={shop.platform} />}
        <span className="flex min-w-0 flex-col">
          <span className="line-clamp-2 font-semibold" title={name}>
            {l.name}
            {variant && <span className="font-normal text-muted">, {variant}</span>}
          </span>
          <span className="text-note text-muted">{[shop?.displayName, detail].filter(Boolean).join(' · ')}</span>
        </span>
      </span>
      <span className="flex min-w-0 items-center gap-3">
        <span className="min-w-0 flex-1">{best ? goods(best) : <span className="text-muted">{t.noGuess}</span>}</span>
        <button type="button" aria-expanded={choosing} aria-label={t.forListing(best ? t.other : t.choose, name)} onClick={() => setChoosing((c) => !c)} className={best ? 'min-h-9 shrink-0 px-1 text-note font-semibold text-muted hover:text-cobalt' : 'btn-secondary min-h-9 shrink-0 px-4 text-sm'}>
          {best ? t.other : t.choose}
        </button>
        {best && linkTo(best)}
      </span>
      {choosing && (
        <div className="col-start-2 flex min-w-0 flex-col gap-2.5 pb-1">
          <GoodsFinder rows={rows} label={t.pickFor(name)} hideLabel autoFocus onPick={(g) => onLink(g.id)} />
          {others.map((g) => (
            <span key={g.id} className="flex min-w-0 items-center gap-3">
              <span className="min-w-0 flex-1">{goods(g)}</span>
              {linkTo(g)}
            </span>
          ))}
          <button type="button" aria-label={t.ignoreOf(name)} onClick={() => onLink(null)} className="min-h-8 self-start text-note font-semibold text-muted underline decoration-control underline-offset-4 hover:text-ink">
            {t.ignore}
          </button>
        </div>
      )}
    </li>
  );
}

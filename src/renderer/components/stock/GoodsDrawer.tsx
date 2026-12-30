import { useEffect, useState, type FormEvent } from 'react';
import type { Shop } from '../../../core/domain';
import type { StockPage, StockRow } from '../../../core/stock/stock-page';
import type { Move } from '../../../core/stock/types';
import type { ListingRef } from '../../../shared/stock';
import { vi } from '../../i18n/vi';
import { formatCount, formatVnd, vnDate, vnTime } from '../overview/format';
import { Drawer } from '../ui/Drawer';
import { GoodsDialog } from './GoodsDialog';
import { Figure, readCount } from './parts';

const t = vi.stock.drawer;

/** One SKU: its figures, a recount, its price lists, the listings that are it, and every change of its stock. */
export function GoodsDrawer({ row, page, shops, onClose }: { row: StockRow; page: StockPage; shops: Shop[]; onClose: () => void }) {
  const [moves, setMoves] = useState<Move[]>([]);
  const [listings, setListings] = useState<ListingRef[]>([]);
  const [editing, setEditing] = useState(false);
  const shopName = (id: string | null) => shops.find((s) => s.id === id)?.displayName ?? '';
  useEffect(() => {
    void window.shopdesk.stock.history(row.id).then(setMoves);
    void window.shopdesk.stock.links(row.id).then(setListings);
    // Read again whenever the page brings new figures.
  }, [row]);
  const named = page.priceLists.flatMap((l) => (row.prices[l.id] ? [{ name: l.name, price: row.prices[l.id]! }] : []));
  return (
    <Drawer open onClose={onClose} title={row.name} description={[row.sku, row.barcode && row.barcode !== row.sku && t.barcode(row.barcode), !row.active && t.inactive].filter(Boolean).join(' · ')} width={560} testId="goods-drawer">
      <div className="flex flex-col gap-7 pb-4">
        <dl className="grid grid-cols-4 gap-4">
          <Figure label={t.onHand}>{formatCount(row.onHand)}</Figure>
          <Figure label={t.held}>{formatCount(row.held)}</Figure>
          <Figure label={t.sellable} tone={row.sellable <= 0 ? 'text-lacquer' : row.low ? 'text-turmeric' : ''}>
            {formatCount(row.sellable)}
          </Figure>
          <Figure label={t.sold}>{formatCount(row.sold)}</Figure>
        </dl>
        {row.parts.length === 0 ? (
          <CountForm row={row} />
        ) : (
          <section className="flex flex-col gap-2">
            <h3 className="section-title text-xl">{t.madeOf}</h3>
            <ul className="border-t border-line">
              {row.parts.map((p) => {
                const part = page.rows.find((r) => r.id === p.goodsId);
                return (
                  <li key={p.goodsId} className="flex min-h-10 items-center justify-between gap-4 border-b border-line py-1.5">
                    <span className="min-w-0 truncate">{part?.name}</span>
                    <span className="shrink-0 text-note text-muted tabular-nums">{t.part(formatCount(p.quantity), formatCount(part?.sellable ?? 0))}</span>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-4">
            <h3 className="section-title text-xl">{t.about}</h3>
            <button type="button" className="btn-secondary min-h-9 px-4 text-sm" onClick={() => setEditing(true)}>
              {t.edit}
            </button>
          </div>
          <dl className="grid grid-cols-[1fr_auto] border-t border-line [&>*]:border-b [&>*]:border-line [&>*]:py-2">
            <dt className="text-muted">{t.minStock}</dt>
            <dd className="text-right tabular-nums">{row.minStock === null ? t.noMinStock : formatCount(row.minStock)}</dd>
            {named.map((p) => (
              <div key={p.name} className="contents [&>*]:border-b [&>*]:border-line [&>*]:py-2">
                <dt className="text-muted">{p.name}</dt>
                <dd className="text-right tabular-nums">{formatVnd(p.price)}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section className="flex flex-col gap-2">
          <h3 className="section-title text-xl">{t.listings(formatCount(listings.length))}</h3>
          {listings.length === 0 ? (
            <p className="text-muted">{t.noListings}</p>
          ) : (
            <ul className="border-t border-line">
              {listings.map((l) => (
                <li key={`${l.shopId}|${l.name}|${l.variant}`} className="flex items-center justify-between gap-4 border-b border-line py-2">
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate" title={l.name}>
                      {l.name}
                      {l.variant && <span className="text-muted">, {l.variant}</span>}
                    </span>
                    <span className="text-note text-muted">{shopName(l.shopId)}</span>
                  </span>
                  <button type="button" aria-label={t.unlinkOf(l.name)} onClick={() => void window.shopdesk.stock.unlink(l)} className="min-h-9 shrink-0 text-note font-semibold text-muted hover:text-lacquer">
                    {t.unlink}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        {row.parts.length === 0 && (
          <section className="flex flex-col gap-2">
            <h3 className="section-title text-xl">{t.history}</h3>
            {moves.length === 0 ? (
              <p className="text-muted">{t.noHistory}</p>
            ) : (
              <ul className="border-t border-line" data-testid="stock-history">
                {moves.map((m) => (
                  <li key={m.id} className="grid grid-cols-[96px_1fr_auto_56px] items-baseline gap-3 border-b border-line py-2">
                    <span className="text-note text-muted tabular-nums">{`${vnDate(m.at)} ${vnTime(m.at)}`}</span>
                    <span className="min-w-0 [overflow-wrap:anywhere]">
                      {t.kinds[m.kind]}
                      {(m.ref || m.note) && <span className="text-note text-muted"> {[shopName(m.shopId), m.ref && m.kind !== 'count' ? m.ref : '', m.note].filter(Boolean).join(' · ')}</span>}
                    </span>
                    <span className={`text-right font-semibold tabular-nums ${m.quantity < 0 ? 'text-lacquer' : 'text-jade'}`}>{`${m.quantity > 0 ? '+' : '−'}${formatCount(Math.abs(m.quantity))}`}</span>
                    <span className="text-right text-muted tabular-nums">{formatCount(m.after)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
      {editing && <GoodsDialog page={page} goods={row} onClose={() => setEditing(false)} />}
    </Drawer>
  );
}

function CountForm({ row }: { row: StockRow }) {
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [said, setSaid] = useState<{ bad: boolean; words: string } | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    const n = readCount(text);
    if (n === null) return setSaid({ bad: true, words: vi.stock.badCount });
    try {
      const by = await window.shopdesk.stock.count(row.id, n, note);
      setSaid({ bad: false, words: by === 0 ? t.same : t.counted(`${by > 0 ? '+' : '−'}${formatCount(Math.abs(by))}`) });
      setText('');
      setNote('');
    } catch {
      setSaid({ bad: true, words: vi.stock.failed });
    }
  }
  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-2">
      <h3 className="section-title text-xl">{t.recount}</h3>
      <div className="grid grid-cols-[120px_1fr_auto] items-end gap-3">
        <label className="flex flex-col gap-1.5">
          <span className="label-sm">{t.countNow}</span>
          <input type="text" inputMode="numeric" value={text} onChange={(e) => (setText(e.target.value), setSaid(null))} aria-invalid={said?.bad} className="field w-full text-right font-semibold tabular-nums" />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="label-sm">{t.why}</span>
          <input type="text" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t.whyExample} className="field w-full" />
        </label>
        <button type="submit" className="btn-primary">
          {t.save}
        </button>
      </div>
      {said && (
        <p role={said.bad ? 'alert' : 'status'} className={`text-note font-semibold ${said.bad ? 'text-lacquer' : 'text-jade'}`}>
          {said.words}
        </p>
      )}
    </form>
  );
}

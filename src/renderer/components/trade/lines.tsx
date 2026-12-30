import { useRef, useState } from 'react';
import type { StockRow } from '../../../core/stock/stock-page';
import { vi } from '../../i18n/vi';
import { AmountField } from '../money/AmountField';
import { readAmount } from '../money/amount';
import { formatCount, formatVnd } from '../overview/format';
import { GoodsFinder } from '../stock/GoodsFinder';
import { readCount, th } from '../stock/parts';

const t = vi.trade.lines;

export interface Line {
  key: string;
  name: string;
  sku: string;
  quantity: string;
  price: string;
  /** The owner typed this price, so another price list doesn't change it. */
  typed: boolean;
}
type Wrong = Record<string, { quantity?: string; price?: string }>;

/** What an amount means that may be left empty. Null: it can't be read. */
export const amountOr0 = (text: string): number | null => {
  if (text.trim() === '') return 0;
  const read = readAmount(text);
  return 'amount' in read ? read.amount : null;
};
export const linesTotal = (lines: readonly Line[]): number => lines.reduce((n, l) => n + (readCount(l.quantity) ?? 0) * (amountOr0(l.price) ?? 0), 0);

/** What is wrong with each line; empty when all can be saved. */
export const wrongLines = (lines: readonly Line[]): Wrong =>
  Object.fromEntries(
    lines.flatMap((l) => {
      const price = readAmount(l.price);
      const bad = { ...(!readCount(l.quantity) && { quantity: t.badQuantity }), ...('error' in price && { price: price.error }) };
      return Object.keys(bad).length > 0 ? [[l.key, bad]] : [];
    }),
  );

/** Goods with how many and at what price, scanned or typed. A code scanned twice is two of them. */
export function LinesEditor({ rows, lines, wrong, empty, priceLabel, priceOf, onLines }: { rows: readonly StockRow[]; lines: Line[]; wrong: Wrong; empty: string | null; priceLabel: string; priceOf: (g: StockRow) => number | null; onLines: (change: (all: Line[]) => Line[]) => void }) {
  const finder = useRef<HTMLInputElement>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const patch = (key: string, over: Partial<Line>) => onLines((all) => all.map((l) => (l.key === key ? { ...l, ...over } : l)));
  const pick = (g: StockRow) => {
    const same = lines.find((l) => l.key === g.id);
    if (same) return patch(g.id, { quantity: String((readCount(same.quantity) ?? 0) + 1) });
    const price = priceOf(g);
    setFresh(price === null ? g.id : null);
    onLines((all) => [...all, { key: g.id, name: g.name, sku: g.sku, quantity: '1', price: price === null ? '' : formatCount(price), typed: false }]);
  };
  return (
    <div className="flex flex-col gap-4">
      <GoodsFinder rows={rows} inputRef={finder} label={t.add} onPick={pick} />
      {lines.length === 0 ? (
        <p role={empty ? 'alert' : undefined} className={`border-t border-line pt-3 ${empty ? 'font-semibold text-lacquer' : 'text-muted'}`}>
          {empty ?? t.none}
        </p>
      ) : (
        <table className="w-full table-fixed border-collapse">
          <thead>
            <tr>
              <th scope="col" className={`${th} text-left`}>{t.goods}</th>
              <th scope="col" className={`${th} w-[84px] text-right`}>{t.quantity}</th>
              <th scope="col" className={`${th} w-[142px] text-right`}>{priceLabel}</th>
              <th scope="col" className={`${th} w-[116px] text-right`}>{t.sum}</th>
              <td className="w-10" />
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => {
              const bad = wrong[l.key];
              return (
                <tr key={l.key} data-testid="trade-line" className="align-top">
                  <th scope="row" className="border-t border-line py-2.5 text-left font-semibold [overflow-wrap:anywhere]">
                    {l.name}
                    <span className="block text-note font-normal text-muted">{l.sku}</span>
                  </th>
                  <td className="border-t border-line py-2 pl-3">
                    <input
                      type="text"
                      inputMode="numeric"
                      aria-label={t.quantityOf(l.name)}
                      aria-invalid={bad?.quantity !== undefined}
                      value={l.quantity}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => patch(l.key, { quantity: e.target.value })}
                      className={`field w-full text-right font-semibold tabular-nums ${bad?.quantity ? 'border-lacquer' : ''}`}
                    />
                    {bad?.quantity && <p role="alert" className="mt-1 text-note font-semibold text-lacquer">{bad.quantity}</p>}
                  </td>
                  <td className="border-t border-line py-2 pl-3">
                    <AmountField label={t.priceOf(l.name)} hideLabel autoFocus={fresh === l.key} value={l.price} onFocus={(e) => e.target.select()} onValue={(price) => patch(l.key, { price, typed: true })} error={bad?.price ?? null} placeholder="95k" />
                  </td>
                  <td className="border-t border-line py-3.5 pl-3 text-right font-semibold whitespace-nowrap tabular-nums">{formatVnd(linesTotal([l]))}</td>
                  <td className="border-t border-line py-2 text-right">
                    <button type="button" aria-label={t.removeOf(l.name)} title={t.removeOf(l.name)} onClick={() => (onLines((all) => all.filter((x) => x.key !== l.key)), finder.current?.focus())} className="inline-flex h-10 w-8 items-center justify-center rounded-md text-muted hover:text-lacquer">
                      <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="h-3.5 w-3.5">
                        <path d="m3.5 3.5 9 9m0-9-9 9" />
                      </svg>
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

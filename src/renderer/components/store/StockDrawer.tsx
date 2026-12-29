import { useCallback, useEffect, useState } from 'react';
import type { StoreGoods } from '../../../core/store-sales/types';
import { vi } from '../../i18n/vi';
import { Drawer } from '../ui/Drawer';
import { GoodsPicker } from './GoodsPicker';
import { asItem, goodsName } from './goods';

const t = vi.store.count;
const keyOf = (g: StoreGoods): string => `${g.name}|${g.variant}`;

/** What the store has on its shelves, counted by hand and kept apart from the online shops' stock. */
export function StockDrawer({ onClose }: { onClose: () => void }) {
  const [stock, setStock] = useState<StoreGoods[] | null>(null);
  /** Picked, but without a count yet. */
  const [fresh, setFresh] = useState<StoreGoods[]>([]);
  const read = useCallback(() => window.shopdesk.store.stock().then(setStock), []);
  useEffect(() => void read(), [read]);

  const counted = new Set(stock?.map(keyOf));
  const waiting = fresh.filter((g) => !counted.has(keyOf(g)));
  const count = async (g: StoreGoods, n: number | null) => {
    await window.shopdesk.store.count({ ...asItem(g), stock: n });
    if (n === null) setFresh((all) => all.filter((x) => keyOf(x) !== keyOf(g)));
    await read();
  };
  return (
    <Drawer open onClose={onClose} title={t.title} description={t.description} width={480} testId="store-stock">
      <div className="flex min-h-[320px] flex-col gap-5">
        <GoodsPicker
          label={t.add}
          onPick={(g) => {
            if (counted.has(keyOf(g)) || waiting.some((w) => keyOf(w) === keyOf(g))) return document.getElementById(`stock-${keyOf(g)}`)?.focus();
            setFresh((all) => [g, ...all]);
          }}
        />
        {stock &&
          (stock.length + waiting.length === 0 ? (
            <p className="border-y border-line py-3 text-muted">{t.empty}</p>
          ) : (
            <ul className="border-t border-line">
              {waiting.map((g) => (
                <StockRow key={keyOf(g)} goods={g} fresh onCount={(n) => count(g, n)} onStop={() => setFresh((all) => all.filter((x) => x !== g))} />
              ))}
              {stock.map((g) => (
                <StockRow key={keyOf(g)} goods={g} onCount={(n) => count(g, n)} onStop={() => count(g, null)} />
              ))}
            </ul>
          ))}
      </div>
    </Drawer>
  );
}

function StockRow({ goods, fresh = false, onCount, onStop }: { goods: StoreGoods; fresh?: boolean; onCount: (n: number) => Promise<void>; onStop: () => void }) {
  const [text, setText] = useState(fresh ? '' : String(goods.stock));
  const [state, setState] = useState<'saved' | 'bad' | 'failed' | null>(null);
  // A sale recorded meanwhile moves the count. Not in an effect: its first run could wipe what was just typed.
  const [shown, setShown] = useState(goods.stock);
  if (shown !== goods.stock) {
    setShown(goods.stock);
    if (!fresh) setText(String(goods.stock));
  }
  const name = goodsName(goods);

  async function save() {
    if (text.trim() === (fresh ? '' : String(goods.stock))) return;
    if (!/^\d{1,7}$/.test(text.trim())) return setState('bad');
    try {
      await onCount(Number(text));
      setState('saved');
    } catch {
      setState('failed');
    }
  }
  const below = state === null && !fresh && (goods.stock ?? 0) < 0;
  const words = state === 'saved' ? t.saved : state === 'bad' ? t.bad : state === 'failed' ? vi.store.failed : below ? t.below : null;
  return (
    <li data-testid="stock-row" className="grid grid-cols-[1fr_88px_auto] items-center gap-x-3 border-b border-line py-2.5">
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <strong className="font-semibold">{goods.name}</strong>
        {goods.variant && <span className="text-muted"> {goods.variant}</span>}
      </span>
      <input
        id={`stock-${keyOf(goods)}`}
        ref={(el) => {
          if (el && fresh && !el.dataset.met) {
            el.dataset.met = '1';
            el.focus();
          }
        }}
        type="text"
        inputMode="numeric"
        aria-label={t.stockOf(name)}
        aria-invalid={state === 'bad'}
        value={text}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          setText(e.target.value);
          setState(null);
        }}
        onBlur={() => void save()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void save();
        }}
        className={`field w-full text-right font-semibold tabular-nums ${state === 'bad' ? 'border-lacquer' : ''}`}
      />
      <button type="button" aria-label={t.stopOf(name)} onClick={onStop} className="min-h-10 text-note font-semibold text-muted hover:text-lacquer">
        {t.stop}
      </button>
      {words && (
        <span role={state === 'saved' ? 'status' : 'alert'} className={`col-span-3 mt-1 text-right text-note font-semibold ${state === 'saved' ? 'text-jade' : 'text-lacquer'}`}>
          {words}
        </span>
      )}
    </li>
  );
}

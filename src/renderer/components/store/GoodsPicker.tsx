import { useEffect, useId, useRef, useState, type KeyboardEvent, type Ref } from 'react';
import type { StoreGoods } from '../../../core/store-sales/types';
import { vi } from '../../i18n/vi';
import { formatCount, formatVnd } from '../overview/format';
import { goodsName } from './goods';

const t = vi.store.picker;
const typedGoods = (name: string): StoreGoods => ({ name, variant: '', sku: null, price: null, stock: null });

/**
 * Finds something to sell by any of its words, or by a scanned SKU (a scanner types it and presses Enter).
 * What isn't known can be added under the name typed. The focus stays here for the next one.
 */
export function GoodsPicker({ label = t.label, inputRef, onPick }: { label?: string; inputRef?: Ref<HTMLInputElement>; onPick: (g: StoreGoods) => void }) {
  const id = useId();
  const [text, setText] = useState('');
  const [found, setFound] = useState<{ query: string; goods: StoreGoods[] }>({ query: '', goods: [] });
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const latest = useRef('');
  const query = text.trim();

  useEffect(() => {
    latest.current = query;
    void window.shopdesk.store.goods(query).then((goods) => {
      if (latest.current !== query) return;
      setFound({ query, goods });
      setAt(0);
    });
  }, [query]);

  const known = found.goods.some((g) => goodsName(g).toLocaleLowerCase('vi') === query.toLocaleLowerCase('vi'));
  const options = query && !known ? [...found.goods, typedGoods(query)] : found.goods;
  const shown = open && options.length > 0;
  const pick = (g: StoreGoods) => {
    onPick(g);
    setText('');
    setOpen(false);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!shown) return setOpen(true);
      setAt((i) => (i + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length);
    } else if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      if (!query && !shown) return;
      // A scanner is faster than the list: ask for exactly what it typed.
      if (found.query === query) return pick(options[at] ?? typedGoods(query));
      const asked = query;
      void window.shopdesk.store.goods(asked).then((goods) => {
        if (latest.current === asked) pick(goods[0] ?? typedGoods(asked));
      });
    } else if (e.key === 'Escape' && shown) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    }
  };

  return (
    <div className="relative flex flex-col gap-1.5">
      <label htmlFor={id} className="label-sm">
        {label}
      </label>
      <input
        ref={inputRef}
        id={id}
        type="text"
        role="combobox"
        aria-expanded={shown}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={shown ? `${id}-${at}` : undefined}
        autoComplete="off"
        spellCheck={false}
        data-autofocus=""
        placeholder={t.placeholder}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
        }}
        onClick={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        className="field"
      />
      {shown && (
        <ul id={`${id}-list`} role="listbox" aria-label={label} className="absolute inset-x-0 top-full z-10 mt-1 max-h-[264px] overflow-y-auto rounded-[14px] border border-line bg-sheet p-1.5 shadow-pop">
          {options.map((g, i) => (
            <li
              key={`${g.name}|${g.variant}`}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === at}
              // Keeps the focus in the field.
              onMouseDown={(e) => e.preventDefault()}
              onMouseMove={() => setAt(i)}
              onClick={() => pick(g)}
              className={`flex min-h-10 cursor-pointer items-center justify-between gap-4 rounded-[10px] px-3 py-1.5 ${i === at ? 'bg-cobalt-tint' : ''}`}
            >
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {query && i === found.goods.length ? t.add(g.name) : g.name}
                {g.variant && <span className="text-muted"> {g.variant}</span>}
              </span>
              <span className="shrink-0 text-right text-note text-muted tabular-nums">
                {query && i === found.goods.length ? t.own : [g.stock !== null && t.left(formatCount(g.stock)), g.price !== null && formatVnd(g.price)].filter(Boolean).join(', ')}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

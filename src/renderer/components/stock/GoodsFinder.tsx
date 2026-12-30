import { useId, useRef, useState, type KeyboardEvent, type Ref } from 'react';
import type { StockRow } from '../../../core/stock/stock-page';
import { vi } from '../../i18n/vi';
import { normalizeVi } from '../../text/normalize';
import { formatCount } from '../overview/format';

const t = vi.stock.finder;
const SHOWN = 8;
const textOf = (r: StockRow) => normalizeVi(`${r.name} ${r.sku} ${r.barcode ?? ''}`);

/** The goods whose code was scanned, or those that have all the words. */
export function findGoods(rows: readonly StockRow[], query: string, limit = SHOWN): StockRow[] {
  const typed = normalizeVi(query.trim());
  if (!typed) return [];
  const scanned = rows.filter((r) => normalizeVi(r.sku) === typed || (r.barcode && normalizeVi(r.barcode) === typed));
  if (scanned.length > 0) return scanned.slice(0, limit);
  const words = typed.split(/\s+/);
  return rows.filter((r) => words.every((w) => textOf(r).includes(w))).slice(0, limit);
}

/** Finds goods by words, SKU or barcode: a scanner types the code and presses Enter. The focus stays here for the next one. */
export function GoodsFinder({ rows, label = t.label, hideLabel = false, autoFocus = false, inputRef, onPick }: { rows: readonly StockRow[]; label?: string; hideLabel?: boolean; autoFocus?: boolean; inputRef?: Ref<HTMLInputElement>; onPick: (g: StockRow) => void }) {
  const id = useId();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const [missed, setMissed] = useState<string | null>(null);
  const found = findGoods(rows, text);
  const shown = open && found.length > 0;
  const list = useRef<HTMLUListElement>(null);

  const pick = (g: StockRow) => {
    onPick(g);
    setText('');
    setOpen(false);
    setAt(0);
    setMissed(null);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!shown) return setOpen(true);
      setAt((i) => (i + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length);
    } else if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      e.stopPropagation();
      const g = found[at] ?? found[0];
      if (g) pick(g);
      else if (text.trim()) {
        // A scanner goes on typing: the next code must not end up behind this one.
        setMissed(text.trim());
        setText('');
      }
    } else if (e.key === 'Escape' && shown) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    }
  };
  return (
    <div className="relative flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'label-sm'}>
        {label}
      </label>
      <input
        ref={inputRef}
        id={id}
        autoFocus={autoFocus}
        type="text"
        role="combobox"
        aria-expanded={shown}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={shown ? `${id}-${at}` : undefined}
        autoComplete="off"
        spellCheck={false}
        placeholder={t.placeholder}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setAt(0);
          setOpen(true);
          setMissed(null);
        }}
        onClick={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        className="field"
      />
      {missed && (
        <p role="alert" className="text-note font-semibold text-lacquer">
          {t.missed(missed)}
        </p>
      )}
      {shown && (
        <ul ref={list} id={`${id}-list`} role="listbox" aria-label={label} className="absolute inset-x-0 top-full z-10 mt-1 max-h-[264px] overflow-y-auto rounded-[14px] border border-line bg-sheet p-1.5 shadow-pop">
          {found.map((g, i) => (
            <li
              key={g.id}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === at}
              onMouseDown={(e) => e.preventDefault()}
              onMouseMove={() => setAt(i)}
              onClick={() => pick(g)}
              className={`flex min-h-10 cursor-pointer items-center justify-between gap-4 rounded-[10px] px-3 py-1.5 ${i === at ? 'bg-cobalt-tint' : ''}`}
            >
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {g.name} <span className="text-note text-muted">{g.sku}</span>
              </span>
              <span className="shrink-0 text-note text-muted tabular-nums">{t.left(formatCount(g.sellable))}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

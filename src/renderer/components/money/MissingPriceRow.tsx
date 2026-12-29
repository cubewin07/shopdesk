import { useRef, useState, type KeyboardEvent } from 'react';
import type { Shop } from '../../../core/domain';
import type { CostItem } from '../../../core/finance/cost-items';
import { ALWAYS } from '../../../core/finance/types';
import { vi } from '../../i18n/vi';
import { formatCount, formatShort } from '../overview/format';
import { AmountField } from './AmountField';
import { readAmount } from './amount';
import { itemName, longDay, priceTarget, pricesText } from './cost-item';

const t = vi.money.costPrices;

interface Props {
  item: CostItem;
  shops: Shop[];
  /** Other variants of the product that have no price either. */
  siblings: CostItem[];
  /** It has a price by now, but keeps its place in the list. */
  known: boolean;
  /** `saved`: the items this price was typed for. */
  onEnter: (from: HTMLInputElement, saved: readonly string[]) => void;
  onSaved: () => Promise<void>;
  onOpen: () => void;
}

/** A product without a cost price: type it, press Enter, and the next one is ready. */
export function MissingPriceRow({ item, shops, siblings, known, onEnter, onSaved, onOpen }: Props) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [forAll, setForAll] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  /** What was last sent, so that leaving the field after Enter doesn't send it again. */
  const sent = useRef('');
  const name = itemName(item);

  const targets = [item, ...(forAll ? siblings : [])];

  /** False when there is something to put right first. */
  function save(): boolean {
    if (text.trim() === '' || text === sent.current) return true;
    const read = readAmount(text);
    if ('error' in read) {
      setError(read.error);
      return false;
    }
    setError(null);
    sent.current = text;
    window.shopdesk.finance.setCostPrice({ items: targets.map(priceTarget), cost: read.amount, appliesFrom: ALWAYS }).then(onSaved, () => {
      sent.current = '';
      setError(vi.money.amount.saveFailed);
    });
    return true;
  }
  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (save()) onEnter(input.current!, targets.map((i) => i.key));
    } else if (e.key === 'Escape' && text !== sent.current) {
      setText(sent.current);
      setError(null);
    }
  }

  const shopNames = item.shopIds.flatMap((id) => shops.find((s) => s.id === id)?.displayName ?? []);
  const earliest = item.prices.at(-1)?.appliesFrom;
  const note = known ? null : item.several ? t.several : item.costs.length > 0 && earliest ? t.startsLater(longDay(earliest)) : null;
  return (
    <li data-testid="missing-price" className="flex min-h-16 items-start gap-5 border-b border-line py-2.5">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 pt-1">
        {item.prices.length > 0 ? (
          <button type="button" onClick={onOpen} title={t.changeOf(name)} className="max-w-full self-start truncate text-left font-semibold text-cobalt hover:underline">
            {name}
          </button>
        ) : (
          <span className="truncate font-semibold" title={name}>
            {name}
          </span>
        )}
        <span className="truncate text-[13.5px] text-muted">{[item.sku, shopNames.join(', ')].filter(Boolean).join(' · ')}</span>
        {note && <span className="text-[13.5px] font-semibold text-turmeric">{note}</span>}
      </div>
      <div className="flex w-[210px] shrink-0 flex-col items-end gap-0.5 pt-1 text-right tabular-nums max-xl:w-[170px]">
        {item.heldOrders > 0 && <span className="font-semibold">{t.holds(formatShort(item.heldSales))}</span>}
        <span className="text-[13.5px] text-muted">{item.heldOrders > 0 ? t.heldOrders(formatCount(item.heldOrders)) : item.sold > 0 ? t.sold(formatCount(item.sold)) : item.stock !== null ? t.inStock(formatCount(item.stock)) : ''}</span>
      </div>
      {/* Going from the price to its box is not leaving: the price is saved for whoever the box says. */}
      <div className="flex w-[230px] shrink-0 flex-col gap-1.5" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && save()}>
        <AmountField
          label={t.priceOf(name)}
          hideLabel
          inputRef={input}
          data-item={item.key}
          data-price={known ? 'known' : 'missing'}
          placeholder={known ? pricesText(item).replace(' ₫', '') : '95k'}
          value={text}
          onValue={setText}
          onKeyDown={onKeyDown}
          error={error}
        />
        {known && (
          <span role="status" className="px-1 text-right text-[13px] font-semibold text-jade">
            {t.saved(pricesText(item))}
          </span>
        )}
        {!known && siblings.length > 0 && (
          <label onMouseDown={(e) => e.preventDefault()} className="flex items-center justify-end gap-2 px-1 text-[13px] text-quiet">
            <input type="checkbox" checked={forAll} onChange={(e) => setForAll(e.target.checked)} onKeyDown={onKeyDown} className="h-4 w-4 accent-cobalt" />
            {t.forAll(siblings.length + 1)}
          </label>
        )}
      </div>
    </li>
  );
}

import { useState, type FormEvent } from 'react';
import type { Shop } from '../../../core/domain';
import type { CostRow } from '../../../core/finance/cost-book';
import type { CostItem } from '../../../core/finance/cost-items';
import { vi } from '../../i18n/vi';
import { formatVnd } from '../overview/format';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Drawer } from '../ui/Drawer';
import { AmountField } from './AmountField';
import { readAmount } from './amount';
import { itemName, priceTarget, pricesText, sinceText, vnToday } from './cost-item';

const t = vi.money.costPrices;

interface Props {
  item: CostItem;
  shops: Shop[];
  /** The other variants of the product. */
  siblings: CostItem[];
  onChanged: () => Promise<void>;
  onClose: () => void;
}

/** One product's cost prices: a new one from a day on, and every one it has had. */
export function CostPriceDrawer({ item, shops, siblings, onChanged, onClose }: Props) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [from, setFrom] = useState(vnToday);
  const [also, setAlso] = useState<string[]>([]);
  const [deleting, setDeleting] = useState<CostRow | null>(null);

  async function add(e: FormEvent) {
    e.preventDefault();
    const read = readAmount(text);
    if ('error' in read) return setError(read.error);
    if (!from) return setError(t.pickDay);
    try {
      await window.shopdesk.finance.setCostPrice({ items: [item, ...siblings.filter((s) => also.includes(s.key))].map(priceTarget), cost: read.amount, appliesFrom: from });
      setText('');
      setError(null);
      await onChanged();
    } catch {
      setError(vi.money.amount.saveFailed);
    }
  }

  return (
    <Drawer open onClose={onClose} title={itemName(item)} description={t.drawerHint} testId="cost-price-drawer">
      <form onSubmit={(e) => void add(e)} className="flex flex-col gap-4 pb-7">
        <h3 className="section-title text-[19px]">{t.newPrice}</h3>
        <div className="grid grid-cols-2 items-start gap-4">
          <AmountField label={t.price} value={text} onValue={setText} error={error} placeholder="95k" data-autofocus="" />
          <label className="flex flex-col gap-1.5">
            <span className="label-sm">{t.fromDay}</span>
            <input type="date" required value={from} onChange={(e) => setFrom(e.target.value)} className="field" />
          </label>
        </div>
        {siblings.length > 0 && (
          <fieldset className="flex flex-col gap-2">
            <legend className="label-sm mb-1.5">{t.also}</legend>
            {siblings.map((s) => (
              <label key={s.key} className="flex min-h-7 items-center gap-2.5">
                <input type="checkbox" checked={also.includes(s.key)} onChange={(e) => setAlso((a) => (e.target.checked ? [...a, s.key] : a.filter((k) => k !== s.key)))} className="h-4 w-4 accent-cobalt" />
                <span className="min-w-0 truncate">{s.variant || s.name}</span>
              </label>
            ))}
          </fieldset>
        )}
        <button type="submit" className="btn-primary self-start">
          {t.save}
        </button>
      </form>

      <section className="flex flex-col gap-2">
        <h3 className="section-title text-[19px]">{t.history}</h3>
        {item.fromStock && <p className="text-muted">{t.fromStock(pricesText(item), item.fromStock)}</p>}
        {item.prices.length === 0 ? (
          !item.fromStock && <p className="text-muted">{t.noHistory}</p>
        ) : (
          <ul className="border-t border-line">
            {item.prices.map((p) => (
              <PriceRow key={p.id} price={p} item={item} shop={shops.find((s) => s.id === p.shopId)} onChanged={onChanged} onDelete={() => setDeleting(p)} />
            ))}
          </ul>
        )}
      </section>

      <ConfirmDialog
        open={deleting !== null}
        tone="danger"
        title={t.deleteTitle}
        body={deleting && t.deleteBody(formatVnd(deleting.cost), sinceText(deleting.appliesFrom))}
        confirmLabel={t.delete}
        cancelLabel={vi.money.cancel}
        confirmTestId="cost-price-delete"
        onConfirm={async () => {
          await window.shopdesk.finance.removeCostPrice(deleting!.id);
          await onChanged();
        }}
        onClose={() => setDeleting(null)}
      />
    </Drawer>
  );
}

function PriceRow({ price, item, shop, onChanged, onDelete }: { price: CostRow; item: CostItem; shop: Shop | undefined; onChanged: () => Promise<void>; onDelete: () => void }) {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const written = itemName(price);
  const about = [shop && t.onlyShop(shop.displayName), written !== itemName(item) && written].filter(Boolean).join(' · ');

  async function correct(e: FormEvent) {
    e.preventDefault();
    const read = readAmount(text ?? '');
    if ('error' in read) return setError(read.error);
    try {
      await window.shopdesk.finance.correctCostPrice(price.id, read.amount);
      setText(null);
      setError(null);
      await onChanged();
    } catch {
      setError(vi.money.amount.saveFailed);
    }
  }

  return (
    <li data-testid="price-history" className="flex flex-col gap-2 border-b border-line py-3">
      <div className="flex items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="font-bold tabular-nums">{formatVnd(price.cost)}</span>
          <span className="text-[13.5px] text-muted">{sinceText(price.appliesFrom)}</span>
          {about && <span className="truncate text-[13.5px] text-muted" title={about}>{about}</span>}
        </div>
        {text === null && (
          <>
            <button type="button" aria-label={t.correctOf(formatVnd(price.cost))} onClick={() => setText(String(price.cost))} className="btn-secondary min-h-9 px-4 text-[14px]">
              {t.correct}
            </button>
            <button type="button" aria-label={t.deleteOf(formatVnd(price.cost))} onClick={onDelete} className="btn-quiet-danger min-h-9 px-3 text-[14px]">
              {t.delete}
            </button>
          </>
        )}
      </div>
      {text !== null && (
        <form onSubmit={(e) => void correct(e)} className="flex flex-col gap-2.5">
          <AmountField label={t.rightPrice} value={text} onValue={setText} error={error} autoFocus />
          <p className="text-[13.5px] text-muted">{t.correctHint}</p>
          <div className="flex gap-2">
            <button type="submit" className="btn-primary min-h-9 px-4 text-[14px]">
              {t.save}
            </button>
            <button type="button" onClick={() => (setText(null), setError(null))} className="btn-secondary min-h-9 px-4 text-[14px]">
              {vi.money.cancel}
            </button>
          </div>
        </form>
      )}
    </li>
  );
}

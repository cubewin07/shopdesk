import { useRef, useState } from 'react';
import type { CostItem } from '../../../core/finance/cost-items';
import { vi } from '../../i18n/vi';
import { useCostItems } from '../../state/useFinance';
import { normalizeVi } from '../../text/normalize';
import { formatCount, formatShort } from '../overview/format';
import { List } from '../overview/List';
import { SegmentedControl } from '../ui/SegmentedControl';
import { CostPriceDrawer } from './CostPriceDrawer';
import { MissingPriceRow } from './MissingPriceRow';
import { itemName, pricesText } from './cost-item';
import type { MoneyPageProps } from './MoneyView';

const t = vi.money.costPrices;
const DAYS = [
  { value: '90', label: t.days90 },
  { value: '365', label: t.days365 },
] as const;
/** Rows shown at first, and added by "Xem thêm". */
const PAGE = 60;

const needsPrice = (i: CostItem) => i.costs.length === 0 || i.several || i.heldOrders > 0;

/** Giá vốn: what each product costs the shop, starting with those that keep profit from being worked out. */
export function CostPricesPage({ shops }: MoneyPageProps) {
  const [days, setDays] = useState<'90' | '365'>('90');
  const { data, failed, refresh } = useCostItems(Number(days));
  const [query, setQuery] = useState('');
  const [opened, setOpened] = useState<string | null>(null);
  const [shown, setShown] = useState({ missing: PAGE, known: PAGE });
  // Rows keep their place while prices are being typed: a list that reorders under the cursor can't be worked through.
  const order = useRef<{ days: string; missing: string[] } | null>(null);
  const list = useRef<HTMLDivElement>(null);

  if (failed && !data) return <p role="alert" className="card border-lacquer-line bg-lacquer-tint px-5 py-4 font-semibold text-lacquer">{t.failed}</p>;
  if (!data) return <div data-testid="money-cost-prices" aria-busy="true" className="h-60 animate-pulse rounded-[20px] bg-line-soft motion-reduce:animate-none" />;

  if (order.current?.days !== days) order.current = { days, missing: data.items.filter(needsPrice).map((i) => i.key) };
  const by = new Map(data.items.map((i) => [i.key, i]));
  const listed = new Set(order.current.missing);
  for (const i of data.items) if (needsPrice(i) && !listed.has(i.key)) order.current.missing.push(i.key);
  const words = normalizeVi(query);
  const wanted = (i: CostItem) => !words || normalizeVi(`${i.name} ${i.variant} ${i.sku ?? ''}`).includes(words);
  const first = new Set(order.current.missing);
  const missing = order.current.missing.flatMap((k) => by.get(k) ?? []).filter(wanted);
  const known = data.items.filter((i) => !first.has(i.key) && wanted(i));
  const unpriced = data.items.filter(needsPrice);
  const openedItem = opened === null ? undefined : by.get(opened);

  /** To the next product without a price, as soon as Enter is pressed. */
  const goOn = (from: HTMLInputElement, saved: readonly string[]) => {
    const inputs = [...(list.current?.querySelectorAll<HTMLInputElement>('input[data-price]') ?? [])];
    inputs.slice(inputs.indexOf(from) + 1).find((i) => i.dataset.price === 'missing' && i.value === '' && !saved.includes(i.dataset.item ?? ''))?.focus();
  };

  return (
    <div data-testid="money-cost-prices" className="flex flex-col gap-7">
      <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3">
        <div className="flex max-w-[68ch] flex-col gap-1">
          <p data-testid="cost-prices-summary" className="text-[17px] font-semibold text-ink">
            {data.heldOrders > 0 ? (
              <>
                <span className="text-turmeric">{t.held(formatCount(data.heldOrders), formatShort(data.heldSales))}</span> {t.heldWhy(days === '90' ? t.last90 : t.last365)}
              </>
            ) : unpriced.length > 0 ? (
              t.unsoldOnly(formatCount(unpriced.length))
            ) : data.items.length > 0 ? (
              t.allKnown
            ) : (
              t.nothing
            )}
          </p>
          {data.unnamedOrders > 0 && <p className="text-[14px] text-muted">{t.unnamed(formatCount(data.unnamedOrders))}</p>}
        </div>
        <SegmentedControl testId="cost-prices-days" ariaLabel={t.daysLabel} value={days} options={DAYS} onChange={setDays} />
      </div>

      {data.items.length > 0 && (
        <input type="search" data-testid="cost-prices-search" aria-label={t.search} placeholder={t.search} value={query} onChange={(e) => setQuery(e.target.value)} className="field w-[340px] max-w-full" />
      )}

      {missing.length > 0 && (
        <div ref={list} data-testid="cost-prices-missing" className="flex flex-col gap-3">
          <List title={t.missingTitle} aside={<span className="text-[13.5px] text-muted">{t.howTo}</span>} empty={null}>
            {missing.slice(0, shown.missing).map((i) => (
              <MissingPriceRow
                key={i.key}
                item={i}
                shops={shops}
                siblings={unpriced.filter((s) => s.product === i.product && s.key !== i.key)}
                known={!needsPrice(i)}
                onEnter={goOn}
                onSaved={refresh}
                onOpen={() => setOpened(i.key)}
              />
            ))}
          </List>
          <More left={missing.length - shown.missing} onMore={() => setShown((s) => ({ ...s, missing: s.missing + PAGE }))} />
        </div>
      )}

      {known.length > 0 && (
        <div className="flex flex-col gap-3">
          <List title={t.knownTitle} empty={null}>
            {known.slice(0, shown.known).map((i) => (
              <li key={i.key} data-testid="known-price" className="flex min-h-12 items-center gap-4 border-b border-line">
                <span className="min-w-0 flex-1 truncate" title={itemName(i)}>
                  {itemName(i)}
                </span>
                <span className="w-[120px] shrink-0 text-right text-[14px] text-muted tabular-nums">{i.sold > 0 ? t.sold(formatCount(i.sold)) : t.notSold}</span>
                <span className="w-[190px] shrink-0 text-right font-bold tabular-nums">{pricesText(i)}</span>
                <button type="button" aria-label={t.changeOf(itemName(i))} onClick={() => setOpened(i.key)} className="btn-secondary min-h-9 shrink-0 px-4 text-[14px]">
                  {t.change}
                </button>
              </li>
            ))}
          </List>
          <More left={known.length - shown.known} onMore={() => setShown((s) => ({ ...s, known: s.known + PAGE }))} />
        </div>
      )}
      {words && missing.length + known.length === 0 && <p className="text-muted">{t.notFound(query.trim())}</p>}

      {openedItem && (
        <CostPriceDrawer key={openedItem.key} item={openedItem} shops={shops} siblings={data.items.filter((i) => i.product === openedItem.product && i.key !== openedItem.key)} onChanged={refresh} onClose={() => setOpened(null)} />
      )}
    </div>
  );
}

function More({ left, onMore }: { left: number; onMore: () => void }) {
  if (left <= 0) return null;
  return (
    <button type="button" onClick={onMore} className="btn-secondary self-start">
      {t.more(formatCount(left))}
    </button>
  );
}

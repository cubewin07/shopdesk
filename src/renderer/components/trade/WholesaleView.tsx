import { useState } from 'react';
import type { StockPage, StockRow } from '../../../core/stock/stock-page';
import type { TradeSale } from '../../../core/store-sales/types';
import { vi } from '../../i18n/vi';
import { useLive, useStock } from '../../state/useStock';
import { normalizeVi } from '../../text/normalize';
import { formatCount, formatVnd, vnDate } from '../overview/format';
import { GoodsDialog } from '../stock/GoodsDialog';
import { More, numeric, PAGE, td, th } from '../stock/parts';
import { SaleDrawer } from '../store/SaleDrawer';
import { SegmentedControl } from '../ui/SegmentedControl';
import { useToast } from '../ui/Toast';
import { PartiesPage } from './PartiesPage';
import { Loading, NeedsStock, TextField, FormDialog, Unread } from './parts';
import { WholesaleDialog } from './WholesaleDialog';

const t = vi.trade.wholesale;
const SECTIONS = (['sales', 'customers', 'prices'] as const).map((value) => ({ value, label: t.sections[value] }));
const PILL: Record<TradeSale['status'], string> = { delivered: 'bg-jade-tint text-jade', undelivered: 'bg-turmeric-tint text-turmeric', cancelled: 'bg-line-soft text-muted' };
const readSales = () => window.shopdesk.trade.sales();

/** Bán sỉ: sales to known customers, what they owe, and what each price list asks. */
export function WholesaleView({ onOpenStock }: { onOpenStock: () => void }) {
  const [section, setSection] = useState<(typeof SECTIONS)[number]['value']>('sales');
  const { data: page, failed } = useStock();
  return (
    <div data-testid="wholesale" className="mx-auto flex w-full max-w-[1320px] flex-col gap-6 px-10 pt-7 pb-12 max-xl:px-7">
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <h1 className="page-title">{vi.business.parts.wholesale}</h1>
        {page?.openedAt && <SegmentedControl testId="wholesale-section" ariaLabel={t.sectionLabel} value={section} options={SECTIONS} onChange={setSection} />}
      </header>
      {!page ? (
        failed ? <Unread /> : <Loading />
      ) : !page.openedAt ? (
        <NeedsStock onOpenStock={onOpenStock} />
      ) : section === 'sales' ? (
        <SalesPage />
      ) : section === 'customers' ? (
        <PartiesPage kind="customer" priceLists={page.priceLists} />
      ) : (
        <PricesPage page={page} />
      )}
    </div>
  );
}

function SalesPage() {
  const { data, failed } = useLive<TradeSale[]>(readSales);
  const [adding, setAdding] = useState(false);
  const [opened, setOpened] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  const toast = useToast();
  if (!data) return failed ? <Unread /> : <Loading />;
  return (
    <div className="flex flex-col gap-5">
      <button type="button" data-testid="wholesale-add" className="btn-primary self-start" onClick={() => setAdding(true)}>
        {t.add}
      </button>
      {data.length === 0 ? (
        <p className="border-t border-line pt-3 text-muted">{t.none}</p>
      ) : (
        <table className="w-full table-fixed border-collapse">
          <thead>
            <tr className="border-b border-line text-left">
              <th className={`${th} w-[104px]`}>{t.columns.id}</th>
              <th className={th}>{t.customer}</th>
              <th className={`${th} w-[104px]`}>{t.columns.day}</th>
              <th className={`${th} w-[90px] ${numeric}`}>{t.columns.pieces}</th>
              <th className={`${th} w-[150px] ${numeric}`}>{t.columns.total}</th>
              <th className={`${th} w-[150px] ${numeric}`}>{t.columns.credit}</th>
              <th className={`${th} w-[124px]`}>{t.columns.status}</th>
            </tr>
          </thead>
          <tbody>
            {data.slice(0, shown).map((s) => (
              <tr key={s.id} data-testid="wholesale-row" className="border-b border-line transition-colors hover:bg-paper">
                <td className={td}>
                  <button type="button" onClick={() => setOpened(s.id)} className="min-h-7 font-semibold hover:text-cobalt">
                    {s.id}
                  </button>
                </td>
                <td className={`${td} truncate`}>{s.customer}</td>
                <td className={`${td} text-muted tabular-nums`}>{vnDate(s.soldAt)}</td>
                <td className={`${td} ${numeric}`}>{formatCount(s.pieces)}</td>
                <td className={`${td} ${numeric} font-semibold`}>{formatVnd(s.total)}</td>
                <td className={`${td} ${numeric} text-muted`}>{s.status !== 'cancelled' && s.total > s.paid ? formatVnd(s.total - s.paid) : ''}</td>
                <td className={td}>
                  <span className={`pill ${PILL[s.status]}`}>{t.statuses[s.status]}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <More left={data.length - shown} onMore={() => setShown((n) => n + PAGE)} />
      {opened && <SaleDrawer key={opened} id={opened} onClose={() => setOpened(null)} />}
      {adding && (
        <WholesaleDialog
          onSave={async (input) => {
            const s = await window.shopdesk.store.record(input);
            toast.show({ tone: 'success', title: vi.store.dialog.saved(s.id, formatVnd(s.total)) });
            setOpened(s.id);
          }}
          onClose={() => setAdding(false)}
        />
      )}
    </div>
  );
}

/** Every price of every list, side by side. A row opens the goods, where prices are changed. */
function PricesPage({ page }: { page: StockPage }) {
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [editing, setEditing] = useState<StockRow | null>(null);
  const [adding, setAdding] = useState(false);
  const words = normalizeVi(query.trim()).split(/\s+/).filter(Boolean);
  const rows = page.rows.filter((r) => r.active && words.every((w) => normalizeVi(`${r.name} ${r.sku} ${r.barcode ?? ''}`).includes(w)));
  return (
    <div data-testid="price-lists" className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-4">
        <input type="search" aria-label={vi.stock.goods.search} placeholder={vi.stock.goods.search} value={query} onChange={(e) => (setQuery(e.target.value), setShown(PAGE))} className="field w-[320px] max-w-full" />
        <button type="button" className="btn-secondary ml-auto" onClick={() => setAdding(true)}>
          {t.addList}
        </button>
      </div>
      {page.priceLists.length === 0 ? (
        <p className="border-t border-line pt-3 text-muted">{t.noLists}</p>
      ) : (
        <table className="w-full table-fixed border-collapse">
          <thead>
            <tr className="border-b border-line text-left align-bottom">
              <th className={th}>{vi.stock.goods.columns.goods}</th>
              {page.priceLists.map((l) => (
                <th key={l.id} className={`${th} w-[13%] text-right`}>
                  {l.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, shown).map((r) => (
              <tr key={r.id} data-testid="price-row" className="border-b border-line transition-colors hover:bg-paper">
                <td className={td}>
                  <button type="button" onClick={() => setEditing(r)} className="block w-full min-w-0 text-left hover:text-cobalt">
                    <span className="block truncate font-semibold">{r.name}</span>
                    <span className="block truncate text-note text-muted">{r.sku}</span>
                  </button>
                </td>
                {page.priceLists.map((l) => (
                  <td key={l.id} className={`${td} ${numeric}`}>
                    {r.prices[l.id] === undefined ? <span className="text-muted">–</span> : formatCount(r.prices[l.id]!)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <More left={rows.length - shown} onMore={() => setShown((n) => n + PAGE)} />
      {editing && <GoodsDialog page={page} goods={editing} onClose={() => setEditing(null)} />}
      {adding && <PriceListDialog onClose={() => setAdding(false)} />}
    </div>
  );
}

function PriceListDialog({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('');
  const [wrong, setWrong] = useState<string | null>(null);
  async function submit() {
    if (!name.trim()) return setWrong(t.listNameMissing), false;
    await window.shopdesk.stock.addPriceList(name);
    return true;
  }
  return (
    <FormDialog title={t.addList} testId="price-list-dialog" size="sm" save={vi.trade.save} submit={submit} onClose={onClose}>
      <TextField label={t.listName} value={name} onValue={(v) => (setName(v), setWrong(null))} error={wrong} max={100} />
    </FormDialog>
  );
}

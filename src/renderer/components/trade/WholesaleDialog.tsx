import { useCallback, useState } from 'react';
import type { Sale, SaleInput } from '../../../core/store-sales/types';
import type { StockPage } from '../../../core/stock/stock-page';
import type { Party } from '../../../core/trade/types';
import { vi } from '../../i18n/vi';
import { useLive } from '../../state/useStock';
import { AmountField } from '../money/AmountField';
import { formatCount, formatVnd } from '../overview/format';
import { readCount } from '../stock/parts';
import { Select } from '../ui/Select';
import { SegmentedControl } from '../ui/SegmentedControl';
import { amountOr0, LinesEditor, linesTotal, wrongLines, type Line } from './lines';
import { PartyDialog } from './PartyDialogs';
import { FormDialog, TextField } from './parts';

const t = vi.trade.wholesale;
const VAT_RATES = [0, 5, 8, 10] as const;
const PAYMENTS = (['transfer', 'cash'] as const).map((value) => ({ value, label: vi.store.payments[value] }));

/** What Lưu sends for a sale that is already there, with some of it changed. */
export const asInput = ({ items, discount, vat, paid, payment, customerId, undelivered, note, soldAt }: Sale): SaleInput => ({ items, discount, vat, paid, payment, customerId, undelivered, note, soldAt });

/** Records or corrects a sale to a wholesale customer. Reads the stock and the customers itself: it opens from Đơn hàng too. */
export function WholesaleDialog(props: { sale?: Sale; onSave: (s: SaleInput) => Promise<void>; onClose: () => void }) {
  const read = useCallback(async () => ({ page: await window.shopdesk.stock.page(), customers: await window.shopdesk.trade.parties('customer') }), []);
  const { data } = useLive(read);
  return data && <Form {...props} {...data} />;
}

function Form({ sale, page, customers, onSave, onClose }: { sale?: Sale; page: StockPage; customers: Party[]; onSave: (s: SaleInput) => Promise<void>; onClose: () => void }) {
  const [customerId, setCustomerId] = useState(sale?.customerId ?? '');
  const [listId, setListId] = useState(customers.find((c) => c.id === sale?.customerId)?.priceListId ?? page.priceLists[0]?.id ?? '');
  const [lines, setLines] = useState<Line[]>(() =>
    (sale?.items ?? []).map((i, n) => ({ key: page.rows.find((r) => r.sku === i.sku)?.id ?? `line-${n}`, name: i.name, sku: i.sku ?? '', quantity: String(i.quantity), price: formatCount(i.price), typed: true })),
  );
  const [discount, setDiscount] = useState(sale?.discount ? formatCount(sale.discount) : '');
  const [paid, setPaid] = useState(sale ? formatCount(sale.paid ?? sale.total) : '');
  const [payment, setPayment] = useState<SaleInput['payment']>(sale?.payment ?? 'transfer');
  const [undelivered, setUndelivered] = useState(sale?.undelivered ?? false);
  const [note, setNote] = useState(sale?.note ?? '');
  const [tried, setTried] = useState(false);
  const [adding, setAdding] = useState(false);
  const goods = linesTotal(lines);
  const off = amountOr0(discount);
  const vatAt = (rate: number) => Math.round((Math.max(0, goods - (off ?? 0)) * rate) / 100);
  // A sale keeps its tax as an amount: the rate is the one that gives it, or it stays as it was.
  const [rate, setRate] = useState<number | 'kept'>(() => (sale?.vat ? (VAT_RATES.find((r) => vatAt(r) === sale.vat) ?? 'kept') : 0));
  const vat = rate === 'kept' ? (sale?.vat ?? 0) : vatAt(rate);
  const total = goods - (off ?? 0) + vat;
  const paidNow = amountOr0(paid);
  const customer = customers.find((c) => c.id === customerId);
  const bad = {
    lines: wrongLines(lines),
    discount: off === null ? vi.trade.badAmount : off > goods && lines.length > 0 ? vi.trade.purchases.discountTooBig : null,
    paid: paidNow === null ? vi.trade.badAmount : paidNow > total && lines.length > 0 ? t.paidTooMuch : null,
  };
  const takeList = (id: string) => {
    setListId(id);
    setLines((all) =>
      all.map((l) => {
        const price = page.rows.find((r) => r.id === l.key)?.prices[id];
        return l.typed || price === undefined ? l : { ...l, price: formatCount(price) };
      }),
    );
  };
  const takeCustomer = (id: string, list = customers.find((c) => c.id === id)?.priceListId) => {
    setCustomerId(id);
    if (list) takeList(list);
  };
  async function submit() {
    setTried(true);
    if (!customerId || lines.length === 0 || Object.keys(bad.lines).length > 0 || bad.discount || bad.paid) return false;
    await onSave({
      items: lines.map((l) => ({ name: l.name, ...(l.sku && { sku: l.sku }), quantity: readCount(l.quantity)!, price: amountOr0(l.price)! })),
      discount: off!,
      vat,
      paid: paidNow!,
      payment,
      customerId,
      undelivered,
      ...(note.trim() && { note: note.trim() }),
      soldAt: sale?.soldAt ?? new Date().toISOString(),
    });
    return true;
  }
  const short = lines.flatMap((l) => {
    const g = page.rows.find((r) => r.id === l.key);
    // What this sale took already is not short for it.
    const had = sale?.items.find((i) => i.sku === l.sku)?.quantity ?? 0;
    return g && (readCount(l.quantity) ?? 0) > g.sellable + had ? [t.short(g.name, String(Math.max(0, g.sellable + had)))] : [];
  });
  return (
    <FormDialog
      title={sale ? t.edit(sale.id) : t.add}
      testId="wholesale-dialog"
      size="lg"
      save={vi.trade.save}
      submit={submit}
      onClose={onClose}
      aside={
        <p className="flex flex-wrap items-baseline gap-x-2" data-testid="wholesale-total">
          <span className="text-muted">{t.total}</span>
          <span className="font-display text-[23px] leading-none font-bold text-cobalt tabular-nums">{formatVnd(Math.max(0, total))}</span>
          {total - (paidNow ?? 0) > 0 && <span className="text-note text-muted">{t.onCredit(formatVnd(total - (paidNow ?? 0)))}</span>}
        </p>
      }
    >
      <div className="flex items-end gap-3">
        <label className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className="label-sm">{t.customer}</span>
          <Select value={customerId} onChange={(e) => takeCustomer(e.target.value)} aria-invalid={tried && !customerId}>
            <option value="">{t.pickCustomer}</option>
            {customers.filter((c) => c.active || c.id === customerId).map((c) => (
              <option key={c.id} value={c.id}>
                {[c.name, c.phone].filter(Boolean).join(', ')}
              </option>
            ))}
          </Select>
        </label>
        {page.priceLists.length > 0 && (
          <label className="flex w-[140px] shrink-0 flex-col gap-1.5">
            <span className="label-sm">{t.priceList}</span>
            <Select value={listId} onChange={(e) => takeList(e.target.value)}>
              {page.priceLists.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          </label>
        )}
        <button type="button" className="btn-secondary shrink-0" onClick={() => setAdding(true)}>
          {t.newCustomer}
        </button>
      </div>
      {tried && !customerId && (
        <p role="alert" className="-mt-2 text-note font-semibold text-lacquer">
          {t.noCustomer}
        </p>
      )}
      {customer && customer.debt > 0 && !sale && <p className="-mt-2 text-note text-muted">{t.owesAlready(formatVnd(customer.debt))}</p>}
      <LinesEditor rows={page.rows.filter((r) => r.active)} lines={lines} wrong={tried ? bad.lines : {}} empty={tried ? vi.trade.lines.missing : null} priceLabel={t.price} priceOf={(g) => g.prices[listId] ?? null} onLines={setLines} />
      {short.map((s) => (
        <p key={s} role="status" className="text-note font-semibold text-turmeric">
          {s}
        </p>
      ))}
      <div className="grid grid-cols-2 items-start gap-4 border-t border-line pt-4">
        <AmountField label={vi.trade.purchases.discount} value={discount} onValue={setDiscount} error={tried ? bad.discount : null} placeholder="0" />
        <label className="flex flex-col gap-1.5">
          <span className="label-sm">{t.vat}</span>
          <Select value={String(rate)} onChange={(e) => setRate(e.target.value === 'kept' ? 'kept' : Number(e.target.value))}>
            {VAT_RATES.map((r) => (
              <option key={r} value={r}>
                {r === 0 ? t.noVat : t.vatAt(String(r), formatVnd(vatAt(r)))}
              </option>
            ))}
            {rate === 'kept' && <option value="kept">{formatVnd(sale?.vat ?? 0)}</option>}
          </Select>
        </label>
        <div className="flex flex-col gap-1.5">
          <AmountField label={t.paid} value={paid} onValue={setPaid} error={tried ? bad.paid : null} placeholder="0" />
          <button type="button" className="self-start text-note font-semibold text-cobalt hover:underline" onClick={() => setPaid(formatCount(Math.max(0, total)))}>
            {t.paidAll}
          </button>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="label-sm">{t.payment}</span>
          <SegmentedControl testId="wholesale-payment" ariaLabel={t.payment} value={payment === 'cash' ? 'cash' : 'transfer'} options={PAYMENTS} onChange={setPayment} />
        </div>
      </div>
      <TextField label={vi.trade.note} value={note} onValue={setNote} />
      <label className="flex min-h-8 items-center gap-2.5">
        <input type="checkbox" checked={undelivered} onChange={(e) => setUndelivered(e.target.checked)} className="h-4 w-4 accent-cobalt" />
        {t.undelivered}
      </label>
      {adding && <PartyDialog kind="customer" priceLists={page.priceLists} onSaved={(id) => takeCustomer(id)} onClose={() => setAdding(false)} />}
    </FormDialog>
  );
}

import { useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { goodsTotal, PAYMENTS, type Payment, type Sale, type SaleInput, type SaleItem, type StoreGoods } from '../../../core/store-sales/types';
import { vi } from '../../i18n/vi';
import { AmountField } from '../money/AmountField';
import { readAmount } from '../money/amount';
import { formatVnd } from '../overview/format';
import { Dialog } from '../ui/Dialog';
import { SegmentedControl } from '../ui/SegmentedControl';
import { GoodsPicker } from './GoodsPicker';
import { asItem, goodsName } from './goods';

const t = vi.store.dialog;
const PAYMENT_OPTIONS = PAYMENTS.map((value) => ({ value, label: vi.store.payments[value] }));

interface Line extends Pick<SaleItem, 'name' | 'variant' | 'sku'> {
  key: number;
  quantity: string;
  price: string;
}
interface Wrong {
  items?: string;
  lines: Record<number, { quantity?: string; price?: string }>;
  discount?: string;
  soldAt?: string;
}
const NOTHING_WRONG: Wrong = { lines: {} };

/** A moment as `<input type="datetime-local">` writes it, on this computer's clock like the dates in Đơn hàng. */
const localTime = (iso: string): string => {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const amountOf = (text: string): number | null => {
  const read = readAmount(text);
  return 'amount' in read ? read.amount : null;
};
const quantityOf = (text: string): number | null => (/^\d{1,5}$/.test(text.trim()) && Number(text) > 0 ? Number(text) : null);

/** Records a sale over the counter, or corrects one. Name, Enter, name, Enter, ⌘Enter: no mouse needed. */
export function SaleDialog({ sale, onSave, onClose }: { sale?: Sale; onSave: (s: SaleInput) => Promise<void>; onClose: () => void }) {
  const form = useId();
  const picker = useRef<HTMLInputElement>(null);
  const prices = useRef(new Map<number, HTMLInputElement>());
  const nextKey = useRef(sale?.items.length ?? 0);
  const [lines, setLines] = useState<Line[]>(() => (sale?.items ?? []).map((i, key) => ({ key, name: i.name, variant: i.variant, sku: i.sku, quantity: String(i.quantity), price: String(i.price) })));
  const [discount, setDiscount] = useState(sale?.discount ? String(sale.discount) : '');
  const [payment, setPayment] = useState<Payment>(sale?.payment ?? 'cash');
  const [customer, setCustomer] = useState(sale?.customer ?? '');
  const [note, setNote] = useState(sale?.note ?? '');
  /** Null: the moment it is saved. */
  const [soldAt, setSoldAt] = useState<string | null>(sale ? localTime(sale.soldAt) : null);
  const [wrong, setWrong] = useState<Wrong>(NOTHING_WRONG);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const goods = goodsTotal(lines.map((l) => ({ quantity: quantityOf(l.quantity) ?? 0, price: amountOf(l.price) ?? 0 })));
  const total = goods - (amountOf(discount) ?? 0);

  const patch = (key: number, over: Partial<Line>) => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...over } : l)));
  const add = (g: StoreGoods) => {
    setWrong(NOTHING_WRONG);
    const same = lines.find((l) => l.name === g.name && (l.variant ?? '') === g.variant);
    // Scanned twice is two of them.
    if (same) return patch(same.key, { quantity: String((quantityOf(same.quantity) ?? 0) + 1) });
    const key = nextKey.current++;
    setLines((all) => [...all, { ...asItem(g), key, quantity: '1', price: g.price === null ? '' : String(g.price) }]);
    if (g.price === null) setTimeout(() => prices.current.get(key)?.focus());
  };
  const remove = (key: number) => {
    setLines((all) => all.filter((l) => l.key !== key));
    picker.current?.focus();
  };

  async function submit() {
    if (busy) return;
    const at = soldAt === null ? new Date() : new Date(soldAt);
    const off = discount.trim() === '' ? 0 : amountOf(discount);
    const discountRead = readAmount(discount);
    const bad: Wrong = {
      ...(lines.length === 0 && { items: t.noItems }),
      lines: Object.fromEntries(
        lines.flatMap((l) => {
          const price = readAmount(l.price);
          const line = { ...(quantityOf(l.quantity) === null && { quantity: t.badQuantity }), ...('error' in price && { price: price.error }) };
          return Object.keys(line).length > 0 ? [[l.key, line]] : [];
        }),
      ),
      ...(off === null && 'error' in discountRead ? { discount: discountRead.error } : (off ?? 0) > goods && { discount: t.discountTooBig }),
      ...((Number.isNaN(at.getTime()) || at.getTime() > Date.now() + 60_000) && { soldAt: t.badTime }),
    };
    setWrong(bad);
    if (bad.items || bad.discount || bad.soldAt || Object.keys(bad.lines).length > 0) return;
    setBusy(true);
    setFailed(false);
    try {
      await onSave({
        items: lines.map(({ name, variant, sku, quantity, price }) => ({ name, ...(variant && { variant }), ...(sku && { sku }), quantity: quantityOf(quantity)!, price: amountOf(price)! })),
        discount: off ?? 0,
        payment,
        ...(customer.trim() && { customer: customer.trim() }),
        ...(note.trim() && { note: note.trim() }),
        // A correction that leaves the time alone keeps its seconds too.
        soldAt: sale && soldAt === localTime(sale.soldAt) ? sale.soldAt : at.toISOString(),
      });
      onClose();
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  const onKeyDown = (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.key !== 'Enter') return;
    if (e.metaKey || e.ctrlKey) {
      e.preventDefault();
      void submit();
    } else if (e.target instanceof HTMLInputElement) {
      // Enter goes on to the next product; it never saves a sale that is half typed.
      e.preventDefault();
      if (e.target !== picker.current) picker.current?.focus();
    }
  };

  const th = 'pb-1.5 text-[13px] font-semibold text-muted';
  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={sale ? t.edit(sale.id) : t.add}
      testId="sale-dialog"
      footer={
        <>
          <p className="mr-auto flex items-baseline gap-2" data-testid="sale-total">
            <span className="text-muted">{t.total}</span>
            <span className="font-display text-[23px] leading-none font-bold text-cobalt tabular-nums">{formatVnd(Math.max(0, total))}</span>
          </p>
          <button type="button" className="btn-secondary min-h-11" onClick={onClose}>
            {t.cancel}
          </button>
          <button type="submit" form={form} title="⌘Enter" className="btn-primary min-h-11" disabled={busy}>
            {t.save}
          </button>
        </>
      }
    >
      <form
        id={form}
        noValidate
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void submit();
        }}
        onKeyDown={onKeyDown}
        className="flex min-h-[360px] flex-col gap-4 pb-1"
      >
        <GoodsPicker inputRef={picker} onPick={add} />
        {lines.length === 0 ? (
          <p role={wrong.items ? 'alert' : undefined} className={`border-y border-line py-3 ${wrong.items ? 'font-semibold text-lacquer' : 'text-muted'}`}>
            {wrong.items ?? t.empty}
          </p>
        ) : (
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th scope="col" className={`${th} text-left`}>{t.columns.item}</th>
                <th scope="col" className={`${th} w-[84px] pl-3 text-right`}>{t.columns.quantity}</th>
                <th scope="col" className={`${th} w-[142px] pl-3 text-right`}>{t.columns.price}</th>
                <th scope="col" className={`${th} w-[112px] pl-3 text-right`}>{t.columns.sum}</th>
                <td className="w-9" />
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => {
                const name = goodsName(l);
                const bad = wrong.lines[l.key];
                const sum = (quantityOf(l.quantity) ?? 0) * (amountOf(l.price) ?? 0);
                return (
                  <tr key={l.key} data-testid="sale-line" className="align-top">
                    <th scope="row" className="border-t border-line py-3 text-left font-semibold [overflow-wrap:anywhere]">{name}</th>
                    <td className="border-t border-line py-2 pl-3">
                      <input
                        type="text"
                        inputMode="numeric"
                        aria-label={t.quantityOf(name)}
                        aria-invalid={bad?.quantity !== undefined}
                        value={l.quantity}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => patch(l.key, { quantity: e.target.value })}
                        className={`field w-full text-right font-semibold tabular-nums ${bad?.quantity ? 'border-lacquer' : ''}`}
                      />
                      {bad?.quantity && <p role="alert" className="mt-1 text-note font-semibold text-lacquer">{bad.quantity}</p>}
                    </td>
                    <td className="border-t border-line py-2 pl-3">
                      <AmountField
                        label={t.priceOf(name)}
                        hideLabel
                        inputRef={(el) => {
                          if (el) prices.current.set(l.key, el);
                          else prices.current.delete(l.key);
                        }}
                        value={l.price}
                        onFocus={(e) => e.target.select()}
                        onValue={(price) => patch(l.key, { price })}
                        error={bad?.price ?? null}
                        placeholder="95k"
                      />
                    </td>
                    <td className="border-t border-line py-3 pl-3 text-right font-semibold whitespace-nowrap tabular-nums">{formatVnd(sum)}</td>
                    <td className="border-t border-line py-2 text-right">
                      <button type="button" aria-label={t.removeOf(name)} title={t.removeOf(name)} onClick={() => remove(l.key)} className="inline-flex h-10 w-8 items-center justify-center rounded-md text-muted hover:text-lacquer">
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
        <div className="grid grid-cols-[1fr_auto] items-start gap-x-6 gap-y-4 border-t border-line pt-4">
          <div className="flex flex-col gap-1.5">
            <span className="label-sm">{t.payment}</span>
            <SegmentedControl testId="sale-payment" ariaLabel={t.payment} value={payment} options={PAYMENT_OPTIONS} onChange={setPayment} />
          </div>
          <div className="w-[150px]">
            <AmountField label={t.discount} value={discount} onValue={setDiscount} error={wrong.discount ?? null} placeholder="0" />
          </div>
        </div>
        <div className="grid grid-cols-2 items-start gap-4">
          <Field label={t.customer} value={customer} max={200} onValue={setCustomer} />
          <Field label={t.note} value={note} max={500} onValue={setNote} />
        </div>
        <div className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1">
          <label htmlFor={`${form}-at`} className="label-sm">{t.soldAt}</label>
          {soldAt === null ? (
            <>
              <span>{t.now}</span>
              <button type="button" className="rounded font-semibold underline decoration-control underline-offset-4 hover:text-cobalt hover:decoration-cobalt" onClick={() => setSoldAt(localTime(new Date().toISOString()))}>{t.changeTime}</button>
            </>
          ) : (
            <input id={`${form}-at`} type="datetime-local" value={soldAt} onChange={(e) => setSoldAt(e.target.value)} aria-invalid={wrong.soldAt !== undefined} className={`field ${wrong.soldAt ? 'border-lacquer' : ''}`} />
          )}
          {soldAt !== null && !wrong.soldAt && <span className="text-note text-muted">{t.countedSince}</span>}
          {wrong.soldAt && <span role="alert" className="text-note font-semibold text-lacquer">{wrong.soldAt}</span>}
        </div>
        {failed && <p role="alert" className="font-semibold text-lacquer">{vi.store.failed}</p>}
      </form>
    </Dialog>
  );
}

function Field({ label, value, max, onValue }: { label: string; value: string; max: number; onValue: (v: string) => void }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="label-sm">
        {label} <span className="font-normal text-muted">({t.optional})</span>
      </span>
      <input type="text" maxLength={max} value={value} onChange={(e) => onValue(e.target.value)} className="field" />
    </label>
  );
}

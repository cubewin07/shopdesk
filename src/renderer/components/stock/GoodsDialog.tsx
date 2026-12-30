import { useId, useState, type FormEvent } from 'react';
import type { StockPage, StockRow } from '../../../core/stock/stock-page';
import { vi } from '../../i18n/vi';
import { AmountField } from '../money/AmountField';
import { readAmount } from '../money/amount';
import { Dialog } from '../ui/Dialog';
import { GoodsFinder } from './GoodsFinder';
import { readCount } from './parts';

const t = vi.stock.dialog;

/** Adds goods to the warehouse, or changes what is known about them. */
export function GoodsDialog({ page, goods, onClose }: { page: StockPage; goods?: StockRow; onClose: () => void }) {
  const form = useId();
  const [text, setText] = useState({ name: goods?.name ?? '', sku: goods?.sku ?? '', barcode: goods?.barcode ?? '', unit: goods?.unit ?? 'Cái', minStock: goods?.minStock?.toString() ?? '' });
  const [active, setActive] = useState(goods?.active ?? true);
  const [prices, setPrices] = useState<Record<string, string>>(() => Object.fromEntries(page.priceLists.map((l) => [l.id, goods?.prices[l.id]?.toString() ?? ''])));
  const [parts, setParts] = useState((goods?.parts ?? []).map((p) => ({ goodsId: p.goodsId, quantity: String(p.quantity) })));
  const [wrong, setWrong] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const nameOf = (id: string) => page.rows.find((r) => r.id === id)?.name ?? '';
  // A combo's parts are plain goods, and goods with stock of their own can't become a combo.
  const canCombine = !goods || goods.parts.length > 0 || goods.onHand === 0;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const min = text.minStock.trim() === '' ? null : readCount(text.minStock);
    const amounts = page.priceLists.map((l) => [l.id, prices[l.id]?.trim() ? readAmount(prices[l.id]!) : null] as const);
    const bad: Record<string, string> = {
      ...(!text.name.trim() && { name: t.nameMissing }),
      ...(!text.sku.trim() && { sku: t.skuMissing }),
      ...(text.minStock.trim() !== '' && min === null && { minStock: vi.stock.badCount }),
      ...Object.fromEntries(amounts.flatMap(([id, a]) => (a && 'error' in a ? [[id, a.error]] : []))),
      ...(parts.some((p) => !readCount(p.quantity)) && { parts: t.badQuantity }),
    };
    setWrong(bad);
    if (Object.keys(bad).length > 0) return;
    setBusy(true);
    try {
      await window.shopdesk.stock.save({
        ...(goods && { id: goods.id }),
        name: text.name,
        sku: text.sku,
        barcode: text.barcode.trim() || null,
        unit: text.unit,
        minStock: min,
        active,
        parts: parts.map((p) => ({ goodsId: p.goodsId, quantity: Number(p.quantity) })),
        prices: Object.fromEntries(amounts.map(([id, a]) => [id, a && 'amount' in a ? a.amount : null])),
      });
      onClose();
    } catch (err) {
      setWrong(String(err).includes('sku taken') ? { sku: t.skuTaken } : { all: vi.stock.failed });
      setBusy(false);
    }
  }
  const field = (key: keyof typeof text, label: string, more: { hint?: string; numeric?: boolean } = {}) => (
    <label className="flex flex-col gap-1.5">
      <span className="label-sm">{label}</span>
      <input type="text" inputMode={more.numeric ? 'numeric' : undefined} value={text[key]} onChange={(e) => setText((v) => ({ ...v, [key]: e.target.value }))} aria-invalid={wrong[key] !== undefined} className={`field w-full ${more.numeric ? 'text-right tabular-nums' : ''}`} />
      {wrong[key] ? (
        <span role="alert" className="text-note font-semibold text-lacquer">
          {wrong[key]}
        </span>
      ) : (
        more.hint && <span className="text-note text-muted">{more.hint}</span>
      )}
    </label>
  );
  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={goods ? t.edit : t.add}
      testId="goods-dialog"
      footer={
        <>
          {wrong.all && (
            <p role="alert" className="mr-auto font-semibold text-lacquer">
              {wrong.all}
            </p>
          )}
          <button type="button" className="btn-secondary min-h-11" onClick={onClose}>
            {vi.stock.cancel}
          </button>
          <button type="submit" form={form} className="btn-primary min-h-11" disabled={busy}>
            {vi.stock.save}
          </button>
        </>
      }
    >
      <form id={form} onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-4 pb-1">
        {field('name', t.name)}
        <div className="grid grid-cols-2 gap-4">
          {field('sku', t.sku)}
          {field('barcode', t.barcode)}
          {field('unit', t.unit)}
          {field('minStock', t.minStock, { hint: t.minStockHint, numeric: true })}
        </div>
        {page.priceLists.length > 0 && (
          <div className="grid grid-cols-3 gap-4">
            {page.priceLists.map((l) => (
              <AmountField key={l.id} label={l.name} value={prices[l.id] ?? ''} onValue={(v) => setPrices((p) => ({ ...p, [l.id]: v }))} error={wrong[l.id] ?? null} />
            ))}
          </div>
        )}
        {canCombine && (
          <fieldset className="flex flex-col gap-2">
            <legend className="label-sm">{t.parts}</legend>
            <GoodsFinder
              rows={page.rows.filter((r) => r.parts.length === 0 && r.id !== goods?.id)}
              label={t.addPart}
              hideLabel
              onPick={(g) => setParts((all) => (all.some((p) => p.goodsId === g.id) ? all : [...all, { goodsId: g.id, quantity: '1' }]))}
            />
            {parts.map((p) => (
              <div key={p.goodsId} className="grid grid-cols-[1fr_88px_auto] items-center gap-3">
                <span className="truncate">{nameOf(p.goodsId)}</span>
                <input type="text" inputMode="numeric" aria-label={t.quantityOf(nameOf(p.goodsId))} value={p.quantity} onChange={(e) => setParts((all) => all.map((x) => (x === p ? { ...x, quantity: e.target.value } : x)))} className="field text-right tabular-nums" />
                <button type="button" aria-label={t.removeOf(nameOf(p.goodsId))} onClick={() => setParts((all) => all.filter((x) => x !== p))} className="min-h-10 text-note font-semibold text-muted hover:text-lacquer">
                  {t.remove}
                </button>
              </div>
            ))}
            {wrong.parts && (
              <p role="alert" className="text-note font-semibold text-lacquer">
                {wrong.parts}
              </p>
            )}
          </fieldset>
        )}
        <label className="flex min-h-8 items-center gap-2.5">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-4 w-4 accent-cobalt" />
          {t.active}
        </label>
      </form>
    </Dialog>
  );
}

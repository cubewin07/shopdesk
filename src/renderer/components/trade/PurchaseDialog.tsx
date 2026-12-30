import { useState } from 'react';
import type { StockPage } from '../../../core/stock/stock-page';
import type { Party, Purchase } from '../../../core/trade/types';
import { vi } from '../../i18n/vi';
import { AmountField } from '../money/AmountField';
import { formatCount, formatVnd } from '../overview/format';
import { readCount } from '../stock/parts';
import { Select } from '../ui/Select';
import { amountOr0, LinesEditor, linesTotal, wrongLines, type Line } from './lines';
import { PartyDialog } from './PartyDialogs';
import { FormDialog, TextField } from './parts';

const t = vi.trade.purchases;

/** A purchase, kept as a draft until the goods are here. */
export function PurchaseDialog({ page, suppliers, purchases, purchase, onSaved, onClose }: { page: StockPage; suppliers: Party[]; purchases: Purchase[]; purchase?: Purchase; onSaved: (id: string) => void; onClose: () => void }) {
  const [supplierId, setSupplierId] = useState(purchase?.supplierId ?? '');
  const [lines, setLines] = useState<Line[]>(() =>
    (purchase?.lines ?? []).map((l) => {
      const g = page.rows.find((r) => r.id === l.goodsId);
      return { key: l.goodsId, name: g?.name ?? '', sku: g?.sku ?? '', quantity: String(l.quantity), price: formatCount(l.price), typed: true };
    }),
  );
  const [discount, setDiscount] = useState(purchase?.discount ? formatCount(purchase.discount) : '');
  const [extraCost, setExtraCost] = useState(purchase?.extraCost ? formatCount(purchase.extraCost) : '');
  const [note, setNote] = useState(purchase?.note ?? '');
  const [tried, setTried] = useState(false);
  const [adding, setAdding] = useState(false);
  const goods = linesTotal(lines);
  const off = amountOr0(discount);
  const extra = amountOr0(extraCost);
  const bad = {
    supplier: !supplierId && t.noSupplier,
    lines: wrongLines(lines),
    discount: off === null ? vi.trade.badAmount : off > goods && lines.length > 0 ? t.discountTooBig : null,
    extra: extra === null ? vi.trade.badAmount : null,
  };
  /** What this supplier asked for these goods last time, else what anybody did. */
  const lastPrice = (goodsId: string): number | null => {
    const bought = purchases.filter((p) => p.status === 'received').flatMap((p) => p.lines.filter((l) => l.goodsId === goodsId).map((l) => ({ from: p.supplierId, price: l.price })));
    return (bought.find((b) => b.from === supplierId) ?? bought[0])?.price ?? null;
  };
  async function submit() {
    setTried(true);
    if (bad.supplier || lines.length === 0 || Object.keys(bad.lines).length > 0 || bad.discount || bad.extra) return false;
    onSaved(await window.shopdesk.trade.savePurchase({ supplierId, lines: lines.map((l) => ({ goodsId: l.key, quantity: readCount(l.quantity)!, price: amountOr0(l.price)! })), discount: off!, extraCost: extra!, note }, purchase?.id));
    return true;
  }
  return (
    <FormDialog
      title={purchase ? t.edit(purchase.id) : t.add}
      testId="purchase-dialog"
      size="lg"
      save={t.saveDraft}
      submit={submit}
      onClose={onClose}
      aside={
        <p className="flex items-baseline gap-2" data-testid="purchase-total">
          <span className="text-muted">{t.owed}</span>
          <span className="font-display text-[23px] leading-none font-bold text-cobalt tabular-nums">{formatVnd(Math.max(0, goods - (off ?? 0)))}</span>
        </p>
      }
    >
      <div className="flex items-end gap-3">
        <label className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className="label-sm">{t.supplier}</span>
          <Select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} aria-invalid={tried && !supplierId}>
            <option value="">{t.pickSupplier}</option>
            {suppliers.filter((s) => s.active || s.id === supplierId).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </label>
        <button type="button" className="btn-secondary" onClick={() => setAdding(true)}>
          {vi.trade.party.add.supplier}
        </button>
      </div>
      {tried && bad.supplier && (
        <p role="alert" className="-mt-2 text-note font-semibold text-lacquer">
          {bad.supplier}
        </p>
      )}
      <LinesEditor rows={page.rows.filter((r) => r.parts.length === 0)} lines={lines} wrong={tried ? bad.lines : {}} empty={tried ? vi.trade.lines.missing : null} priceLabel={t.price} priceOf={(g) => lastPrice(g.id)} onLines={setLines} />
      <div className="grid grid-cols-2 items-start gap-4 border-t border-line pt-4">
        <AmountField label={t.discount} value={discount} onValue={setDiscount} error={tried ? bad.discount : null} placeholder="0" />
        <div className="flex flex-col gap-1.5">
          <AmountField label={t.extraCost} value={extraCost} onValue={setExtraCost} error={tried ? bad.extra : null} placeholder="0" />
          <p className="text-note text-muted">{t.extraHint}</p>
        </div>
      </div>
      <TextField label={vi.trade.note} value={note} onValue={setNote} />
      {adding && <PartyDialog kind="supplier" priceLists={[]} onSaved={setSupplierId} onClose={() => setAdding(false)} />}
    </FormDialog>
  );
}

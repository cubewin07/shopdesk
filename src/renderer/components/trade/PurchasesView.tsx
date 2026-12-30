import { useCallback, useState } from 'react';
import type { Account } from '../../../core/cash/types';
import type { StockPage } from '../../../core/stock/stock-page';
import type { Party, Purchase, PurchaseStatus } from '../../../core/trade/types';
import { vi } from '../../i18n/vi';
import { useLive, useStock } from '../../state/useStock';
import { AmountField } from '../money/AmountField';
import { formatCount, formatVnd, vnDate } from '../overview/format';
import { More, numeric, PAGE, readCount, td, th } from '../stock/parts';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Drawer } from '../ui/Drawer';
import { SegmentedControl } from '../ui/SegmentedControl';
import { amountOr0 } from './lines';
import { PartiesPage } from './PartiesPage';
import { AccountPick, Fact, FormDialog, Loading, NeedsStock, Unread } from './parts';
import { PurchaseDialog } from './PurchaseDialog';

const t = vi.trade.purchases;
const SECTIONS = (['purchases', 'suppliers'] as const).map((value) => ({ value, label: t.sections[value] }));
export const statusPill: Record<PurchaseStatus, string> = { draft: 'bg-turmeric-tint text-turmeric', received: 'bg-jade-tint text-jade', cancelled: 'bg-line-soft text-muted' };
const pieces = (p: Purchase) => p.lines.reduce((n, l) => n + l.quantity, 0);

/** Nhập hàng: what was bought, from whom, and what is still owed for it. */
export function PurchasesView({ onOpenStock }: { onOpenStock: () => void }) {
  const [section, setSection] = useState<'purchases' | 'suppliers'>('purchases');
  const { data: page, failed } = useStock();
  return (
    <div data-testid="purchases" className="mx-auto flex w-full max-w-[1320px] flex-col gap-6 px-10 pt-7 pb-12 max-xl:px-7">
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <h1 className="page-title">{vi.business.parts.purchases}</h1>
        {page?.openedAt && <SegmentedControl testId="purchases-section" ariaLabel={t.sectionLabel} value={section} options={SECTIONS} onChange={setSection} />}
      </header>
      {!page ? failed ? <Unread /> : <Loading /> : !page.openedAt ? <NeedsStock onOpenStock={onOpenStock} /> : section === 'purchases' ? <PurchasesPage page={page} /> : <PartiesPage kind="supplier" priceLists={[]} />}
    </div>
  );
}

function PurchasesPage({ page }: { page: StockPage }) {
  const read = useCallback(async () => ({ purchases: await window.shopdesk.trade.purchases(), suppliers: await window.shopdesk.trade.parties('supplier') }), []);
  const { data, failed } = useLive<{ purchases: Purchase[]; suppliers: Party[] }>(read);
  const [opened, setOpened] = useState<string | null>(null);
  const [editing, setEditing] = useState<Purchase | 'new' | null>(null);
  const [shown, setShown] = useState(PAGE);
  if (!data) return failed ? <Unread /> : <Loading />;
  const { purchases, suppliers } = data;
  const nameOf = (id: string) => suppliers.find((s) => s.id === id)?.name ?? '';
  const purchase = purchases.find((p) => p.id === opened);
  return (
    <div className="flex flex-col gap-5">
      <button type="button" data-testid="purchase-add" className="btn-primary self-start" onClick={() => setEditing('new')}>
        {t.add}
      </button>
      {purchases.length === 0 ? (
        <p className="border-t border-line pt-3 text-muted">{t.none}</p>
      ) : (
        <table className="w-full table-fixed border-collapse">
          <thead>
            <tr className="border-b border-line text-left">
              <th className={`${th} w-[104px]`}>{t.columns.id}</th>
              <th className={th}>{t.supplier}</th>
              <th className={`${th} w-[104px]`}>{t.columns.day}</th>
              <th className={`${th} w-[110px] ${numeric}`}>{t.columns.pieces}</th>
              <th className={`${th} w-[150px] ${numeric}`}>{t.columns.total}</th>
              <th className={`${th} w-[130px]`}>{t.columns.status}</th>
            </tr>
          </thead>
          <tbody>
            {purchases.slice(0, shown).map((p) => (
              <tr key={p.id} data-testid="purchase-row" className="border-b border-line transition-colors hover:bg-paper">
                <td className={td}>
                  <button type="button" onClick={() => setOpened(p.id)} className="min-h-7 font-semibold hover:text-cobalt">
                    {p.id}
                  </button>
                </td>
                <td className={`${td} truncate`}>{nameOf(p.supplierId)}</td>
                <td className={`${td} text-muted tabular-nums`}>{vnDate(p.receivedAt ?? p.createdAt)}</td>
                <td className={`${td} ${numeric}`}>{formatCount(pieces(p))}</td>
                <td className={`${td} ${numeric} font-semibold`}>{formatVnd(p.total)}</td>
                <td className={td}>
                  <span className={`pill ${statusPill[p.status]}`}>{t.statuses[p.status]}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <More left={purchases.length - shown} onMore={() => setShown((n) => n + PAGE)} />
      {purchase && <PurchaseDrawer key={purchase.id} purchase={purchase} page={page} supplier={nameOf(purchase.supplierId)} onEdit={() => setEditing(purchase)} onClose={() => setOpened(null)} />}
      {editing && <PurchaseDialog page={page} suppliers={suppliers} purchases={purchases} purchase={editing === 'new' ? undefined : editing} onSaved={setOpened} onClose={() => setEditing(null)} />}
    </div>
  );
}

function PurchaseDrawer({ purchase: p, page, supplier, onEdit, onClose }: { purchase: Purchase; page: StockPage; supplier: string; onEdit: () => void; onClose: () => void }) {
  const [asking, setAsking] = useState<'receive' | 'back' | 'cancel' | null>(null);
  const done = () => setAsking(null);
  const nameOf = (id: string) => page.rows.find((r) => r.id === id)?.name ?? '';
  const cancel = (
    <button type="button" className="btn-quiet-danger min-h-11" onClick={() => setAsking('cancel')}>
      {t.cancel}
    </button>
  );
  return (
    <Drawer
      open
      onClose={onClose}
      title={t.title(p.id)}
      description={supplier}
      width={520}
      testId="purchase-drawer"
      footer={
        p.status === 'draft' ? (
          <>
            <button type="button" className="btn-primary min-h-11 flex-1" onClick={() => setAsking('receive')}>
              {t.receive}
            </button>
            <button type="button" className="btn-secondary min-h-11" onClick={onEdit}>
              {vi.trade.party.change}
            </button>
            {cancel}
          </>
        ) : p.status === 'received' ? (
          <>
            <button type="button" className="btn-secondary min-h-11 flex-1" onClick={() => setAsking('back')} disabled={p.lines.every((l) => l.returned === l.quantity)}>
              {t.giveBack}
            </button>
            {cancel}
          </>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-6 pb-4">
        <p className="flex items-baseline justify-between gap-4">
          <span className="font-display text-[28px] leading-none font-bold text-cobalt tabular-nums">{formatVnd(p.total)}</span>
          <span className={`pill ${statusPill[p.status]}`}>{t.statuses[p.status]}</span>
        </p>
        <ul className="border-t border-line">
          {p.lines.map((l) => (
            <li key={l.goodsId} className="flex items-baseline justify-between gap-4 border-b border-line py-2.5">
              <span className="min-w-0 [overflow-wrap:anywhere]">
                <strong className="font-semibold">{nameOf(l.goodsId)}</strong>
                <span className="block text-note text-muted">{[`${formatCount(l.quantity)} × ${formatVnd(l.price)}`, l.returned > 0 && t.returned(formatCount(l.returned))].filter(Boolean).join(', ')}</span>
              </span>
              <span className="font-semibold whitespace-nowrap tabular-nums">{formatVnd(l.quantity * l.price)}</span>
            </li>
          ))}
          {p.discount > 0 && <Fact label={t.discount}>−{formatVnd(p.discount)}</Fact>}
          {p.extraCost > 0 && <Fact label={t.extraCost}>{formatVnd(p.extraCost)}</Fact>}
          <Fact label={t.created}>{vnDate(p.createdAt)}</Fact>
          {p.receivedAt && <Fact label={t.receivedOn}>{vnDate(p.receivedAt)}</Fact>}
          {p.note && <Fact label={vi.trade.note}>{p.note}</Fact>}
        </ul>
      </div>
      {asking === 'receive' && <ReceiveDialog purchase={p} supplier={supplier} onClose={done} />}
      {asking === 'back' && <GiveBackDialog purchase={p} nameOf={nameOf} onClose={done} />}
      <ConfirmDialog open={asking === 'cancel'} tone="danger" title={t.cancelTitle(p.id)} body={p.status === 'draft' ? t.cancelDraft : t.cancelReceived} confirmLabel={t.cancel} cancelLabel={vi.trade.close} confirmTestId="purchase-cancel" onConfirm={() => window.shopdesk.trade.cancelPurchase(p.id)} onClose={done} />
    </Drawer>
  );
}

function ReceiveDialog({ purchase: p, supplier, onClose }: { purchase: Purchase; supplier: string; onClose: () => void }) {
  const [paid, setPaid] = useState('');
  const [account, setAccount] = useState<Account>('bank');
  const [wrong, setWrong] = useState<string | null>(null);
  async function submit() {
    const amount = amountOr0(paid);
    if (amount === null) return setWrong(vi.trade.badAmount), false;
    await window.shopdesk.trade.receive(p.id, amount > 0 ? { account, amount } : undefined);
    return true;
  }
  return (
    <FormDialog title={t.receiveTitle(p.id)} testId="receive-dialog" save={t.receive} submit={submit} onClose={onClose}>
      <p>{t.receiveBody(formatCount(pieces(p)), formatVnd(p.total), supplier)}</p>
      <div className="grid grid-cols-2 items-start gap-4">
        <AmountField label={t.payNow} value={paid} onValue={(v) => (setPaid(v), setWrong(null))} error={wrong} placeholder="0" />
        <AccountPick label={vi.trade.party.account} value={account} onChange={setAccount} />
      </div>
      <button type="button" className="self-start text-note font-semibold text-cobalt hover:underline" onClick={() => setPaid(String(p.total))}>
        {t.payAll}
      </button>
    </FormDialog>
  );
}

function GiveBackDialog({ purchase: p, nameOf, onClose }: { purchase: Purchase; nameOf: (id: string) => string; onClose: () => void }) {
  const left = p.lines.filter((l) => l.returned < l.quantity);
  const [text, setText] = useState<Record<string, string>>({});
  const [wrong, setWrong] = useState<string | null>(null);
  async function submit() {
    const back = left.map((l) => ({ goodsId: l.goodsId, quantity: text[l.goodsId]?.trim() ? readCount(text[l.goodsId]!) : 0, most: l.quantity - l.returned }));
    if (back.some((b) => b.quantity === null || b.quantity > b.most) || back.every((b) => !b.quantity)) return setWrong(t.badBack), false;
    await window.shopdesk.trade.giveBack(p.id, back.flatMap((b) => (b.quantity ? [{ goodsId: b.goodsId, quantity: b.quantity }] : [])));
    return true;
  }
  return (
    <FormDialog title={t.backTitle(p.id)} testId="give-back-dialog" save={t.giveBack} submit={submit} onClose={onClose}>
      <p className="text-muted">{t.backBody}</p>
      <ul className="border-t border-line">
        {left.map((l) => (
          <li key={l.goodsId} className="grid grid-cols-[1fr_auto_88px] items-center gap-3 border-b border-line py-2">
            <span className="min-w-0 truncate">{nameOf(l.goodsId)}</span>
            <span className="text-note text-muted">{t.atMost(formatCount(l.quantity - l.returned))}</span>
            <input type="text" inputMode="numeric" aria-label={t.backOf(nameOf(l.goodsId))} placeholder="0" value={text[l.goodsId] ?? ''} onChange={(e) => (setText((all) => ({ ...all, [l.goodsId]: e.target.value })), setWrong(null))} className="field text-right tabular-nums" />
          </li>
        ))}
      </ul>
      {wrong && (
        <p role="alert" className="text-note font-semibold text-lacquer">
          {wrong}
        </p>
      )}
    </FormDialog>
  );
}

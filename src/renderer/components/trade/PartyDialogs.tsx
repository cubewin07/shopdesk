import { useState } from 'react';
import type { Account } from '../../../core/cash/types';
import type { PriceList } from '../../../core/stock/types';
import type { Party, PartyKind } from '../../../core/trade/types';
import { vi } from '../../i18n/vi';
import { AmountField } from '../money/AmountField';
import { readAmount } from '../money/amount';
import { formatVnd } from '../overview/format';
import { Select } from '../ui/Select';
import { AccountPick, FormDialog, TextField } from './parts';

const t = vi.trade.party;

/** Adds a supplier or customer, or changes one. */
export function PartyDialog({ kind, party, priceLists, onSaved, onClose }: { kind: PartyKind; party?: Party; priceLists: PriceList[]; onSaved?: (id: string) => void; onClose: () => void }) {
  const [text, setText] = useState({ name: party?.name ?? '', code: party?.code ?? '', phone: party?.phone ?? '', address: party?.address ?? '', note: party?.note ?? '' });
  const [priceListId, setPriceListId] = useState(party?.priceListId ?? '');
  const [active, setActive] = useState(party?.active ?? true);
  const [wrong, setWrong] = useState<{ name?: string; code?: string }>({});
  const set = (k: keyof typeof text) => (v: string) => setText((all) => ({ ...all, [k]: v }));
  async function submit() {
    if (!text.name.trim()) return setWrong({ name: t.nameMissing }), false;
    try {
      const id = await window.shopdesk.trade.saveParty({ kind, ...text, priceListId: priceListId || null, active }, party?.id);
      onSaved?.(id);
      return true;
    } catch (e) {
      if (!String(e).includes('UNIQUE')) throw e;
      setWrong({ code: t.codeTaken });
      return false;
    }
  }
  return (
    <FormDialog title={party ? t.edit[kind] : t.add[kind]} testId="party-dialog" save={vi.trade.save} submit={submit} onClose={onClose}>
      <TextField label={t.name} value={text.name} onValue={set('name')} error={wrong.name} />
      <div className="grid grid-cols-2 items-start gap-4">
        <TextField label={t.phone} value={text.phone} onValue={set('phone')} max={50} />
        <TextField label={t.code} value={text.code} onValue={set('code')} max={50} placeholder={t.codeHint} error={wrong.code} />
      </div>
      <TextField label={t.address} value={text.address} onValue={set('address')} />
      <TextField label={t.note} value={text.note} onValue={set('note')} />
      {kind === 'customer' && priceLists.length > 0 && (
        <label className="flex flex-col gap-1.5">
          <span className="label-sm">{t.priceList}</span>
          <Select value={priceListId} onChange={(e) => setPriceListId(e.target.value)}>
            <option value="">{t.noPriceList}</option>
            {priceLists.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
        </label>
      )}
      <label className="flex min-h-8 items-center gap-2.5">
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-4 w-4 accent-cobalt" />
        {t.active}
      </label>
    </FormDialog>
  );
}

/** Money paid to a supplier, or received from a customer. */
export function PayDialog({ party, onClose }: { party: Party; onClose: () => void }) {
  const [amount, setAmount] = useState(party.debt > 0 ? String(party.debt) : '');
  const [account, setAccount] = useState<Account>('bank');
  const [note, setNote] = useState('');
  const [wrong, setWrong] = useState<string | null>(null);
  async function submit() {
    const read = readAmount(amount);
    if ('error' in read || read.amount === 0) return setWrong('error' in read ? read.error : t.noAmount), false;
    await window.shopdesk.trade.pay(party.id, { account, amount: read.amount }, note);
    return true;
  }
  return (
    <FormDialog title={t.payTitle[party.kind](party.name)} testId="pay-dialog" size="sm" save={t.pay[party.kind]} submit={submit} onClose={onClose}>
      <p className="text-muted">{t.owedNow(formatVnd(party.debt))}</p>
      <AmountField label={t.amount} value={amount} onValue={(v) => (setAmount(v), setWrong(null))} onFocus={(e) => e.target.select()} error={wrong} />
      <AccountPick label={t.account} value={account} onChange={setAccount} />
      <TextField label={t.note} value={note} onValue={setNote} />
    </FormDialog>
  );
}

/** The debt as both sides agree on it; the difference is written with why. */
export function DebtDialog({ party, onClose }: { party: Party; onClose: () => void }) {
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [wrong, setWrong] = useState<{ amount?: string; note?: string }>({});
  async function submit() {
    const read = readAmount(amount);
    const bad = { ...('error' in read && { amount: read.error }), ...(!note.trim() && { note: t.whyMissing }) };
    setWrong(bad);
    if ('error' in read || bad.note) return false;
    await window.shopdesk.trade.setDebt(party.id, read.amount, note);
    return true;
  }
  return (
    <FormDialog title={t.debtTitle(party.name)} testId="debt-dialog" size="sm" save={vi.trade.save} submit={submit} onClose={onClose}>
      <p className="text-muted">{t.owedNow(formatVnd(party.debt))}</p>
      <AmountField label={t.debtShould} value={amount} onValue={setAmount} error={wrong.amount ?? null} />
      <TextField label={t.why} value={note} onValue={setNote} error={wrong.note} />
    </FormDialog>
  );
}

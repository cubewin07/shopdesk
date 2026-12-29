import { useId, useState, type FormEvent } from 'react';
import { PLATFORMS, type Platform, type Shop } from '../../../core/domain';
import { COST_KINDS, type CostInput, type CostKind } from '../../../core/finance/types';
import { vi } from '../../i18n/vi';
import { Dialog } from '../ui/Dialog';
import { SegmentedControl } from '../ui/SegmentedControl';
import { Select } from '../ui/Select';
import { AmountField } from './AmountField';
import { readAmount } from './amount';
import { vnToday } from './cost-item';

const t = vi.money.costs.dialog;
const SPREADS = (['day', 'month'] as const).map((value) => ({ value, label: t.spreads[value] }));
/** What is usually paid once a month. */
const MONTHLY: ReadonlySet<CostKind> = new Set(['rent', 'wages']);

/** `shared`, `platform:shopee` or `shop:<id>`. */
type Owner = string;
const ownerOf = (c: CostInput): Owner => (c.shopId ? `shop:${c.shopId}` : c.platform ? `platform:${c.platform}` : 'shared');
const ownerFields = (o: Owner): Pick<CostInput, 'shopId' | 'platform'> => (o.startsWith('shop:') ? { shopId: o.slice(5) } : o.startsWith('platform:') ? { platform: o.slice(9) as Platform } : {});

interface Props {
  shops: Shop[];
  /** The cost to change; none for a new one. */
  cost?: CostInput;
  /** The platform the page shows, so probably the one this is for. */
  platform?: Platform;
  onSave: (cost: CostInput) => Promise<void>;
  onClose: () => void;
}

export function CostDialog({ shops, cost, platform, onSave, onClose }: Props) {
  const form = useId();
  const [kind, setKind] = useState<CostKind>(cost?.kind ?? 'ads');
  const [text, setText] = useState(cost ? String(cost.amount) : '');
  const [spread, setSpread] = useState<CostInput['spread'] | null>(cost?.spread ?? null);
  const [day, setDay] = useState(cost?.onDay ?? vnToday());
  const [owner, setOwner] = useState<Owner | null>(cost ? ownerOf(cost) : platform ? `platform:${platform}` : null);
  const [note, setNote] = useState(cost?.note ?? '');
  const [error, setError] = useState<{ amount?: string; owner?: string; day?: string }>({});
  const [busy, setBusy] = useState(false);

  // Until chosen: rent and wages by the month, for everything. Ads are asked about, because an ad always runs somewhere.
  const spreadNow = spread ?? (MONTHLY.has(kind) ? 'month' : 'day');
  const ownerNow = owner ?? (kind === 'ads' ? '' : 'shared');

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const read = readAmount(text);
    const wrong = {
      ...('error' in read && { amount: read.error }),
      ...(ownerNow === '' && { owner: t.ownerMissing }),
      ...(!day && { day: t.dayMissing }),
    };
    setError(wrong);
    if ('error' in read || Object.keys(wrong).length > 0) return;
    setBusy(true);
    try {
      await onSave({ kind, amount: read.amount, spread: spreadNow, onDay: spreadNow === 'month' ? `${day.slice(0, 7)}-01` : day, ...ownerFields(ownerNow), ...(note.trim() && { note: note.trim() }) });
      onClose();
    } catch {
      setError({ amount: vi.money.amount.saveFailed });
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={cost ? t.edit : t.add}
      testId="cost-dialog"
      footer={
        <>
          <button type="button" className="btn-secondary min-h-11" onClick={onClose}>
            {vi.money.cancel}
          </button>
          <button type="submit" form={form} className="btn-primary min-h-11" disabled={busy}>
            {t.save}
          </button>
        </>
      }
    >
      <form id={form} onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-4 pb-1">
        <div className="grid grid-cols-2 items-start gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="label-sm">{t.kind}</span>
            <Select value={kind} onChange={(e) => setKind(e.target.value as CostKind)} data-autofocus={cost ? undefined : ''}>
              {COST_KINDS.map((k) => (
                <option key={k} value={k}>
                  {vi.money.costKinds[k]}
                </option>
              ))}
            </Select>
          </label>
          <div className="flex flex-col gap-1.5">
            <AmountField label={t.amount} value={text} onValue={setText} error={error.amount ?? null} placeholder="200k" data-autofocus={cost ? '' : undefined} />
            {!error.amount && <p className="text-[13px] text-muted">{t.zero}</p>}
          </div>
        </div>
        <div className="grid grid-cols-2 items-start gap-4">
          <div className="flex flex-col gap-1.5">
            <span className="label-sm">{t.spread}</span>
            <SegmentedControl testId="cost-spread" ariaLabel={t.spread} value={spreadNow} options={SPREADS} onChange={setSpread} />
          </div>
          <label className="flex flex-col gap-1.5">
            <span className="label-sm">{spreadNow === 'month' ? t.month : t.day}</span>
            {spreadNow === 'month' ? (
              <input type="month" value={day.slice(0, 7)} onChange={(e) => setDay(e.target.value && `${e.target.value}-01`)} className="field" />
            ) : (
              <input type="date" value={day} onChange={(e) => setDay(e.target.value)} className="field" />
            )}
            {error.day ? (
              <span role="alert" className="text-[13px] font-semibold text-lacquer">
                {error.day}
              </span>
            ) : (
              spreadNow === 'month' && <span className="text-[13px] text-muted">{t.monthHint}</span>
            )}
          </label>
        </div>
        <label className="flex flex-col gap-1.5">
          <span className="label-sm">{t.owner}</span>
          <Select value={ownerNow} onChange={(e) => setOwner(e.target.value)} aria-invalid={error.owner !== undefined}>
            {ownerNow === '' && <option value="">{t.pickOwner}</option>}
            <option value="shared">{t.sharedOption}</option>
            {PLATFORMS.map((p) => {
              const mine = shops.filter((s) => s.platform === p);
              return (
                (mine.length > 0 || ownerNow === `platform:${p}`) && (
                  <optgroup key={p} label={vi.platform[p]}>
                    <option value={`platform:${p}`}>{t.platformOption(vi.platform[p])}</option>
                    {mine.map((s) => (
                      <option key={s.id} value={`shop:${s.id}`}>
                        {s.displayName}
                      </option>
                    ))}
                  </optgroup>
                )
              );
            })}
          </Select>
          {error.owner && (
            <span role="alert" className="text-[13px] font-semibold text-lacquer">
              {error.owner}
            </span>
          )}
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="label-sm">{t.note}</span>
          <input type="text" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className="field" />
        </label>
      </form>
    </Dialog>
  );
}

import type { TradeSale } from '../../../core/store-sales/types';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import type { Account } from '../../../core/cash/types';
import { vi } from '../../i18n/vi';
import { Dialog } from '../ui/Dialog';
import { SegmentedControl } from '../ui/SegmentedControl';

const t = vi.trade;
const ACCOUNT_OPTIONS = (['cash', 'bank'] as const).map((value) => ({ value, label: t.accounts[value] }));

export function AccountPick({ label, value, onChange }: { label: string; value: Account; onChange: (a: Account) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="label-sm">{label}</span>
      <SegmentedControl testId="account" ariaLabel={label} value={value} options={ACCOUNT_OPTIONS} onChange={onChange} />
    </div>
  );
}

export function TextField({ label, value, onValue, error = null, max = 500, type = 'text', placeholder }: { label: string; value: string; onValue: (v: string) => void; error?: string | null; max?: number; type?: string; placeholder?: string }) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className="label-sm">{label}</span>
      <input type={type} maxLength={max} value={value} placeholder={placeholder} onChange={(e) => onValue(e.target.value)} aria-invalid={error !== null} className={`field w-full ${error ? 'border-lacquer' : ''}`} />
      {error && (
        <span role="alert" className="text-note font-semibold text-lacquer">
          {error}
        </span>
      )}
    </label>
  );
}

/** A form in a dialog. `submit` returns false when something typed is wrong; a save that fails is said here. */
export function FormDialog({ title, testId, save, size, aside, submit, onClose, children }: { title: string; testId: string; save: string; size?: 'sm' | 'md' | 'lg'; aside?: ReactNode; submit: () => Promise<boolean>; onClose: () => void; children: ReactNode }) {
  const form = useId();
  const [state, setState] = useState<'ready' | 'busy' | 'failed'>('ready');
  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    // A dialog opened from this one is a form inside a form for React.
    e.stopPropagation();
    if (state === 'busy') return;
    setState('busy');
    try {
      if (await submit()) return onClose();
      setState('ready');
    } catch {
      setState('failed');
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      size={size}
      title={title}
      testId={testId}
      footer={
        <>
          <div className="mr-auto">
            {state === 'failed' ? (
              <p role="alert" className="font-semibold text-lacquer">
                {t.failed}
              </p>
            ) : (
              aside
            )}
          </div>
          <button type="button" className="btn-secondary min-h-11" onClick={onClose}>
            {t.close}
          </button>
          <button type="submit" form={form} className="btn-primary min-h-11" disabled={state === 'busy'}>
            {save}
          </button>
        </>
      }
    >
      <form id={form} noValidate onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-4 pb-1">
        {children}
      </form>
    </Dialog>
  );
}

/** One label with its value, in a ruled list. */
export const Fact = ({ label, strong = false, children }: { label: string; strong?: boolean; children: ReactNode }) => (
  <li className="flex justify-between gap-4 border-b border-line py-2.5">
    <span className={strong ? 'font-semibold' : 'text-muted'}>{label}</span>
    <span className={`text-right tabular-nums [overflow-wrap:anywhere] ${strong ? 'font-semibold' : ''}`}>{children}</span>
  </li>
);

export const Unread = () => (
  <p role="alert" className="font-semibold text-lacquer">
    {t.unread}
  </p>
);
export const Loading = () => <div aria-busy="true" className="h-60 animate-pulse rounded-[20px] bg-line-soft motion-reduce:animate-none" />;

/** The stock hasn't been opened: nothing can come in or go out yet. */
export function NeedsStock({ onOpenStock }: { onOpenStock: () => void }) {
  return (
    <section data-testid="needs-stock" className="flex max-w-[68ch] flex-col items-start gap-4 border-t border-line pt-5">
      <p>{t.needsStock}</p>
      <button type="button" className="btn-primary" onClick={onOpenStock}>
        {t.openStock}
      </button>
    </section>
  );
}

/** How a wholesale order's state looks, in the list and on the order. */
export const SALE_PILL: Record<TradeSale['status'], string> = { delivered: 'bg-jade-tint text-jade', undelivered: 'bg-turmeric-tint text-turmeric', cancelled: 'bg-line-soft text-muted' };

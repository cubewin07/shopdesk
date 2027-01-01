import { useState } from 'react';
import { PeriodSpecSchema, vnDate, vnDateStart, type PeriodKind, type PeriodSpec } from '../../../core/stats/period';
import { DAY_MS } from '../../../core/stats/vn-time';
import { vi } from '../../i18n/vi';
import { Dialog } from '../ui/Dialog';
import { SegmentedControl } from '../ui/SegmentedControl';
import { formatCount, vnRange } from './format';

const t = vi.overview;
const COMMON = ['today', 'yesterday', '7d', '30d', 'month'] as const satisfies readonly PeriodKind[];
const OTHER = ['week', 'last_month', 'quarter', 'year'] as const satisfies readonly PeriodKind[];
type Common = (typeof COMMON)[number];
const COMMON_OPTIONS = COMMON.map((value) => ({ value, label: t.periods[value] }));
const isCommon = (kind: PeriodSpec['kind']): kind is Common => (COMMON as readonly string[]).includes(kind);
/** Asks for the dates; never the value itself, so choosing it again always opens the dialog. */
const PICK = 'pick';

type CustomPeriod = Extract<PeriodSpec, { kind: 'custom' }>;
const iso = (t: number) => new Date(t).toISOString();
const sayDates = (p: CustomPeriod): string => vnRange(iso(vnDateStart(p.from)), iso(vnDateStart(p.to) + DAY_MS), iso(Date.now()));

/** The chosen period in words: its name, or its days. */
export const periodName = (p: PeriodSpec): string => (p.kind === 'custom' ? sayDates(p) : t.periods[p.kind]);

/** The five periods the owner uses most, and the rest under Khác, which wears the name of the one that is chosen. */
export function PeriodPicker({ value, onChange }: { value: PeriodSpec; onChange: (p: PeriodSpec) => void }) {
  const [asking, setAsking] = useState(false);
  const other = !isCommon(value.kind);
  const custom = value.kind === 'custom' ? value : null;
  return (
    <div className="flex flex-wrap items-center gap-0.5">
      {/* With one of Khác chosen, none of these is. */}
      <SegmentedControl<Common | ''> testId="overview-period" ariaLabel={t.periodLabel} value={isCommon(value.kind) ? value.kind : ''} options={COMMON_OPTIONS} onChange={(kind) => kind && onChange({ kind })} />
      <span className="relative inline-flex items-center">
        <select
          data-testid="overview-period-other"
          aria-label={t.otherPeriods}
          value={other ? value.kind : ''}
          onChange={(e) => (e.target.value === PICK ? setAsking(true) : onChange({ kind: e.target.value as PeriodKind }))}
          className={`min-h-9 cursor-pointer appearance-none rounded-full py-1 pr-8 pl-4 text-sm font-semibold [field-sizing:content] transition-colors duration-[var(--dur-fast)] ${other ? 'bg-cobalt text-white' : 'bg-transparent text-quiet hover:bg-cobalt-tint hover:text-cobalt'}`}
        >
          {!other && (
            <option value="" disabled hidden>
              {t.other}
            </option>
          )}
          {OTHER.map((kind) => (
            <option key={kind} value={kind}>
              {t.periods[kind]}
            </option>
          ))}
          {custom && <option value="custom">{sayDates(custom)}</option>}
          <option value={PICK}>{custom ? t.dates.again : t.periods.custom}</option>
        </select>
        <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className={`pointer-events-none absolute right-3.5 ${other ? 'text-white' : 'text-quiet'}`}>
          <path d="m6 9 6 6 6-6" />
        </svg>
      </span>
      {asking && (
        <DatesDialog
          start={custom}
          onClose={() => setAsking(false)}
          onChoose={(p) => {
            setAsking(false);
            onChange(p);
          }}
        />
      )}
    </div>
  );
}

/** What is wrong with the chosen days, or null. */
function problem(from: string, to: string, today: string): string | null {
  if (!from || !to) return t.dates.missing;
  if (from > to) return t.dates.order;
  if (to > today) return t.dates.future;
  return PeriodSpecSchema.safeParse({ kind: 'custom', from, to }).success ? null : t.dates.tooLong;
}

function DatesDialog({ start, onClose, onChoose }: { start: CustomPeriod | null; onClose: () => void; onChoose: (p: CustomPeriod) => void }) {
  const today = vnDate(Date.now());
  const [from, setFrom] = useState(start?.from ?? `${today.slice(0, 8)}01`);
  const [to, setTo] = useState(start?.to ?? today);
  const wrong = problem(from, to, today);
  const chosen: CustomPeriod = { kind: 'custom', from, to };
  const field = (label: string, value: string, set: (v: string) => void, first: boolean) => (
    <label className="flex flex-1 flex-col gap-1.5">
      <span className="label-sm">{label}</span>
      <input type="date" value={value} max={today} onChange={(e) => set(e.target.value)} data-autofocus={first || undefined} className="field" />
    </label>
  );
  return (
    <Dialog open onClose={onClose} title={t.dates.title} size="sm" testId="period-dialog">
      <form
        className="flex flex-col gap-4 pb-6"
        onSubmit={(e) => {
          e.preventDefault();
          if (!wrong) onChoose(chosen);
        }}
      >
        <div className="flex gap-3">
          {field(t.dates.from, from, setFrom, true)}
          {field(t.dates.to, to, setTo, false)}
        </div>
        {/* The day and month in words' order, whatever order the computer's own date field uses. */}
        <p role="status" className={`min-h-6 text-sm ${wrong ? 'font-semibold text-lacquer' : 'text-quiet'}`}>
          {wrong ?? t.dates.says(sayDates(chosen), formatCount(Math.round((vnDateStart(to) - vnDateStart(from)) / DAY_MS) + 1))}
        </p>
        <div className="flex justify-end gap-2.5">
          <button type="button" onClick={onClose} className="btn-secondary">
            {t.dates.cancel}
          </button>
          <button type="submit" disabled={wrong !== null} className="btn-primary">
            {t.dates.submit}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

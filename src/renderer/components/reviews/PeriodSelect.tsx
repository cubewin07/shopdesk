import { useState } from 'react';
import { PeriodSpecSchema, vnDate, type PeriodSpec } from '../../../core/stats/period';
import { vi } from '../../i18n/vi';
import { Select } from '../ui/Select';
import { CARE_PERIODS, type CarePeriod } from './period';

const t = vi.care;
type Dates = Extract<PeriodSpec, { kind: 'custom' }>;

/** One list of periods, and two dates when the owner chooses the days. */
export function PeriodSelect({ value, onChange }: { value: CarePeriod; onChange: (p: CarePeriod) => void }) {
  const today = vnDate(Date.now());
  const monthSoFar: Dates = { kind: 'custom', from: `${today.slice(0, 8)}01`, to: today };
  /** What stands in the two fields, also while it makes no period yet. */
  const [dates, setDates] = useState<Dates>(value.kind === 'custom' ? value : monthSoFar);
  const wrong = !PeriodSpecSchema.safeParse(dates).success;
  const change = (d: Dates) => {
    setDates(d);
    if (PeriodSpecSchema.safeParse(d).success) onChange(d);
  };
  return (
    <span className="flex flex-wrap items-center gap-2">
      <Select data-testid="care-period" aria-label={t.period} value={value.kind} onChange={(e) => (e.target.value === 'custom' ? change(wrong ? monthSoFar : dates) : onChange({ kind: e.target.value as Exclude<CarePeriod['kind'], 'custom'> }))}>
        {CARE_PERIODS.map((kind) => (
          <option key={kind} value={kind}>
            {t.periods[kind]}
          </option>
        ))}
      </Select>
      {value.kind === 'custom' && (
        <>
          <input type="date" aria-label={t.from} data-testid="care-from" className="field" max={today} value={dates.from} onChange={(e) => change({ ...dates, from: e.target.value })} />
          <input type="date" aria-label={t.to} data-testid="care-to" className="field" max={today} value={dates.to} onChange={(e) => change({ ...dates, to: e.target.value })} />
          {wrong && (
            <span role="alert" className="text-[13px] font-semibold text-lacquer">
              {t.wrongDates}
            </span>
          )}
        </>
      )}
    </span>
  );
}

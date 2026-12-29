import { useEffect, useState } from 'react';
import { UNUSUAL_CHOICES, type UnusualLimits } from '../../../core/orders/unusual';
import { unusualLimit, unusualOff } from '../../../shared/unusual.vi';
import { vi } from '../../i18n/vi';
import { Select } from '../ui/Select';
import { useToast } from '../ui/Toast';

const t = vi.unusualSettings;
const RULES = Object.keys(unusualLimit) as (keyof UnusualLimits)[];
const OFF = 'off';

/** Cài đặt → Đơn bất thường: from when each rule warns, or not at all. */
export function UnusualSettings() {
  const [limits, setLimits] = useState<UnusualLimits | null>(null);
  const toast = useToast();

  useEffect(() => {
    void window.shopdesk.orders.unusualLimits().then(setLimits);
  }, []);

  const words = (rule: keyof UnusualLimits, n: number | null) => (n === null ? unusualOff : unusualLimit[rule].value(n));
  const change = (rule: keyof UnusualLimits, n: number | null) => {
    if (!limits) return;
    const next = { ...limits, [rule]: n };
    setLimits(next);
    window.shopdesk.orders.setUnusualLimits(next).then(
      () => toast.show({ tone: 'success', title: t.saved(unusualLimit[rule].label, words(rule, n)) }),
      () => {
        setLimits(limits);
        toast.show({ tone: 'error', title: t.failed });
      },
    );
  };

  return (
    <section className="card p-6">
      <h2 className="section-title mb-1">{t.title}</h2>
      <p className="mb-3 text-[13px] leading-relaxed text-muted">{t.intro}</p>
      <ul className="border-t border-line-soft">
        {RULES.map((rule) => (
          <li key={rule} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-line-soft py-2 last:border-b-0">
            <label htmlFor={`unusual-${rule}`} className="text-sm">
              {unusualLimit[rule].label}
            </label>
            <Select
              id={`unusual-${rule}`}
              data-testid={`unusual-${rule}`}
              wrapperClassName="w-[210px]"
              disabled={limits === null}
              value={limits?.[rule] ?? OFF}
              onChange={(e) => change(rule, e.target.value === OFF ? null : Number(e.target.value))}
            >
              {UNUSUAL_CHOICES[rule].map((n) => (
                <option key={n} value={n}>
                  {words(rule, n)}
                </option>
              ))}
              <option value={OFF}>{unusualOff}</option>
            </Select>
          </li>
        ))}
      </ul>
    </section>
  );
}

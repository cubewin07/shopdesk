import { useEffect, useRef, useState } from 'react';
import { ReconcileRulesSchema, type ReconcileRules } from '../../../../core/reconcile/rules';
import { vi } from '../../../i18n/vi';
import { formatCount } from '../../overview/format';

const t = vi.money.reconcile.rules;
const written = (rules: ReconcileRules) => ({ tolerance: formatCount(rules.tolerance), overdueDays: String(rules.overdueDays) });
/** "1.000", "1000" and "1 000" are the same number; anything else is none. */
const read = (text: string): number => (/^\d[\d. ]*$/.test(text.trim()) ? Number(text.replace(/[. ]/g, '')) : NaN);

/** The two rules, changed right where they are used. Saved on Enter or when leaving the field. */
export function RulesLine({ rules, onChanged }: { rules: ReconcileRules; onChanged: () => void }) {
  const [draft, setDraft] = useState(written(rules));
  const [error, setError] = useState<string | null>(null);
  const { tolerance, overdueDays } = rules;
  /** The rules as last saved here, which the report only has once it is read again. */
  const saved = useRef(rules);
  // Each on its own: a new value of one must not wipe what is being typed in the other. Not in an effect: its first run could wipe what was just typed.
  const [shown, setShown] = useState(rules);
  if (shown.tolerance !== tolerance || shown.overdueDays !== overdueDays) {
    setShown(rules);
    setDraft((d) => ({ tolerance: shown.tolerance === tolerance ? d.tolerance : formatCount(tolerance), overdueDays: shown.overdueDays === overdueDays ? d.overdueDays : String(overdueDays) }));
  }
  useEffect(() => {
    saved.current = { ...saved.current, tolerance };
  }, [tolerance]);
  useEffect(() => {
    saved.current = { ...saved.current, overdueDays };
  }, [overdueDays]);

  async function save(key: keyof ReconcileRules) {
    const before = saved.current[key];
    if (read(draft[key]) === before) return setError(null);
    const next = ReconcileRulesSchema.safeParse({ ...saved.current, [key]: read(draft[key]) });
    if (!next.success) return setError(t.invalid[key]);
    setError(null);
    saved.current = next.data;
    await window.shopdesk.reconcile.setRules(next.data).then(onChanged, () => {
      saved.current = { ...saved.current, [key]: before };
      setError(t.failed);
    });
  }
  const field = (key: keyof ReconcileRules, name: string, width: string) => (
    <input
      inputMode="numeric"
      aria-label={name}
      aria-describedby={error ? 'reconcile-rules-error' : undefined}
      data-testid={`rule-${key}`}
      value={draft[key]}
      onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))}
      onBlur={() => void save(key)}
      onKeyDown={(e) => e.key === 'Enter' && void save(key)}
      className={`field mx-1.5 min-h-8 px-2.5 text-right text-[14px] font-semibold tabular-nums ${width}`}
    />
  );
  return (
    <div className="text-[14px] text-muted">
      <p className="flex flex-wrap items-center gap-y-1.5">
        <span className="mr-4 whitespace-nowrap">
          {t.tolerance}
          {field('tolerance', t.toleranceName, 'w-[92px]')}₫.
        </span>
        <span>
          {t.overdue}
          {field('overdueDays', t.overdueName, 'w-[56px]')}
          {t.overdueAfter}
        </span>
      </p>
      {error && (
        <p id="reconcile-rules-error" role="alert" className="mt-1 font-semibold text-lacquer">
          {error}
        </p>
      )}
    </div>
  );
}

import { useState, type KeyboardEvent } from 'react';
import type { OverviewReport } from '../../../core/stats/overview';
import { vi } from '../../i18n/vi';
import type { MoneySection } from '../money/MoneyView';
import { moneyPath, type MoneyPart } from './money';
import { TONE } from './tone';

const t = vi.overview.money;

/** Costs in steps of the one ink, from the goods outwards; what is kept in jade. */
const FILL: Record<MoneyPart, string> = { goods: 'bg-cobalt', fees: 'bg-cost-2', returns: 'bg-cost-3', ads: 'bg-cost-4', operating: 'bg-cost-5', net: 'bg-jade' };

const link = 'rounded font-semibold underline decoration-control underline-offset-4 hover:text-cobalt hover:decoration-cobalt';

/** "Đường tiền": how sales become profit, as one bar with its figures under it; or what is missing to draw it (overview-money design §2, §4). */
export function MoneyPath({ report, everything, onOpenMoney }: { report: OverviewReport; everything: boolean; onOpenMoney: (section: MoneySection) => void }) {
  const [at, setAt] = useState<number | null>(null);
  const p = moneyPath(report, everything);
  const fix = (section: MoneySection) => (
    <button key={section} type="button" onClick={() => onOpenMoney(section)} className={link}>
      {t.fix[section]}
    </button>
  );
  if (p.kind === 'unknown') {
    return (
      <section aria-label={t.title} data-testid="money-unknown" className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6">
          <h2 className="section-title">{p.title}</h2>
          {p.received && <span className="text-[14px] text-muted">{p.received}</span>}
        </div>
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-quiet">
          {p.text}
          {p.fixes.map(fix)}
        </p>
      </section>
    );
  }

  const shown = p.figures.map((f, i) => ({ ...f, i })).filter((f) => f.size > 0);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Escape') return setAt(null);
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const last = p.figures.length - 1;
    setAt((cur) => (cur === null ? (step > 0 ? 0 : last) : Math.min(last, Math.max(0, cur + step))));
  };
  const pointed = at === null ? null : p.figures[at];
  return (
    <section
      role="group"
      tabIndex={0}
      aria-label={`${t.title}. ${t.keys}`}
      data-testid="money-path"
      onKeyDown={onKeyDown}
      onBlur={() => setAt(null)}
      onMouseLeave={() => setAt(null)}
      className="rounded-2xl"
    >
      <div className="flex min-h-7 flex-wrap items-baseline justify-between gap-x-6 gap-y-0.5">
        <h2 data-testid="money-title" className={`section-title ${p.loss ? 'text-lacquer' : ''}`}>
          {p.title}
        </h2>
        {/* Its own line where both do not fit: the bar must not move away from under the pointer. */}
        <span role="status" data-testid="money-readout" className={`min-h-5 text-[14px] max-[1400px]:w-full ${pointed ? 'font-semibold text-ink' : 'text-muted'}`}>
          {pointed ? pointed.readout : p.received}
        </span>
      </div>
      <div aria-hidden="true" data-testid="money-bar" className="mt-2.5 flex h-[30px] gap-0.5 overflow-hidden rounded-full">
        {shown.map((f) => (
          <span
            key={f.part}
            data-testid={`money-bar-${f.part}`}
            onMouseEnter={() => setAt(f.i)}
            style={{ flexGrow: f.size }}
            className={`min-w-[4px] basis-0 transition-opacity duration-[var(--dur-fast)] ${FILL[f.part]} ${at !== null && at !== f.i ? 'opacity-45' : ''}`}
          />
        ))}
      </div>
      {/* Six figures don't fit side by side in the narrow window: two lines of three, so what is kept never stands alone. */}
      <dl className={`mt-3 flex flex-wrap justify-between gap-x-6 gap-y-3 ${p.figures.length > 5 ? 'max-xl:grid max-xl:grid-cols-3' : ''}`}>
        {p.figures.map((f, i) => (
          <div key={f.part} data-testid={`money-${f.part}`} onMouseEnter={() => setAt(i)} className="flex flex-col">
            <dt className="flex items-center gap-[7px] text-[13.5px] whitespace-nowrap text-muted">
              {/* A loss has no part in the bar, so it has no swatch. */}
              {(f.part !== 'net' || !p.loss) && <span aria-hidden="true" className={`h-3 w-3 rounded-[4px] ${FILL[f.part]}`} />}
              {f.label}
            </dt>
            <dd className={`whitespace-nowrap tabular-nums ${f.missing ? 'text-muted' : 'font-bold'} ${f.part === 'net' ? (p.loss ? 'text-lacquer' : 'text-jade') : ''}`}>{f.value}</dd>
            {f.note && <dd className={`text-[13.5px] whitespace-nowrap tabular-nums ${TONE[f.note.tone]}`}>{f.note.text}</dd>}
          </div>
        ))}
      </dl>
      {p.notes.length > 0 && (
        <p data-testid="money-notes" className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[13.5px] leading-relaxed">
          {p.notes.map((n) => (
            <span key={n.text} className={n.warn ? 'font-semibold text-turmeric' : 'text-muted'}>
              {n.text}
              {n.fix && <> {fix(n.fix)}</>}
            </span>
          ))}
        </p>
      )}
    </section>
  );
}

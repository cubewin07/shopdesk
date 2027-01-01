import { useState, type KeyboardEvent } from 'react';
import type { OverviewReport } from '../../../core/stats/overview';
import { vi } from '../../i18n/vi';
import type { MoneySection } from '../money/MoneyView';
import { moneyPath } from './money';
import { TONE } from './tone';

const t = vi.overview.money;

const link = 'rounded font-semibold underline decoration-control underline-offset-4 hover:text-cobalt hover:decoration-cobalt';

/** "Đường tiền": how sales become profit, step by step, each cost starting where the one before it ends; or what is missing to draw it (overview-money design §2, §4). */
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
          <h2 className="part-title">{p.title}</h2>
          {p.received && <span className="text-sm text-muted">{p.received}</span>}
        </div>
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-quiet">
          {p.text}
          {p.fixes.map(fix)}
        </p>
      </section>
    );
  }

  const whole = p.figures.reduce((n, f) => n + f.size, 0);
  let spent = 0;
  const steps = p.figures.map((f) => {
    const from = spent;
    spent += f.size;
    return { ...f, from: `${(from / whole) * 100}%`, width: `${(f.size / whole) * 100}%` };
  });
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
        <h2 data-testid="money-title" className={`part-title ${p.loss ? 'text-lacquer' : ''}`}>
          {p.title}
        </h2>
        {/* Its own line where both do not fit: the bar must not move away from under the pointer. */}
        <span role="status" data-testid="money-readout" className={`min-h-5 text-sm max-[1400px]:w-full ${pointed ? 'font-semibold text-ink' : 'text-muted'}`}>
          {pointed ? pointed.readout : p.received}
        </span>
      </div>
      <dl data-testid="money-bar" className="mt-3 grid grid-cols-[auto_auto_auto_minmax(0,1fr)] gap-x-5 max-xl:gap-x-4">
        {steps.map((f, i) => {
          const net = f.part === 'net';
          const ink = net ? `font-semibold ${p.loss ? 'text-lacquer' : 'text-jade'}` : '';
          return (
            // What is kept stands under a line, like the sum of a bill.
            <div key={f.part} data-testid={`money-${f.part}`} onMouseEnter={() => setAt(i)} className={`col-span-4 grid min-h-9 grid-cols-subgrid items-center ${net ? 'border-t border-control' : ''} ${at === i ? 'bg-cobalt/6' : ''}`}>
              <dt className={`whitespace-nowrap ${ink}`}>{f.label}</dt>
              <dd className={`text-right whitespace-nowrap tabular-nums ${f.missing ? 'text-muted' : ink}`}>{f.value}</dd>
              <dd className={`text-note whitespace-nowrap tabular-nums ${f.note ? TONE[f.note.tone] : ''}`}>{f.note?.text}</dd>
              <span aria-hidden="true" className="pl-3">
                {f.size > 0 && <span data-testid={`money-bar-${f.part}`} className={`block h-3 min-w-[3px] rounded-[3px] ${net ? 'bg-jade' : 'bg-cost'}`} style={{ marginLeft: f.from, width: f.width }} />}
              </span>
            </div>
          );
        })}
      </dl>
      {p.notes.length > 0 && (
        <p data-testid="money-notes" className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-note leading-relaxed">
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

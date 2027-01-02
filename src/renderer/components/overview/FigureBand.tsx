import type { ReactNode } from 'react';
import { vi } from '../../i18n/vi';
import { metricName, type Metric } from './metric';
import type { Sales } from './sales';
import { TONE, TONE_INK } from './tone';

const t = vi.overview;

/** The period in one line, sales first. Choosing a figure draws it in the chart below. */
export function FigureBand({ sales: s, metric, onMetric }: { sales: Sales; metric: Metric; onMetric: (m: Metric) => void }) {
  return (
    <section aria-label={t.sales.band}>
      <div role="group" aria-label={t.sales.bandKeys} className="grid grid-cols-[minmax(0,2.3fr)_repeat(5,minmax(0,1fr))] grid-rows-[auto_auto_1fr] border-y border-line max-xl:grid-cols-5 max-xl:grid-rows-none">
        <Cell id="revenue" on={metric === 'revenue'} onMetric={onMetric} className="max-xl:col-span-5 max-xl:border-b max-xl:border-line-soft">
          <span data-testid="overview-revenue" className={`mt-0.5 font-display leading-[1.1] font-bold tracking-tight text-cobalt ${s.money ? 'text-[44px] whitespace-nowrap' : 'text-[30px]'}`}>
            {s.headline}
          </span>
          {(s.detail || s.change) && (
            <span className="mt-1 text-sm text-balance text-quiet">
              {s.detail}
              {s.change && (
                <span data-testid="overview-change">
                  <strong className={`font-semibold ${TONE_INK[s.change.tone]}`}>{s.change.text}</strong>
                  {s.change.than}
                </span>
              )}
            </span>
          )}
        </Cell>
        {s.figures.map((f, i) => (
          <Cell key={f.id} id={f.id} on={metric === f.id} onMetric={onMetric} className={`border-l border-line-soft ${i === 0 ? 'max-xl:border-l-0' : ''}`}>
            <span className="mt-1 text-xl font-semibold whitespace-nowrap">{f.value}</span>
            {f.note && <span className={`text-note ${TONE[f.note.tone]}`}>{f.note.text}</span>}
          </Cell>
        ))}
      </div>
      {s.missing && (
        <p data-testid="overview-coverage" className="mt-2.5 text-note text-turmeric">
          {s.missing}
        </p>
      )}
    </section>
  );
}

function Cell({ id, on, onMetric, className, children }: { id: Metric; on: boolean; onMetric: (m: Metric) => void; className: string; children: ReactNode }) {
  return (
    <button
      type="button"
      data-testid={`figure-${id}`}
      aria-pressed={on}
      onClick={() => onMetric(id)}
      className={`relative row-span-3 grid min-w-0 grid-rows-subgrid items-baseline gap-y-0 px-4 pt-3 pb-3.5 text-left transition-colors duration-[var(--dur-fast)] max-xl:px-3 ${on ? 'bg-cobalt-tint/60' : 'hover:bg-paper'} ${className}`}
    >
      <span className={`text-note whitespace-nowrap max-xl:whitespace-normal ${on ? 'text-cobalt' : 'text-muted'}`}>{metricName(id)}</span>
      {children}
      {/* The chosen one is marked like the open tab above. */}
      {on && <span aria-hidden="true" className="absolute inset-x-0 -bottom-px h-[3px] bg-cobalt" />}
    </button>
  );
}

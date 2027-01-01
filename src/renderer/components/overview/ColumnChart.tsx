import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { axisTop } from './format';

export interface ChartColumn {
  key: string;
  /** Null when it isn't known, or still to come. */
  value: number | null;
  /** The same stretch one period earlier. */
  before?: number | null;
}
/** A word under the plot. `at` runs from 0 to 1. A minor one gives way in the narrow window. */
export interface ChartMark {
  at: number;
  text: string;
  minor?: boolean;
}

/** The period before as an SVG path, one unit wide per column: a level on each, a little wider than the column. Nothing where it isn't known, nor on the line the columns stand on. */
export function beforeLevels(columns: readonly ChartColumn[], y: (value: number) => number): string {
  return columns.flatMap((c, i) => (!c.before ? [] : [`M${i + 0.1} ${y(c.before)}h0.8`])).join('');
}

/** Which column is pointed at, with the mouse or the arrow keys. */
export function useColumnSpot(count: number) {
  const [spot, setSpot] = useState<number | null>(null);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Escape') return setSpot(null);
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    setSpot((cur) => (cur === null ? (step > 0 ? 0 : count - 1) : Math.min(count - 1, Math.max(0, cur + step))));
  };
  return { spot, setSpot, group: { role: 'group', tabIndex: 0, onKeyDown, onBlur: () => setSpot(null), onMouseLeave: () => setSpot(null) } as const };
}

/**
 * How much, over time: ShopDesk's one column chart. The scale stands left of the plot, the highest column
 * carries its figure, and the period before is a level on each column. Everything else is said when a column is pointed at.
 * It is `height` tall, or with `fill` as tall as what stands beside it, up to `fill`.
 */
export function ColumnChart({ columns, marks, height, fill, format, spot, onSpot, testId, tip, children }: { columns: ChartColumn[]; marks: ChartMark[]; height: number; fill?: number; format: (n: number) => string; spot: number | null; onSpot: (i: number) => void; testId: string; /** Stands beside the column pointed at. */ tip?: ReactNode; /** Drawn on the line the columns stand on. */ children?: ReactNode }) {
  const top = axisTop(Math.max(0, ...columns.flatMap((c) => [c.value ?? 0, c.before ?? 0])));
  const peak = columns.reduce((best, c, i) => ((c.value ?? 0) > (columns[best]?.value ?? 0) ? i : best), 0);
  const pct = (v: number | null | undefined) => (v && top ? (v / top) * 100 : 0);
  // Half an order or half a buyer is no mark on a scale.
  const ticks = top === 0 ? [0] : top >= 1000 || top % 2 === 0 ? [0, top / 2, top] : [0, top];
  const n = columns.length;
  const before = top ? beforeLevels(columns, (v) => 100 - pct(v)) : '';
  return (
    // Above the plot the highest column still has room for its own figure, and the dates stand right below it.
    <div className="grid flex-1 grid-cols-[auto_minmax(0,1fr)] gap-x-3 pt-[22px] text-note text-muted tabular-nums" style={{ gridTemplateRows: `minmax(${height}px, 1fr) 24px`, maxHeight: (fill ?? height) + 46 }}>
      <div aria-hidden="true" className="relative">
        {/* Holds the column as wide as its widest word. */}
        <span className="invisible">{ticks.map((v) => <span key={v} className="block h-0 whitespace-nowrap">{format(v)}</span>)}</span>
        {ticks.map((v) => (
          <span key={v} className="absolute left-0 translate-y-1/2 whitespace-nowrap" style={{ bottom: `${pct(v)}%` }}>{format(v)}</span>
        ))}
      </div>
      <div className="relative flex">
        {ticks.filter((v) => v > 0).map((v) => (
          <span key={v} aria-hidden="true" className="absolute inset-x-0 border-t border-line-soft" style={{ bottom: `${pct(v)}%` }} />
        ))}
        {columns.map((c, i) => (
          <span key={c.key} data-testid={`${testId}-${i}`} onMouseEnter={() => onSpot(i)} className={`relative flex-1 ${spot === i ? 'bg-cobalt/6' : ''}`}>
            {pct(c.value) > 0 && (
              <span
                data-testid="column"
                className={`absolute bottom-0 left-1/2 min-h-0.5 w-[62%] max-w-[22px] -translate-x-1/2 rounded-t-[3px] transition-colors duration-[var(--dur-fast)] ${spot !== null && spot !== i ? 'bg-cost' : 'bg-cobalt'}`}
                style={{ height: `${pct(c.value)}%` }}
              />
            )}
            {i === peak && c.value !== null && c.value > 0 && (
              <span
                data-testid="column-peak"
                className={`absolute z-10 rounded-sm bg-sheet px-1 font-semibold whitespace-nowrap text-ink ${i < n * 0.08 ? 'left-0' : i >= n * 0.92 ? 'right-0' : 'left-1/2 -translate-x-1/2'}`}
                style={{ bottom: `calc(${Math.max(pct(c.value), pct(c.before))}% + 3px)` }}
              >
                {format(c.value)}
              </span>
            )}
          </span>
        ))}
        {before && (
          <svg aria-hidden="true" viewBox={`0 0 ${n} 100`} preserveAspectRatio="none" fill="none" className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
            {/* A pale edge keeps a level apart from the column it crosses. */}
            <path d={before} vectorEffect="non-scaling-stroke" strokeWidth="4" className="stroke-sheet" />
            <path data-testid="column-before" d={before} vectorEffect="non-scaling-stroke" strokeWidth="2" className="stroke-sky" />
          </svg>
        )}
        {children ?? <Baseline />}
        {spot !== null && tip}
      </div>
      <div aria-hidden="true" className="relative col-start-2 h-6 pt-1">
        {marks.map((m) => (
          <span key={m.at} className={`absolute whitespace-nowrap ${m.at === 0 ? '' : m.at === 1 ? '-translate-x-full' : '-translate-x-1/2'} ${m.minor ? 'max-xl:hidden' : ''}`} style={{ left: `${m.at * 100}%` }}>
            {m.text}
          </span>
        ))}
      </div>
    </div>
  );
}

/** The line columns stand on, dotted for as long as ShopDesk doesn't know them. `unknown` runs from 0 to 1. */
export function Baseline({ unknown = 0 }: { unknown?: number }) {
  const split = `${unknown * 100}%`;
  return (
    <>
      {unknown > 0 && <span data-testid="lane-unknown" className="absolute bottom-0 left-0 border-t-2 border-dotted border-control" style={{ width: split }} />}
      {unknown < 1 && <span className="absolute right-0 bottom-0 h-px bg-control" style={{ left: split }} />}
    </>
  );
}

import type { ReactNode } from 'react';

export interface TipLine {
  /** Names the value: what it is, and the mark it has in the chart. */
  name?: string;
  mark?: string;
  value: string;
}

/**
 * What a column stands for, beside the column pointed at: on its right in the first half of the plot, on its left in the second,
 * so it never leaves the plot or covers its own column. A low row has no room beside it: there it stands `above`.
 * A screen reader hears the chart's readout instead.
 */
export function ChartTip({ testId, slot, of, title, lines, above = false }: { testId: string; slot: number; of: number; title: string; lines: readonly TipLine[]; above?: boolean }) {
  const right = slot < of / 2;
  const edge = `calc(${((right ? slot + 1 : of - slot) / of) * 100}% + 6px)`;
  // As far along the tip as along the plot: over its column, and inside both ends.
  const along = ((slot + 0.5) / of) * 100;
  return (
    <div
      aria-hidden="true"
      data-testid={testId}
      className={`pointer-events-none absolute z-20 w-max rounded-xl border border-line bg-white px-3 py-2 text-note text-ink shadow-raise ${above ? 'bottom-full mb-1' : 'top-2'}`}
      style={above ? { left: `${along}%`, transform: `translateX(-${along}%)` } : right ? { left: edge } : { right: edge }}
    >
      <p className="text-muted">{title}</p>
      <div className="grid grid-cols-[auto_auto] gap-x-5 tabular-nums">
        {lines.map((l) => (
          <p key={`${l.name}${l.value}`} className={`col-span-2 grid grid-cols-subgrid ${l.name ? '' : 'font-semibold'}`}>
            {l.name && <Key mark={l.mark}>{l.name}</Key>}
            <span className={l.name ? 'text-right font-semibold' : 'col-span-2'}>{l.value}</span>
          </p>
        ))}
      </div>
    </div>
  );
}

/** A name with the mark it has in the chart. */
export function Key({ mark, children }: { mark?: string; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      {mark && (
        <span aria-hidden="true" className="flex w-3.5 justify-center">
          <span className={mark} />
        </span>
      )}
      {children}
    </span>
  );
}

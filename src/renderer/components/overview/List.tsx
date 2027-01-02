import type { ReactNode } from 'react';

/** Từng shop and So các sàn stand below each other: the same two columns first. */
export const NAME_COLUMN = 'w-[228px] max-xl:w-[184px]';
export const SALES_COLUMN = 'w-[148px] max-xl:w-[136px]';

/** A titled, ruled list, or one sentence when it has nothing to show. `note` says once what holds for every row. `quiet`: a part of Tổng quan, where the figures speak before the titles. */
export function List({ title, quiet = false, note, aside, empty, children }: { title: string; quiet?: boolean; note?: string; aside?: ReactNode; empty: string | null; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 className={quiet ? 'part-title' : 'section-title'}>{title}</h2>
        {aside}
      </div>
      {note && <p className="mb-1 max-w-[76ch] text-note text-muted">{note}</p>}
      {empty ? <p className="border-t border-line pt-3 text-muted">{empty}</p> : <ul className={`border-t border-line ${quiet ? '[&>li:last-child]:border-b-0' : ''}`}>{children}</ul>}
    </section>
  );
}

/** How large a row is beside the largest one. The number next to it says it exactly, so it has no track and no scale. `thin` in Tổng quan, which has many. */
export function ShareBar({ share, thin = false }: { share: number; thin?: boolean }) {
  return (
    <span aria-hidden="true" className="w-[112px] shrink-0">
      <span className={`block ${thin ? 'h-1.5' : 'h-2'} rounded-r-[4px] rounded-l-[1px] bg-cobalt`} style={{ width: `max(2px, ${share * 100}%)` }} />
    </span>
  );
}

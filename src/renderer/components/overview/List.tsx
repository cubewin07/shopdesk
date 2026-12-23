import type { ReactNode } from 'react';

/** A titled, ruled list, or one sentence when it has nothing to show. */
export function List({ title, aside, empty, children }: { title: string; aside?: ReactNode; empty: string | null; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 className="section-title">{title}</h2>
        {aside}
      </div>
      {empty ? <p className="border-t border-line pt-3 text-muted">{empty}</p> : <ul className="border-t border-line">{children}</ul>}
    </section>
  );
}

/** How large a row is beside the largest one. The number next to it says it exactly. */
export function ShareBar({ share }: { share: number }) {
  return (
    <span aria-hidden="true" className="h-2.5 w-[96px] shrink-0 rounded-full bg-line-soft">
      <span className="block h-full rounded-full bg-cobalt" style={{ width: `${share * 100}%` }} />
    </span>
  );
}

import { useEffect, useState, type RefObject } from 'react';
import { vi } from '../../i18n/vi';
import type { Sales } from './sales';
import { TONE } from './tone';

const t = vi.overview.where;

/** True once `ref` is scrolled out of sight. */
function usePassed(ref: RefObject<HTMLElement | null>): boolean {
  const [passed, setPassed] = useState(false);
  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === 'undefined') return;
    const watch = new IntersectionObserver(([e]) => setPassed(!e!.isIntersecting));
    watch.observe(ref.current);
    return () => watch.disconnect();
  }, [ref]);
  return passed;
}

/** Further down a long page: which period and shops are being read, what they sold, and the way back to change them. Only there once `header` is out of sight. */
export function WhereBar({ header, period, scope, sales }: { header: RefObject<HTMLElement | null>; period: string; scope: string; sales: Sales }) {
  const passed = usePassed(header);
  const back = () => {
    header.current?.scrollIntoView({ block: 'center' });
    header.current?.querySelector<HTMLElement>('[role="radio"][tabindex="0"]')?.focus({ preventScroll: true });
  };
  return (
    // No height of its own, so nothing moves when it comes.
    <div className="sticky -top-0.5 z-30 -mx-10 h-0 max-xl:-mx-7">
      {passed && (
        <section aria-label={t.label} data-testid="where-bar" className="flex h-[50px] animate-[fade-in_var(--dur-med)_var(--ease-out)_both] items-center gap-x-5 border-b border-line bg-sheet px-10 text-sm max-xl:px-7">
          <p className="min-w-0 truncate">
            <strong className="font-semibold">{period}</strong>
            <span className="text-muted">, {scope}</span>
          </p>
          <p className="ml-auto whitespace-nowrap tabular-nums">
            <strong className="font-semibold text-cobalt">{sales.headline}</strong>
            {sales.change && <span className={`ml-2 ${TONE[sales.change.tone]}`}>{sales.change.text}</span>}
          </p>
          <button type="button" onClick={back} className="shrink-0 rounded font-semibold text-quiet underline decoration-control underline-offset-4 hover:text-cobalt hover:decoration-cobalt">
            {t.change}
          </button>
        </section>
      )}
    </div>
  );
}

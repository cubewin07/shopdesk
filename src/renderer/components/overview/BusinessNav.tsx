import { vi } from '../../i18n/vi';
import { Kbd } from '../ui/Kbd';

const t = vi.business;
/** The parts of Tổng quan, as they are read: today, what there is, what comes in, what goes out, what became of each order, the money (stock-and-trade design §1, order-tracking design §6). */
export const PARTS = ['today', 'stock', 'purchases', 'wholesale', 'track', 'money'] as const;
export type Part = (typeof PARTS)[number];
/** Thu chi had ⌘0 when it was a page of its own. */
export const PART_KEYS: Partial<Record<Part, string>> = { money: '0' };

export function BusinessNav({ part, onPart }: { part: Part; onPart: (part: Part) => void }) {
  return (
    <nav aria-label={t.label} className="mx-auto w-full max-w-[1320px] px-10 pt-5 max-xl:px-7">
      <ul className="flex flex-wrap gap-x-7 border-b border-line">
        {PARTS.map((p) => (
          <li key={p}>
            <button
              type="button"
              data-testid={`part-${p}`}
              aria-current={p === part ? 'page' : undefined}
              aria-keyshortcuts={PART_KEYS[p] && `Meta+${PART_KEYS[p]}`}
              onClick={() => onPart(p)}
              className={`group -mb-px flex min-h-11 items-center gap-2 border-b-[3px] font-display text-xl font-semibold transition-colors duration-[var(--dur-fast)] ${
                p === part ? 'border-cobalt text-cobalt' : 'border-transparent text-quiet hover:text-cobalt'
              }`}
            >
              {t.parts[p]}
              {PART_KEYS[p] && p !== part && (
                <span aria-hidden="true" className="hidden font-sans group-hover:inline group-focus-visible:inline">
                  <Kbd>{`⌘${PART_KEYS[p]}`}</Kbd>
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

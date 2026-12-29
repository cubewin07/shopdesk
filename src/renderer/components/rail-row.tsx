/** One size for every page, shop and link in the rail; a little lower in a short window, and lower still in the smallest one, so everything fits. */
export const RAIL_ROW =
  'group relative flex min-h-[42px] w-full items-center gap-3 rounded-full border-2 pr-2 pl-2.5 text-left text-[15px] transition-colors duration-[var(--dur-fast)] [@media(min-height:641px)_and_(max-height:760px)]:min-h-9 [@media(max-height:640px)]:min-h-8';

/** Air between rows. */
export const RAIL_LIST = 'flex flex-col gap-1 [@media(max-height:760px)]:gap-0.5';

/** The open page or shop gets the tray's own rim. */
export function railRowTone(on: boolean): string {
  return on ? 'border-cobalt bg-sheet font-bold text-cobalt' : 'border-transparent font-medium text-ink hover:bg-table-deep';
}

export function RailIcon({ path }: { path: string }) {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
      <path d={path} />
    </svg>
  );
}

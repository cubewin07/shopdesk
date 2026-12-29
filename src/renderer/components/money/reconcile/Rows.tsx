import { useState, type ReactNode } from 'react';
import type { Shop } from '../../../../core/domain';
import { vi } from '../../../i18n/vi';
import { formatCount } from '../../overview/format';
import { List } from '../../overview/List';
import { PlatformBadge } from '../../PlatformBadge';

const t = vi.money.reconcile;
const FIRST = 10;

/** A ruled list that starts with its first rows and opens to the rest. */
export function LongList<T>({ title, aside, empty, items, row }: { title: string; aside?: ReactNode; empty: string | null; items: readonly T[]; row: (item: T, index: number) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const hidden = open ? 0 : Math.max(0, items.length - FIRST);
  return (
    <div className="flex flex-col items-start gap-2 [&>section]:w-full">
      <List title={title} aside={aside} empty={items.length ? null : empty}>
        {items.slice(0, items.length - hidden).map(row)}
      </List>
      {hidden > 0 && (
        <button type="button" onClick={() => setOpen(true)} className="min-h-9 rounded-full px-1 font-semibold text-cobalt hover:underline">
          {t.list.more(formatCount(hidden))}
        </button>
      )}
    </div>
  );
}

/** One line of a list: whose it is, what it says, and its amount. With `onOpen` the whole line opens it. */
export function MoneyRow({ shop, title, beside, says, amount, under, tone = 'plain', onOpen, testId }: { shop?: Shop; title: string; beside?: string; says?: ReactNode; amount: string; under?: string | null; tone?: 'plain' | 'bad'; onOpen?: () => void; testId?: string }) {
  const body = (
    <>
      {shop && (
        <span className="shrink-0" title={shop.displayName}>
          <PlatformBadge platform={shop.platform} size="sm" />
          <span className="sr-only">{shop.displayName}</span>
        </span>
      )}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-baseline gap-2.5">
          <span className="min-w-0 truncate font-semibold" title={title}>
            {title}
          </span>
          {beside && <span className="shrink-0 text-[13.5px] text-muted">{beside}</span>}
        </span>
        {says && <span className="text-[14px] text-quiet [overflow-wrap:anywhere]">{says}</span>}
      </span>
      <span className="flex shrink-0 flex-col items-end">
        <span className={`font-bold whitespace-nowrap tabular-nums ${tone === 'bad' ? 'text-lacquer' : ''}`}>{amount}</span>
        {under && <span className="text-[13.5px] whitespace-nowrap text-muted tabular-nums">{under}</span>}
      </span>
      {onOpen && (
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-ink">
          <path d="m9 6 6 6-6 6" />
        </svg>
      )}
    </>
  );
  const line = 'flex w-full items-center gap-3.5 py-2.5 text-left';
  return (
    <li data-testid={testId} className="border-b border-line">
      {onOpen ? (
        <button type="button" onClick={onOpen} className={`${line} transition-colors duration-[var(--dur-fast)] hover:bg-cobalt-tint`}>
          {body}
        </button>
      ) : (
        <div className={line}>{body}</div>
      )}
    </li>
  );
}

/** One line of a sum: what it is, and how much. */
export function SumLine({ label, value, strong = false, tone = 'plain' }: { label: string; value: string; strong?: boolean; tone?: 'plain' | 'bad' | 'muted' }) {
  return (
    <div className={`flex items-baseline justify-between gap-4 py-1.5 ${strong ? 'border-t border-line font-bold' : ''}`}>
      <dt className={strong ? '' : 'text-quiet'}>{label}</dt>
      <dd className={`text-right tabular-nums ${tone === 'bad' ? 'text-lacquer' : tone === 'muted' ? 'font-normal text-muted' : ''}`}>{value}</dd>
    </div>
  );
}

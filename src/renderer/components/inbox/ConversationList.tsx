import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { Shop } from '../../../core/domain';
import type { InboxItem } from '../../../core/inbox/inbox-store';
import { vi } from '../../i18n/vi';
import { normalizeVi } from '../../text/normalize';
import { ScopeSelect } from '../ScopeSelect';
import { inScope, type ShopScope } from '../shop-scope';
import { ConversationRow } from './ConversationRow';
import { ListNotes } from './ListNotes';
import { listSections } from './list-sections';
import { sumCounts, type CountsByShop } from './list-state';
import { messageBody } from './message-body';

interface Props {
  items: InboxItem[];
  shops: Shop[];
  /** Exact counts; without them, those of the loaded chats. */
  counts?: CountsByShop;
  scope: ShopScope;
  onScope: (scope: ShopScope) => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onOpenShop?: (shopId: string) => void;
  now?: number;
}

/** Answered chats shown at first, and how many more each time. */
const PAGE = 30;

const LINK = 'min-h-10 px-3 text-left text-sm text-cobalt hover:underline';

/** One list of every shop's chats, with the buyers who wait on top. */
export function ConversationList({ items, shops, counts, scope, onScope, selectedId, onSelect, onOpenShop, now }: Props) {
  const t = vi.inbox;
  const [liveNow, setLiveNow] = useState(() => Date.now());
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [othersOpen, setOthersOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  useEffect(() => {
    if (now !== undefined) return;
    const id = setInterval(() => setLiveNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, [now]);
  useEffect(() => {
    if (!selectedId) return;
    rowRefs.current.get(selectedId)?.scrollIntoView?.({ block: 'nearest' });
  }, [selectedId]);

  const effectiveNow = now ?? liveNow;
  const inView = shops.filter((s) => inScope(s, scope));
  const shopById = new Map(inView.map((s) => [s.id, s]));
  const mine = items.filter((it) => shopById.has(it.shopId));
  const exact = counts && sumCounts(counts, inView);
  const waitingCount = exact ? exact.needs_reply + exact.waiting_owner : listSections(mine, effectiveNow).waiting.length;

  const q = normalizeVi(query);
  const matching = q ? mine.filter((it) => normalizeVi(it.buyerName).includes(q) || normalizeVi(messageBody(it.lastKind, it.lastText)).includes(q)) : mine;
  const { waiting, answered, others } = listSections(matching, effectiveNow);
  // The open chat is always among the rows, however far down it stands.
  const limit = q ? answered.length : Math.max(shown, answered.findIndex((it) => it.id === selectedId) + 1);
  const answeredRows = answered.slice(0, limit);
  const showOthers = q !== '' || othersOpen || others.some((it) => it.id === selectedId);
  const otherRows = showOthers ? others : [];
  const rows = [...waiting, ...answeredRows, ...otherRows];
  const found = rows.length > 0 || others.length > 0;
  const older = !q && !scope.startsWith('shop:') && mine.length > 0 && (exact?.all ?? 0) > mine.length;

  function onListKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.metaKey || e.ctrlKey || e.altKey || rows.length === 0) return;
    const isDown = e.key === 'ArrowDown' || e.key === 'j';
    const isUp = e.key === 'ArrowUp' || e.key === 'k';
    if (!isDown && !isUp) return;

    e.preventDefault();
    const idx = rows.findIndex((it) => it.id === selectedId);
    const nextIdx = isDown ? (idx === -1 ? 0 : Math.min(idx + 1, rows.length - 1)) : idx === -1 ? rows.length - 1 : Math.max(idx - 1, 0);
    const nextId = rows[nextIdx]!.id;
    onSelect(nextId);
    rowRefs.current.get(nextId)?.focus({ preventScroll: true });
  }

  const section = (title: ReactNode, chats: InboxItem[], after?: ReactNode) =>
    (chats.length > 0 || after) && (
      <section>
        {title && <h2 className="sticky top-0 z-10 flex items-baseline gap-2 bg-sheet px-3 pt-4 pb-2 text-sm font-semibold text-ink">{title}</h2>}
        <ul className="flex flex-col">
          {chats.map((it) => (
            // A hairline between buyers, except beside the open one, whose highlight parts them already.
            <li key={it.id} data-selected={selectedId === it.id || undefined} className="relative before:absolute before:inset-x-3 before:top-0 before:h-px before:bg-line-soft first:before:hidden data-selected:before:hidden [[data-selected]+&]:before:hidden">
              <ConversationRow
                item={it}
                shop={shopById.get(it.shopId)}
                selected={selectedId === it.id}
                now={effectiveNow}
                onSelect={onSelect}
                buttonRef={(el) => {
                  if (el) rowRefs.current.set(it.id, el);
                  else rowRefs.current.delete(it.id);
                }}
              />
            </li>
          ))}
        </ul>
        {after}
      </section>
    );

  // Everything starts 24px in, like the chat beside it; a row's highlight hangs 12px outside that, and the scrollbar has the last 12.
  return (
    <div className="flex w-[400px] shrink-0 flex-col border-r border-line-soft max-xl:w-[364px]">
      <div className="flex h-[76px] shrink-0 items-center gap-2 px-6">
        <div className="relative flex min-w-0 flex-1 items-center">
          <input
            type="text"
            data-testid="inbox-search"
            aria-label={t.searchPlaceholder}
            placeholder={t.searchShort}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Escape' || !query) return;
              e.preventDefault();
              setQuery('');
            }}
            className="field-soft min-h-10 w-full py-1.5 pr-9 pl-4 text-sm"
          />
          {query.length > 0 && (
            <button
              type="button"
              data-testid="inbox-search-clear"
              aria-label={t.clearSearch}
              onClick={() => setQuery('')}
              className="absolute right-2 flex h-6 w-6 items-center justify-center rounded-md text-sm text-muted transition-colors duration-[var(--dur-fast)] hover:bg-paper hover:text-ink"
            >
              ×
            </button>
          )}
        </div>
        {shops.length > 1 && (
          <div ref={pickerRef} className="flex w-[148px] shrink-0">
            <ScopeSelect testId="inbox-scope" shops={shops} scope={scope} onScope={onScope} allLabel={t.allShops} wrapperClassName="w-full" className={`border-transparent bg-paper min-h-10 truncate py-1.5 pl-4 text-sm ${scope === 'all' ? '' : 'bg-cobalt-tint font-semibold text-cobalt'}`} />
          </div>
        )}
      </div>
      <ListNotes shops={inView} allShops={shops} statuses={['needs_login', 'degraded']} onOpenShop={onOpenShop} />
      <div data-testid="inbox-list" role="group" aria-label={vi.tabs.inbox} tabIndex={0} onKeyDown={onListKeyDown} className="relative flex flex-1 flex-col overflow-y-auto pb-3 pl-3 [scrollbar-gutter:stable] focus:outline-none">
        {!found && (
          <div className="flex flex-col items-start gap-2 px-3 pt-4 text-sm text-muted">
            <span>{q ? t.noSearchResults : t.empty}</span>
            {q && (
              <button type="button" onClick={() => setQuery('')} className="font-semibold text-cobalt hover:underline">
                {t.clearSearch}
              </button>
            )}
          </div>
        )}
        {section(
          <>
            {t.sections.waiting}
            <span data-testid="inbox-waiting-count" className="font-normal text-muted tabular-nums">
              {q ? waiting.length : waitingCount}
            </span>
          </>,
          waiting,
        )}
        {section(
          t.sections.answered,
          answeredRows,
          answered.length > limit && (
            <button type="button" data-testid="inbox-more" onClick={() => setShown(limit + PAGE)} className={LINK}>
              {t.shops.more(answered.length - limit)}
            </button>
          ),
        )}
        {older && (
          <button type="button" data-testid="inbox-older" onClick={() => pickerRef.current?.querySelector('select')?.focus()} className={LINK}>
            {t.shops.older}
          </button>
        )}
        {others.length > 0 && (
          <section className="mt-4">
            <button type="button" data-testid="inbox-others" aria-expanded={showOthers} onClick={() => setOthersOpen((v) => !v)} className="flex min-h-10 w-full items-center gap-2 rounded-[16px] px-3 text-left text-sm font-semibold hover:bg-paper">
              <span>{t.sections.others}</span>
              <span className="flex-1 font-normal text-muted tabular-nums">{others.length}</span>
              <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className={`text-muted ${showOthers ? '' : '-rotate-90'}`}>
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>
            {section(null, otherRows)}
          </section>
        )}
        {!q && <ListNotes shops={inView} allShops={shops} statuses={['paused', 'web_only']} onOpenShop={onOpenShop} />}
      </div>
    </div>
  );
}

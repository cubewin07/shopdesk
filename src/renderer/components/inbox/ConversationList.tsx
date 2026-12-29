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

/** Who waits for an answer (drafts to approve among them), or every chat with those on top. */
export type ListTab = 'needs_reply' | 'all';
const TABS: ListTab[] = ['needs_reply', 'all'];

interface Props {
  items: InboxItem[];
  shops: Shop[];
  tab: ListTab;
  onTab: (tab: ListTab) => void;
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

const SHOP_ICON = 'M4 9.5 5.5 4h13L20 9.5M4 9.5a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0M5.5 12.5V20h13v-7.5';
const SEARCH_ICON = 'M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0zM20.5 20.5 16 16';

function IconToggle({ testId, label, path, on, onClick }: { testId: string; label: string; path: string; on: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      data-testid={testId}
      aria-label={label}
      title={label}
      aria-expanded={on}
      onClick={onClick}
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors duration-[var(--dur-fast)] ${on ? 'bg-cobalt-tint text-cobalt' : 'text-quiet hover:bg-paper hover:text-cobalt'}`}
    >
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <path d={path} />
      </svg>
    </button>
  );
}

const LINK = 'min-h-9 px-3 text-left text-[13px] font-semibold text-cobalt hover:underline';

/** One list of every shop's chats, with the buyers who wait on top. */
export function ConversationList({ items, shops, tab, onTab, counts, scope, onScope, selectedId, onSelect, onOpenShop, now }: Props) {
  const t = vi.inbox;
  const [liveNow, setLiveNow] = useState(() => Date.now());
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [picking, setPicking] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const [othersOpen, setOthersOpen] = useState(false);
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
  const everything = tab === 'all';
  // The open chat is always among the rows, however far down it stands.
  const limit = q ? answered.length : Math.max(shown, answered.findIndex((it) => it.id === selectedId) + 1);
  const answeredRows = everything ? answered.slice(0, limit) : [];
  const showOthers = q !== '' || othersOpen || others.some((it) => it.id === selectedId);
  const otherRows = everything && showOthers ? others : [];
  const rows = [...waiting, ...answeredRows, ...otherRows];
  const found = rows.length > 0 || (everything && others.length > 0);
  const older = everything && !q && !scope.startsWith('shop:') && mine.length > 0 && (exact?.all ?? 0) > mine.length;

  const closeSearch = () => {
    setQuery('');
    setSearching(false);
  };
  const togglePicker = () => {
    // Closing it goes back to all shops: a narrowed list must not look like the whole one.
    if (scope !== 'all') onScope('all');
    setPicking(!(picking || scope !== 'all'));
  };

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

  const section = (title: string | null, chats: InboxItem[], after?: ReactNode) =>
    (chats.length > 0 || after) && (
      <section>
        {title && <h2 className="px-3 pt-4 pb-1.5 text-[13px] font-semibold text-muted">{title}</h2>}
        <ul className="flex flex-col gap-0.5">
          {chats.map((it) => (
            <li key={it.id}>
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

  return (
    <div className="flex w-[336px] shrink-0 flex-col border-r border-line">
      <div className="flex h-[66px] shrink-0 items-center gap-1 border-b border-line pr-3 pl-4">
        {TABS.map((v) => {
          const active = tab === v;
          return (
            <button
              key={v}
              type="button"
              data-testid={`inbox-filter-${v}`}
              onClick={() => onTab(v)}
              aria-pressed={active}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-[14.5px] whitespace-nowrap transition-colors duration-[var(--dur-fast)] ${active ? 'bg-cobalt-tint font-bold text-cobalt' : 'font-medium text-quiet hover:bg-paper'}`}
            >
              {t.tabs[v]}
              {v === 'needs_reply' && waitingCount > 0 && <span className="font-bold text-turmeric tabular-nums">{waitingCount}</span>}
            </button>
          );
        })}
        <span className="flex-1" />
        {shops.length > 1 && <IconToggle testId="inbox-scope-toggle" label={vi.shopScope.pick} path={SHOP_ICON} on={picking || scope !== 'all'} onClick={togglePicker} />}
        <IconToggle testId="inbox-search-toggle" label={t.searchPlaceholder} path={SEARCH_ICON} on={searching} onClick={() => (searching ? closeSearch() : setSearching(true))} />
      </div>
      {(picking || scope !== 'all' || searching) && (
        <div className="flex shrink-0 flex-col gap-2 border-b border-line px-4 py-3">
          {(picking || scope !== 'all') && <ScopeSelect testId="inbox-scope" shops={shops} scope={scope} onScope={onScope} wrapperClassName="w-full" className="min-h-9 text-sm font-semibold" />}
          {searching && (
            <div className="relative flex items-center">
              <input
                type="text"
                // Opened by the search icon, so typing starts right away.
                autoFocus
                data-testid="inbox-search"
                aria-label={t.searchPlaceholder}
                placeholder={t.searchPlaceholder}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Escape') return;
                  e.preventDefault();
                  if (query) setQuery('');
                  else closeSearch();
                }}
                className="field w-full py-1.5 pr-9 text-sm"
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
          )}
        </div>
      )}
      <ListNotes shops={inView} allShops={shops} statuses={['needs_login', 'degraded']} onOpenShop={onOpenShop} />
      <div data-testid="inbox-list" role="group" aria-label={vi.tabs.inbox} tabIndex={0} onKeyDown={onListKeyDown} className="relative flex flex-1 flex-col overflow-y-auto px-2 pt-1 pb-3 focus:outline-none">
        {!found && (
          <div className="flex flex-col items-start gap-2 px-3 pt-4 text-sm text-muted">
            <span>{q ? t.noSearchResults : everything ? t.empty : t.noneWaiting}</span>
            {q && (
              <button type="button" onClick={() => setQuery('')} className="text-[13px] font-semibold text-cobalt hover:underline">
                {t.clearSearch}
              </button>
            )}
          </div>
        )}
        {section(everything ? t.sections.waiting : null, waiting)}
        {section(
          t.sections.answered,
          answeredRows,
          everything && answered.length > limit && (
            <button type="button" data-testid="inbox-more" onClick={() => setShown(limit + PAGE)} className={LINK}>
              {t.shops.more(answered.length - limit)}
            </button>
          ),
        )}
        {older && (
          <button type="button" data-testid="inbox-older" onClick={() => setPicking(true)} className={LINK}>
            {t.shops.older}
          </button>
        )}
        {everything && others.length > 0 && (
          <section className="mt-3 border-t border-line-soft pt-2">
            <button type="button" data-testid="inbox-others" aria-expanded={showOthers} onClick={() => setOthersOpen((v) => !v)} className="flex min-h-9 w-full items-center gap-2 rounded-full px-3 text-left text-[13px] font-semibold text-muted hover:bg-paper">
              <span className="flex-1">{t.sections.others(others.length)}</span>
              <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className={showOthers ? '' : '-rotate-90'}>
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>
            {section(null, otherRows)}
          </section>
        )}
        {everything && !q && <ListNotes shops={inView} allShops={shops} statuses={['paused', 'web_only']} onOpenShop={onOpenShop} />}
      </div>
    </div>
  );
}

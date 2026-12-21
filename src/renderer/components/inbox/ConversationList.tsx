import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { messageBody } from './message-body';
import type { Shop } from '../../../core/domain';
import type { InboxItem, InboxView } from '../../../core/inbox/inbox-store';
import { vi } from '../../i18n/vi';
import { normalizeVi } from '../../text/normalize';
import { PlatformBadge } from '../PlatformBadge';
import { relativeTime, waitingStatus } from './time';

interface Props {
  items: InboxItem[];
  shops: Shop[];
  view: InboxView;
  counts?: Partial<Record<InboxView, number>>;
  onFilter: (v: InboxView) => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
  now?: number;
}

const VIEWS: InboxView[] = ['all', 'unread', 'needs_reply', 'waiting_owner'];

/** Where the conversation stands, in priority order: waiting_owner > needsReply > seller_ai. */
function rowStatus(it: InboxItem, now: number): { text: string; className: string; waiting?: boolean } | null {
  const t = vi.inbox.rowStatus;
  if (it.counterpart === 'non_buyer') return { text: t.nonBuyer, className: 'bg-line-soft text-quiet' };
  if (it.state === 'waiting_owner') return { text: t.waiting, className: 'bg-lacquer-tint text-lacquer' };
  if (it.needsReply) {
    const waiting = waitingStatus(it.lastMessageAt, now);
    return {
      text: waiting.text,
      waiting: true,
      className: waiting.urgent ? 'bg-lacquer-tint text-lacquer' : 'bg-turmeric-tint text-turmeric',
    };
  }
  if (it.lastMessageFrom === 'seller_ai') return { text: t.claude, className: 'bg-jade-tint text-jade-deep' };
  return null;
}

export function ConversationList({ items, shops, view, counts, onFilter, selectedId, onSelect, now }: Props) {
  const [liveNow, setLiveNow] = useState(() => Date.now());
  const [query, setQuery] = useState('');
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
  const shopById = new Map(shops.map((s) => [s.id, s]));
  const chipCounts: Record<InboxView, number> = {
    all: counts?.all ?? items.length,
    unread: counts?.unread ?? items.filter((i) => i.unreadCount > 0).length,
    needs_reply: counts?.needs_reply ?? items.filter((i) => i.needsReply).length,
    waiting_owner: counts?.waiting_owner ?? items.filter((i) => i.state === 'waiting_owner').length,
  };
  const q = normalizeVi(query);
  const visible = q ? items.filter((it) => normalizeVi(it.buyerName).includes(q) || normalizeVi(messageBody(it.lastKind, it.lastText)).includes(q)) : items;

  function onListKeyDown(e: KeyboardEvent<HTMLUListElement>) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
    if (visible.length === 0) return;

    const isDown = e.key === 'ArrowDown' || e.key === 'j';
    const isUp = e.key === 'ArrowUp' || e.key === 'k';
    if (!isDown && !isUp) return;

    e.preventDefault();
    const idx = visible.findIndex((it) => it.id === selectedId);
    const nextIdx = isDown ? (idx === -1 ? 0 : Math.min(idx + 1, visible.length - 1)) : idx === -1 ? visible.length - 1 : Math.max(idx - 1, 0);
    const nextId = visible[nextIdx]!.id;
    onSelect(nextId);
    rowRefs.current.get(nextId)?.focus({ preventScroll: true });
  }

  return (
    <div className="flex w-[320px] shrink-0 flex-col border-r border-line">
      <div className="border-b border-line px-4 pt-3 pb-2.5">
        <div className="relative flex items-center">
          <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" className="pointer-events-none absolute left-3 h-4 w-4 text-muted">
            <circle cx="9" cy="9" r="6" />
            <path strokeLinecap="round" d="m13.5 13.5 3.5 3.5" />
          </svg>
          <input
            type="text"
            data-testid="inbox-search"
            aria-label={vi.inbox.searchPlaceholder}
            placeholder={vi.inbox.searchPlaceholder}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && query.length > 0) {
                e.preventDefault();
                setQuery('');
              }
            }}
            className="min-h-9 w-full rounded-[9px] border border-control bg-white py-1.5 pr-8 pl-9 text-sm text-ink transition-colors duration-[var(--dur-fast)] placeholder:text-muted focus:border-jade focus:outline-none"
          />
          {query.length > 0 && (
            <button
              type="button"
              data-testid="inbox-search-clear"
              aria-label={vi.inbox.clearSearch}
              onClick={() => setQuery('')}
              className="absolute right-2 flex h-6 w-6 items-center justify-center rounded-md text-sm text-muted transition-colors duration-[var(--dur-fast)] hover:bg-paper hover:text-ink"
            >
              ×
            </button>
          )}
        </div>
      </div>
      <div className="flex border-b border-line px-1.5">
        {VIEWS.map((v) => {
          const active = view === v;
          const count = chipCounts[v];
          const tone = count === 0 ? 'text-muted' : v === 'waiting_owner' ? 'text-lacquer' : v === 'needs_reply' ? 'text-turmeric' : 'text-ink';
          const label = vi.inbox.filters[v];
          return (
            <button
              key={v}
              type="button"
              data-testid={`inbox-filter-${v}`}
              onClick={() => onFilter(v)}
              aria-pressed={active}
              title={label}
              aria-label={`${label} (${count})`}
              className={`flex min-h-[54px] flex-1 flex-col items-center justify-center gap-1 whitespace-nowrap transition-colors duration-[var(--dur-fast)] ${
                active ? 'shadow-[inset_0_-3px_0_var(--color-ink)]' : 'hover:bg-sheet'
              }`}
            >
              <span className={`font-display text-lg leading-none font-bold tabular-nums ${tone}`}>{count}</span>
              <span className={`text-xs leading-none ${active ? 'font-bold text-ink' : 'font-medium text-muted'}`}>{label}</span>
            </button>
          );
        })}
      </div>
      <ul data-testid="inbox-list" tabIndex={0} onKeyDown={onListKeyDown} className="flex-1 overflow-y-auto focus:outline-none">
        {items.length === 0 && <li className="p-5 text-muted">{vi.inbox.empty}</li>}
        {items.length > 0 && visible.length === 0 && (
          <li className="flex flex-col items-start gap-2 p-5 text-sm text-muted">
            <span>{vi.inbox.noSearchResults}</span>
            <button type="button" onClick={() => setQuery('')} className="text-[13px] font-semibold text-jade-deep hover:underline">
              {vi.inbox.clearSearch}
            </button>
          </li>
        )}
        {visible.map((it) => {
          const shop = shopById.get(it.shopId);
          const status = rowStatus(it, effectiveNow);
          const unread = it.unreadCount > 0;
          const selected = selectedId === it.id;
          const pill = status && (
            <span data-testid={`status-pill-${it.id}`} className={`pill shrink-0 ${status.className}`}>
              {status.text}
            </span>
          );
          return (
            <li key={it.id}>
              <button
                ref={(el) => {
                  if (el) rowRefs.current.set(it.id, el);
                  else rowRefs.current.delete(it.id);
                }}
                type="button"
                data-testid={`conversation-${it.buyerName}`}
                onClick={() => onSelect(it.id)}
                aria-current={selected ? 'true' : undefined}
                className={`flex w-full min-w-0 flex-col gap-1 border-b border-line-soft px-4 py-2.5 text-left transition-colors duration-[var(--dur-fast)] active:bg-paper/70 ${
                  selected ? 'bg-white shadow-[inset_3px_0_0_var(--color-ink)]' : 'hover:bg-sheet'
                }`}
              >
                <span className="flex min-w-0 items-center justify-between gap-2">
                  <span className="min-w-0 truncate text-[15px] font-semibold">{it.buyerName}</span>
                  {/* While the buyer waits, the pill already says how long: no second clock. */}
                  {status?.waiting ? pill : <span className="shrink-0 text-xs text-muted tabular-nums">{relativeTime(it.lastMessageAt, effectiveNow)}</span>}
                </span>
                <span className="flex min-w-0 items-center gap-2">
                  <span className={`min-w-0 flex-1 truncate text-sm ${unread ? 'font-semibold' : 'text-quiet'}`}>{messageBody(it.lastKind, it.lastText)}</span>
                  {unread && (
                    <span data-testid={`unread-${it.id}`} className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-ink px-1.5 text-xs font-bold text-white">
                      {it.unreadCount}
                    </span>
                  )}
                </span>
                <span className="flex min-h-5 min-w-0 items-center gap-1.5 text-[12.5px] text-muted">
                  {shop && <PlatformBadge platform={shop.platform} size="xs" />}
                  <span className="min-w-0 flex-1 truncate">{shop?.displayName ?? ''}</span>
                  {!status?.waiting && pill}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

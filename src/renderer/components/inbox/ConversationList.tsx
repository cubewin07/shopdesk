import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { messageBody } from './message-body';
import { PLATFORMS, type Shop } from '../../../core/domain';
import type { InboxItem, InboxView } from '../../../core/inbox/inbox-store';
import { vi } from '../../i18n/vi';
import { normalizeVi } from '../../text/normalize';
import { displayStatus } from '../shop-display';
import { Select } from '../ui/Select';
import { ConversationRow } from './ConversationRow';
import { groupByShop, inScope, listLayout, sumCounts, type CountsByShop, type InboxScope } from './shop-groups';
import { ShopSection } from './ShopSection';

interface Props {
  items: InboxItem[];
  shops: Shop[];
  view: InboxView;
  /** Exact counts; without them, those of the loaded chats. */
  counts?: CountsByShop;
  onFilter: (v: InboxView) => void;
  scope?: InboxScope;
  onScope?: (scope: InboxScope) => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onOpenShop?: (shopId: string) => void;
  now?: number;
}

const VIEWS: InboxView[] = ['all', 'unread', 'needs_reply', 'waiting_owner'];
/** A busy shop must not push the next one off the screen: this many chats at first, then more on request. */
const FIRST = 6;
const MORE = 20;

function countLoaded(items: InboxItem[]): CountsByShop {
  const out: CountsByShop = {};
  for (const i of items) {
    const c = (out[i.shopId] ??= { all: 0, unread: 0, needs_reply: 0, waiting_owner: 0 });
    c.all += 1;
    if (i.unreadCount > 0) c.unread += 1;
    if (i.needsReply) c.needs_reply += 1;
    if (i.state === 'waiting_owner') c.waiting_owner += 1;
  }
  return out;
}

/** The chats, by platform and shop: a buyer is always read next to the shop they wrote to. */
export function ConversationList({ items, shops, view, counts, onFilter, scope = 'all', onScope, selectedId, onSelect, onOpenShop, now }: Props) {
  const [liveNow, setLiveNow] = useState(() => Date.now());
  const [query, setQuery] = useState('');
  const [folded, setFolded] = useState(listLayout.folded);
  /** Chats shown per shop, once more were asked for. */
  const [shown, setShown] = useState<Record<string, number>>({});
  const rowRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  useEffect(() => {
    if (now !== undefined) return;
    const id = setInterval(() => setLiveNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, [now]);

  const selectedShop = items.find((i) => i.id === selectedId)?.shopId;
  // A chat opened from elsewhere (⌘J, an order) is never hidden in a folded shop.
  useEffect(() => {
    if (selectedShop) setFolded((f) => (f.has(selectedShop) ? new Set([...f].filter((id) => id !== selectedShop)) : f));
  }, [selectedShop, selectedId]);
  useEffect(() => void (listLayout.folded = folded), [folded]);

  useEffect(() => {
    if (!selectedId) return;
    rowRefs.current.get(selectedId)?.scrollIntoView?.({ block: 'nearest' });
  }, [selectedId]);

  const effectiveNow = now ?? liveNow;
  const inView = shops.filter((s) => inScope(s, scope));
  const byShop = counts ?? countLoaded(items);
  const chipCounts = sumCounts(byShop, inView);
  const q = normalizeVi(query);
  const matching = q ? items.filter((it) => normalizeVi(it.buyerName).includes(q) || normalizeVi(messageBody(it.lastKind, it.lastText)).includes(q)) : items;
  const everything = view === 'all' && !q;
  const groups = groupByShop(matching, inView)
    // Narrowed down, a shop without a match only takes room. Otherwise every shop is there, so a missing one is never a riddle.
    .map((g) => ({ ...g, shops: g.shops.filter((s) => s.items.length > 0 || everything) }))
    .filter((g) => g.shops.length > 0)
    .map((g) => ({
      ...g,
      shops: g.shops.map((s) => {
        const open = q !== '' || !folded.has(s.shop.id);
        const picked = s.items.findIndex((i) => i.id === selectedId);
        const limit = q || inView.length === 1 ? s.items.length : Math.max(shown[s.shop.id] ?? FIRST, picked + 1);
        return { ...s, open, rows: open ? s.items.slice(0, limit) : [], left: Math.max(0, s.items.length - limit) };
      }),
    }));
  const rows = groups.flatMap((g) => g.shops.flatMap((s) => s.rows));
  const found = groups.some((g) => g.shops.some((s) => s.items.length > 0));

  const toggle = (shopId: string) =>
    setFolded((f) => {
      const next = new Set(f);
      if (!next.delete(shopId)) next.add(shopId);
      return next;
    });

  function onListKeyDown(e: KeyboardEvent<HTMLUListElement>) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
    if (rows.length === 0) return;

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

  return (
    <div className="flex w-[336px] shrink-0 flex-col border-r border-line pt-2">
      <div className="flex flex-col gap-2 px-4 pt-3 pb-3">
        {onScope && shops.length > 1 && (
          <Select
            data-testid="inbox-scope"
            aria-label={vi.inbox.shops.pick}
            value={scope}
            onChange={(e) => onScope(e.target.value as InboxScope)}
            wrapperClassName="w-full"
            className="min-h-9 text-sm font-semibold"
          >
            <option value="all">{vi.inbox.shops.all}</option>
            {PLATFORMS.map((p) => {
              const mine = shops.filter((s) => s.platform === p);
              return (
                mine.length > 0 && (
                  <optgroup key={p} label={vi.platform[p]}>
                    {mine.length > 1 && <option value={`platform:${p}`}>{vi.inbox.shops.wholePlatform(vi.platform[p], mine.length)}</option>}
                    {mine.map((s) => (
                      <option key={s.id} value={`shop:${s.id}`}>
                        {s.displayName}
                      </option>
                    ))}
                  </optgroup>
                )
              );
            })}
          </Select>
        )}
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
            className="field w-full py-1.5 pr-8 pl-9 text-sm"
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
      <div className="flex gap-1 border-b border-line px-3 pb-3">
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
              className={`flex min-h-[52px] flex-1 rounded-[16px] flex-col items-center justify-center gap-1 whitespace-nowrap transition-colors duration-[var(--dur-fast)] ${
                active ? 'bg-cobalt-tint' : 'hover:bg-paper'
              }`}
            >
              <span className={`font-display text-xl leading-none font-bold tabular-nums ${tone}`}>{count}</span>
              <span className={`text-xs leading-none ${active ? 'font-bold text-cobalt' : 'font-medium text-muted'}`}>{label}</span>
            </button>
          );
        })}
      </div>
      <ul data-testid="inbox-list" tabIndex={0} onKeyDown={onListKeyDown} className="flex flex-1 flex-col gap-3 overflow-y-auto px-2 pb-3 focus:outline-none">
        {!found && !q && <li className="px-3 pt-4 text-muted">{vi.inbox.empty}</li>}
        {!found && q && (
          <li className="flex flex-col items-start gap-2 px-3 pt-4 text-sm text-muted">
            <span>{vi.inbox.noSearchResults}</span>
            <button type="button" onClick={() => setQuery('')} className="text-[13px] font-semibold text-cobalt hover:underline">
              {vi.inbox.clearSearch}
            </button>
          </li>
        )}
        {groups.map((g) => (
          <li key={g.platform}>
            <h2 data-testid={`inbox-platform-${g.platform}`} className="flex min-h-8 items-end px-2.5 pb-0.5 text-[12.5px] font-semibold text-quiet">
              {vi.platform[g.platform]}
            </h2>
            <ul className="flex flex-col gap-1.5">
              {g.shops.map(({ shop, items: chats, open, rows: visible, left }) => {
                const c = byShop[shop.id];
                return (
                  <ShopSection
                    key={shop.id}
                    shop={shop}
                    waiting={(c?.needs_reply ?? 0) + (c?.waiting_owner ?? 0)}
                    total={q ? chats.length : (c?.[view] ?? 0)}
                    open={open}
                    onToggle={() => toggle(shop.id)}
                    onOpenShop={onOpenShop}
                  >
                    {chats.length === 0 && displayStatus(shop) === 'active' && <p className="px-3 py-1.5 text-[13px] text-muted">{vi.inbox.shops.none}</p>}
                    <ul className="flex flex-col gap-0.5 pt-0.5">
                      {visible.map((it) => (
                        <li key={it.id}>
                          <ConversationRow
                            item={it}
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
                    {left > 0 && (
                      <button
                        type="button"
                        data-testid={`inbox-more-${shop.displayName}`}
                        onClick={() => setShown((s) => ({ ...s, [shop.id]: visible.length + MORE }))}
                        className="mt-0.5 min-h-8 px-3 text-[13px] font-semibold text-cobalt hover:underline"
                      >
                        {vi.inbox.shops.more(left)}
                      </button>
                    )}
                  </ShopSection>
                );
              })}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}

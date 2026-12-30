import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import type { Shop } from '../../../core/domain';
import type { InboxItem } from '../../../core/inbox/inbox-store';
import { vi } from '../../i18n/vi';
import { normalizeVi } from '../../text/normalize';
import { PlatformBadge } from '../PlatformBadge';
import { PART_KEYS, PARTS, type Part } from '../overview/BusinessNav';
import { TAB_IDS, tabKey, type TabId } from '../PageNav';
import { focusInitialElement, prefersReducedMotion, trapTabKey } from './focus';
import { Kbd } from './Kbd';
import { useOverlayStore, useRegisterOverlay } from './overlay';

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  shops: Shop[];
  onSelectTab: (tab: TabId) => void;
  onSelectPart: (part: Part) => void;
  onSelectShop: (shopId: string) => void;
  onSelectConversation: (conversationId: string) => void;
}

type PaletteGroup = 'pages' | 'shops' | 'buyers';

interface PaletteItem {
  key: string;
  group: PaletteGroup;
  title: string;
  subtitle?: string;
  shortcut?: string;
  shop?: Shop;
  searchText: string;
  onPick: () => void;
}

const EXIT_MS = 120;
const EMPTY_BUYER_LIMIT = 8;

/** Every token must start a word of the haystack: "ha" finds "Hà" but not "Khách" or "Nhật". */
function matchesTokens(haystack: string, tokens: string[]): boolean {
  if (tokens.length === 0) return true;
  const words = normalizeVi(haystack).split(/[^a-z0-9]+/).filter(Boolean);
  return tokens.every((tok) => words.some((w) => w.startsWith(tok)));
}

/** Command palette (⌘K) searching Trang, Shop, and Khách with Vietnamese diacritic-insensitive matching. */
export function CommandPalette({
  open,
  onClose,
  shops,
  onSelectTab,
  onSelectPart,
  onSelectShop,
  onSelectConversation,
}: CommandPaletteProps) {
  const overlayId = useId();
  const listId = useId();
  const store = useOverlayStore();
  const isTopmost = useRegisterOverlay(open, overlayId);
  const panelRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const mouseDownInsideRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [mounted, setMounted] = useState(open);
  const shouldRender = open || mounted;
  const closing = !open && mounted;

  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [conversations, setConversations] = useState<InboxItem[]>([]);

  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    if (!mounted) return;
    if (prefersReducedMotion()) {
      setMounted(false);
      return;
    }
    const timer = window.setTimeout(() => setMounted(false), EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [open, mounted]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    let cancelled = false;
    void window.shopdesk.inbox
      .list({ view: 'all' })
      .then((items) => {
        if (!cancelled) setConversations(items);
      })
      .catch(() => {
        if (!cancelled) setConversations([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    if (!panel) return;
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const opener = active && !panel.contains(active) ? active : null;
    focusInitialElement(panel);
    return () => {
      if (opener && opener.isConnected) opener.focus();
    };
  }, [open]);

  useEffect(() => {
    if (!open || !isTopmost) return;
    function onKeyDown(e: KeyboardEvent) {
      if (!store.isTop(overlayId)) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab' && panelRef.current) {
        trapTabKey(e, panelRef.current);
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, isTopmost, overlayId, store]);

  const items = useMemo<PaletteItem[]>(() => {
    const tokens = normalizeVi(query).split(' ').filter(Boolean);
    const shopById = new Map(shops.map((s) => [s.id, s]));

    const pageItems: PaletteItem[] = [
      ...TAB_IDS.map((id) => ({
        key: `page-${id}`,
        group: 'pages' as const,
        title: vi.tabs[id],
        shortcut: `⌘${tabKey(id)}`,
        searchText: `${vi.tabs[id]} ${id}`,
        onPick: () => onSelectTab(id),
      })),
      // "Hôm nay" is Tổng quan itself.
      ...PARTS.filter((p) => p !== 'today').map((p) => ({
        key: `part-${p}`,
        group: 'pages' as const,
        title: vi.business.parts[p],
        ...(PART_KEYS[p] && { shortcut: `⌘${PART_KEYS[p]}` }),
        searchText: `${vi.business.parts[p]} ${p}`,
        onPick: () => onSelectPart(p),
      })),
    ].filter((item) => matchesTokens(item.searchText, tokens));

    const shopItems: PaletteItem[] = shops
      .map((s) => ({
        key: `shop-${s.id}`,
        group: 'shops' as const,
        title: s.displayName,
        subtitle: `${vi.platform[s.platform]} · ${vi.mode[s.mode]}`,
        shop: s,
        searchText: `${s.displayName} ${vi.platform[s.platform]}`,
        onPick: () => onSelectShop(s.id),
      }))
      .filter((item) => matchesTokens(item.searchText, tokens));

    const matchingBuyers = conversations
      .map((c) => {
        const shop = shopById.get(c.shopId);
        return {
          key: `buyer-${c.id}`,
          group: 'buyers' as const,
          title: c.buyerName,
          subtitle: c.lastText ?? shop?.displayName ?? undefined,
          shop,
          searchText: `${c.buyerName} ${c.lastText ?? ''} ${shop?.displayName ?? ''}`,
          nameMatch: tokens.length > 0 && matchesTokens(c.buyerName, tokens),
          onPick: () => onSelectConversation(c.id),
        };
      })
      .filter((item) => matchesTokens(item.searchText, tokens));

    if (tokens.length === 0) return [...pageItems, ...shopItems, ...matchingBuyers.slice(0, EMPTY_BUYER_LIMIT)];
    // Buyers found by name are what the owner is looking for: they lead, ahead of pages and shops.
    const byName = matchingBuyers.filter((b) => b.nameMatch);
    const byText = matchingBuyers.filter((b) => !b.nameMatch);
    return byName.length > 0 ? [...byName, ...byText, ...pageItems, ...shopItems] : [...pageItems, ...shopItems, ...byText];
  }, [query, shops, conversations, onSelectTab, onSelectPart, onSelectShop, onSelectConversation]);

  const clampedIndex = items.length === 0 ? 0 : Math.min(activeIndex, items.length - 1);

  useEffect(() => {
    optionRefs.current[clampedIndex]?.scrollIntoView?.({ block: 'nearest' });
  }, [clampedIndex, items.length]);

  function handleInputKeyDown(e: ReactKeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown') {
      if (items.length === 0) return;
      e.preventDefault();
      setActiveIndex((idx) => (idx + 1) % items.length);
    } else if (e.key === 'ArrowUp') {
      if (items.length === 0) return;
      e.preventDefault();
      setActiveIndex((idx) => (idx - 1 + items.length) % items.length);
    } else if (e.key === 'Enter') {
      const selected = items[clampedIndex];
      if (!selected) return;
      e.preventDefault();
      selected.onPick();
      onClose();
    }
  }

  if (!shouldRender) return null;

  const grouped: { group: PaletteGroup; label: string; items: { item: PaletteItem; flatIndex: number }[] }[] = [];
  // Groups render in the order their first item appears, so the flat index matches `items`.
  const groupOrder = [...new Set(items.map((item) => item.group))];
  let flatCounter = 0;
  for (const g of groupOrder) {
    const groupEntries: { item: PaletteItem; flatIndex: number }[] = [];
    for (const item of items) {
      if (item.group === g) {
        groupEntries.push({ item, flatIndex: flatCounter++ });
      }
    }
    if (groupEntries.length > 0) {
      grouped.push({ group: g, label: vi.palette.groups[g], items: groupEntries });
    }
  }

  return createPortal(
    <div
      data-testid="command-palette-backdrop"
      className={`fixed inset-0 z-50 flex items-start justify-center bg-ink/45 px-6 pt-[12vh] backdrop-blur-[2px] ${
        closing ? 'animate-[fade-out_var(--dur-fast)_var(--ease-out)_both]' : 'animate-[fade-in_160ms_var(--ease-out)_both]'
      }`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) mouseDownInsideRef.current = false;
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !mouseDownInsideRef.current && isTopmost) {
          onClose();
        }
        mouseDownInsideRef.current = false;
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={vi.palette.label}
        data-testid="command-palette"
        tabIndex={-1}
        onMouseDown={() => {
          mouseDownInsideRef.current = true;
        }}
        className={`flex max-h-[70vh] w-[580px] max-w-full flex-col overflow-hidden rounded-[18px] border border-line bg-sheet shadow-pop outline-none ${
          closing ? 'animate-[dialog-out_var(--dur-fast)_var(--ease-out)_both]' : 'animate-[dialog-in_160ms_var(--ease-out)_both]'
        }`}
      >
        <div className="flex items-center gap-2.5 border-b border-line-soft px-4 py-3">
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-muted">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleInputKeyDown}
            placeholder={vi.palette.placeholder}
            aria-label={vi.palette.label}
            aria-controls={listId}
            aria-activedescendant={items[clampedIndex] ? `${listId}-${items[clampedIndex]!.key}` : undefined}
            data-autofocus=""
            className="min-w-0 flex-1 bg-transparent text-[15px] text-ink placeholder:text-muted focus:outline-none"
          />
          <Kbd>Esc</Kbd>
        </div>

        <div id={listId} role="listbox" aria-label={vi.palette.label} className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
          {grouped.length === 0 ? (
            <div className="px-4 py-8 text-center text-[14px] text-muted">{vi.palette.empty}</div>
          ) : (
            grouped.map(({ group, label, items: groupItems }) => (
              <div key={group} className="mb-2 last:mb-0">
                <div className="px-3 py-1.5 text-[12.5px] font-bold text-muted">{label}</div>
                {groupItems.map(({ item, flatIndex }) => {
                  const active = flatIndex === clampedIndex;
                  return (
                    <button
                      key={item.key}
                      ref={(el) => {
                        optionRefs.current[flatIndex] = el;
                      }}
                      id={`${listId}-${item.key}`}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onMouseEnter={() => setActiveIndex(flatIndex)}
                      onClick={() => {
                        item.onPick();
                        onClose();
                      }}
                      className={`flex w-full items-center gap-3 rounded-[10px] px-3 py-2 text-left transition-colors duration-[var(--dur-fast)] ${
                        active ? 'bg-cobalt-tint text-ink' : 'text-ink hover:bg-paper'
                      }`}
                    >
                      {item.shop && <PlatformBadge platform={item.shop.platform} size="sm" />}
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[14px] font-semibold leading-snug">{item.title}</div>
                        {item.subtitle && <div className="truncate text-[12.5px] text-muted">{item.subtitle}</div>}
                      </div>
                      {item.shortcut && <Kbd>{item.shortcut}</Kbd>}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <div className="flex items-center gap-4 border-t border-line-soft bg-paper/60 px-4 py-2 text-[12px] text-muted">
          <span className="flex items-center gap-1.5">
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd>
            {vi.palette.hintNavigate}
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd>↵</Kbd>
            {vi.palette.hintOpen}
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd>Esc</Kbd>
            {vi.palette.hintClose}
          </span>
        </div>
      </div>
    </div>,
    document.body,
  );
}

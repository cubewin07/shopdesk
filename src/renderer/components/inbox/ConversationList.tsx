import type { Shop } from '../../../core/domain';
import type { InboxItem, InboxView } from '../../../core/inbox/inbox-store';
import { vi } from '../../i18n/vi';
import { PlatformBadge } from '../PlatformBadge';
import { relativeTime } from './time';

interface Props {
  items: InboxItem[];
  shops: Shop[];
  view: InboxView;
  onFilter: (v: InboxView) => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

const VIEWS: InboxView[] = ['all', 'unread', 'needs_reply', 'waiting_owner'];

/** Where the conversation stands, in the colour the rest of the app uses for it. */
function rowStatus(it: InboxItem): { text: string; className: string } | null {
  const t = vi.inbox.rowStatus;
  if (it.state === 'waiting_owner') return { text: t.waiting, className: 'bg-lacquer-tint text-lacquer' };
  if (it.needsReply) return { text: t.needsReply, className: 'bg-turmeric-tint text-turmeric' };
  if (it.lastMessageFrom === 'seller_ai') return { text: t.claude, className: 'bg-jade-tint text-jade-deep' };
  return null;
}

export function ConversationList({ items, shops, view, onFilter, selectedId, onSelect }: Props) {
  const shopById = new Map(shops.map((s) => [s.id, s]));
  return (
    <div className="flex w-[340px] shrink-0 flex-col border-r border-line">
      <div className="flex flex-wrap gap-1.5 border-b border-line px-4 py-3">
        {VIEWS.map((v) => (
          <button
            key={v}
            onClick={() => onFilter(v)}
            aria-pressed={view === v}
            className={`min-h-8 rounded-full border px-3 text-[13px] font-semibold ${view === v ? 'border-ink bg-ink text-white' : 'border-control bg-sheet text-ink hover:border-muted'}`}
          >
            {vi.inbox.filters[v]}
          </button>
        ))}
      </div>
      <ul className="flex-1 overflow-y-auto">
        {items.length === 0 && <li className="p-5 text-muted">{vi.inbox.empty}</li>}
        {items.map((it) => {
          const shop = shopById.get(it.shopId);
          const status = rowStatus(it);
          const unread = it.unreadCount > 0;
          return (
            <li key={it.id}>
              <button
                data-testid={`conversation-${it.buyerName}`}
                onClick={() => onSelect(it.id)}
                aria-current={selectedId === it.id ? 'true' : undefined}
                className={`flex w-full flex-col gap-1 border-b border-line-soft px-4 py-3 text-left ${selectedId === it.id ? 'bg-white' : 'hover:bg-sheet'}`}
              >
                <span className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-[15px] font-semibold">{it.buyerName}</span>
                  <span className="shrink-0 font-mono text-xs text-muted">{relativeTime(it.lastMessageAt)}</span>
                </span>
                <span className="flex items-center gap-1.5 text-[12.5px] text-muted">
                  {shop && <PlatformBadge platform={shop.platform} size="xs" />}
                  <span className="truncate">{shop?.displayName ?? ''}</span>
                </span>
                <span className="flex items-center gap-2">
                  <span className={`min-w-0 flex-1 truncate text-sm ${unread ? 'font-semibold' : ''}`}>{it.lastText ?? ''}</span>
                  {unread && (
                    <span data-testid={`unread-${it.id}`} className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-ink px-1.5 text-xs font-bold text-white">
                      {it.unreadCount}
                    </span>
                  )}
                </span>
                {status && <span className={`pill mt-0.5 self-start ${status.className}`}>{status.text}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

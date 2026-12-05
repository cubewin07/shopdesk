import type { Shop } from '../../../core/domain';
import type { InboxItem, InboxView } from '../../../core/inbox/inbox-store';
import { vi } from '../../i18n/vi';
import { relativeTime } from './time';

interface Props {
  items: InboxItem[];
  shops: Shop[];
  view: InboxView;
  onFilter: (v: InboxView) => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

const VIEWS: InboxView[] = ['all', 'unread', 'needs_reply'];

export function ConversationList({ items, shops, view, onFilter, selectedId, onSelect }: Props) {
  const shopById = new Map(shops.map((s) => [s.id, s]));
  return (
    <div className="flex w-80 shrink-0 flex-col border-r border-gray-200">
      <div className="flex gap-1 border-b border-gray-200 p-2">
        {VIEWS.map((v) => (
          <button
            key={v}
            onClick={() => onFilter(v)}
            aria-pressed={view === v}
            className={`rounded-full px-3 py-1 text-xs ${view === v ? 'bg-orange-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}
          >
            {vi.inbox.filters[v]}
          </button>
        ))}
      </div>
      <ul className="flex-1 overflow-y-auto">
        {items.length === 0 && <li className="p-4 text-sm text-gray-500">{vi.inbox.empty}</li>}
        {items.map((it) => {
          const shop = shopById.get(it.shopId);
          return (
            <li key={it.id}>
              <button
                data-testid={`conversation-${it.buyerName}`}
                onClick={() => onSelect(it.id)}
                className={`flex w-full gap-2 border-b border-gray-100 px-3 py-2 text-left hover:bg-gray-50 ${selectedId === it.id ? 'bg-orange-50' : ''}`}
              >
                <span className="mt-1 h-8 w-1 shrink-0 rounded" style={{ background: shop?.color ?? '#9ca3af' }} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1 text-xs text-gray-500">
                    <span className="truncate">{shop?.displayName ?? ''}</span>
                    <span className="ml-auto shrink-0">{relativeTime(it.lastMessageAt)}</span>
                  </span>
                  <span className={`block truncate text-sm ${it.needsReply ? 'font-semibold' : ''}`}>{it.buyerName}</span>
                  <span className="block truncate text-xs text-gray-600">{it.lastText ?? ''}</span>
                </span>
                {it.unreadCount > 0 && (
                  <span data-testid={`unread-${it.id}`} className="h-5 min-w-5 self-center rounded-full bg-red-500 px-1.5 text-center text-xs leading-5 text-white">
                    {it.unreadCount}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

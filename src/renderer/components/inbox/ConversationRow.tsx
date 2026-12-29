import type { Shop } from '../../../core/domain';
import type { InboxItem } from '../../../core/inbox/inbox-store';
import { vi } from '../../i18n/vi';
import { PlatformBadge } from '../PlatformBadge';
import { messageBody } from './message-body';
import { relativeTime, waitingStatus } from './time';

/** The last message, with who wrote it when it was the shop. */
function preview(it: InboxItem): string {
  const body = messageBody(it.lastKind, it.lastText);
  const from = it.lastMessageFrom;
  return body && (from === 'seller_ai' || from === 'seller_human') ? `${vi.inbox.sender[from]}: ${body}` : body;
}

interface Props {
  item: InboxItem;
  shop: Shop | undefined;
  selected: boolean;
  now: number;
  onSelect: (id: string) => void;
  buttonRef: (el: HTMLButtonElement | null) => void;
}

/** One chat in two lines: who wrote to which shop and when, then what was last said. */
export function ConversationRow({ item: it, shop, selected, now, onSelect, buttonRef }: Props) {
  const unread = it.unreadCount > 0;
  const draft = it.counterpart !== 'non_buyer' && it.state === 'waiting_owner';
  const late = it.counterpart !== 'non_buyer' && (it.needsReply || draft) && waitingStatus(it.lastMessageAt, now).urgent;
  return (
    <button
      ref={buttonRef}
      type="button"
      data-testid={`conversation-${it.buyerName}`}
      onClick={() => onSelect(it.id)}
      aria-current={selected ? 'true' : undefined}
      className={`flex w-full min-w-0 items-center gap-2.5 rounded-[14px] px-2.5 py-2 text-left transition-colors duration-[var(--dur-fast)] ${selected ? 'bg-cobalt-tint' : 'hover:bg-paper'}`}
    >
      {shop && <PlatformBadge platform={shop.platform} size="sm" />}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span data-line className="flex min-w-0 items-baseline gap-2">
          <span className={`max-w-[62%] shrink-0 truncate text-[14.5px] ${unread ? 'font-bold' : 'font-medium'}`}>{it.buyerName}</span>
          <span className="relative min-w-0 flex-1 truncate text-[12.5px] text-muted" title={shop && `${shop.displayName}, ${vi.platform[shop.platform]}`}>
            {shop?.displayName}
            {shop && <span className="sr-only">, {vi.platform[shop.platform]}</span>}
          </span>
          <span data-testid={`time-${it.id}`} className={`shrink-0 text-[12.5px] tabular-nums ${late ? 'font-semibold text-lacquer' : 'text-muted'}`}>
            {relativeTime(it.lastMessageAt, now)}
          </span>
        </span>
        <span data-line className={`block truncate text-[13.5px] ${unread ? 'font-semibold text-ink' : 'text-quiet'}`}>
          {draft && <span className="font-semibold text-lacquer">{vi.inbox.rowStatus.waiting} · </span>}
          {preview(it)}
        </span>
      </span>
      {unread && (
        <span data-testid={`unread-${it.id}`} className="sr-only">
          {vi.rail.unread(it.unreadCount)}
        </span>
      )}
    </button>
  );
}

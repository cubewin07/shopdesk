import type { Shop } from '../../../core/domain';
import type { InboxItem } from '../../../core/inbox/inbox-store';
import { vi } from '../../i18n/vi';
import { PlatformBadge } from '../PlatformBadge';
import { messageBody } from './message-body';
import { relativeTime, waitingStatus } from './time';
import { unreadMessages } from './unread';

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

/** One chat in two lines: who and which shop; then the message and when. Unread has a dot, a bold name and dark words; read steps back. */
export function ConversationRow({ item: it, shop, selected, now, onSelect, buttonRef }: Props) {
  const unread = unreadMessages(it) > 0;
  const draft = it.counterpart !== 'non_buyer' && it.state === 'waiting_owner';
  const late = it.counterpart !== 'non_buyer' && (it.needsReply || draft) && waitingStatus(it.lastMessageAt, now).urgent;
  return (
    <button
      ref={buttonRef}
      type="button"
      data-testid={`conversation-${it.buyerName}`}
      onClick={() => onSelect(it.id)}
      aria-current={selected ? 'true' : undefined}
      className={`relative flex w-full min-w-0 flex-col gap-1 rounded-[16px] px-3 py-3.5 text-left transition-colors duration-[var(--dur-fast)] ${selected ? 'bg-cobalt-tint' : 'hover:bg-paper'}`}
    >
      {/* In the margin, so names start at one edge, read or not. */}
      {unread && <span data-unread-dot aria-hidden="true" className="absolute top-[22px] -left-[3px] h-2 w-2 rounded-full bg-cobalt" />}
      <span data-line className="flex w-full min-w-0 items-baseline gap-3">
        <span className={`min-w-0 flex-1 truncate text-base ${unread ? 'font-semibold text-ink' : selected ? 'text-ink' : 'text-quiet'}`}>{it.buyerName}</span>
        {/* The shops stand in one column, each with its platform's mark; a long buyer's name is cut first. */}
        {shop && (
          <span data-shop className="relative flex w-[130px] shrink-0 items-baseline gap-1.5 text-sm text-ink" title={`${shop.displayName}, ${vi.platform[shop.platform]}`}>
            <span className="flex self-center">
              <PlatformBadge platform={shop.platform} size="xs" />
            </span>
            <span className="min-w-0 truncate">{shop.displayName}</span>
            <span className="sr-only">, {vi.platform[shop.platform]}</span>
          </span>
        )}
      </span>
      <span data-line className="flex w-full min-w-0 items-baseline gap-3">
        <span className={`min-w-0 flex-1 truncate text-sm ${unread ? 'text-ink' : 'text-muted'}`}>
          {draft && <span className="text-lacquer-deep">{vi.inbox.rowStatus.waiting} </span>}
          {preview(it)}
        </span>
        <span data-testid={`time-${it.id}`} className={`shrink-0 text-note tabular-nums ${late ? 'text-lacquer-deep' : 'text-muted'}`}>
          {relativeTime(it.lastMessageAt, now)}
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

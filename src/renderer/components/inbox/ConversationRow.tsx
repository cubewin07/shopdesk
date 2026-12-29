import type { Shop } from '../../../core/domain';
import type { InboxItem } from '../../../core/inbox/inbox-store';
import { vi } from '../../i18n/vi';
import { PlatformBadge } from '../PlatformBadge';
import { messageBody } from './message-body';
import { relativeTime, waitingStatus } from './time';

/** What the owner has to do here, if anything: approve a draft, or answer a buyer who waits. */
function rowStatus(it: InboxItem, now: number): { text: string; urgent: boolean } | null {
  if (it.counterpart === 'non_buyer') return null;
  if (it.state === 'waiting_owner') return { text: vi.inbox.rowStatus.waiting, urgent: true };
  return it.needsReply ? waitingStatus(it.lastMessageAt, now) : null;
}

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

/** One chat: who, what they last said, and which shop they wrote to. */
export function ConversationRow({ item: it, shop, selected, now, onSelect, buttonRef }: Props) {
  const status = rowStatus(it, now);
  const unread = it.unreadCount > 0;
  return (
    <button
      ref={buttonRef}
      type="button"
      data-testid={`conversation-${it.buyerName}`}
      onClick={() => onSelect(it.id)}
      aria-current={selected ? 'true' : undefined}
      className={`flex w-full min-w-0 flex-col gap-1 rounded-[16px] px-3 py-3 text-left transition-colors duration-[var(--dur-fast)] ${selected ? 'bg-cobalt-tint' : 'hover:bg-paper'}`}
    >
      <span className="flex min-w-0 items-baseline justify-between gap-3">
        <span className="min-w-0 truncate text-[15px] font-semibold">{it.buyerName}</span>
        {status ? (
          <span data-testid={`status-pill-${it.id}`} className={`shrink-0 text-[13px] font-semibold ${status.urgent ? 'text-lacquer' : 'text-turmeric'}`}>
            {status.text}
          </span>
        ) : (
          <span className="shrink-0 text-[13px] text-muted tabular-nums">{relativeTime(it.lastMessageAt, now)}</span>
        )}
      </span>
      <span className={`block truncate text-sm ${unread ? 'font-semibold text-ink' : 'text-quiet'}`}>{preview(it)}</span>
      {unread && (
        <span data-testid={`unread-${it.id}`} className="sr-only">
          {vi.rail.unread(it.unreadCount)}
        </span>
      )}
      {shop && (
        <span className="flex min-w-0 items-center gap-1.5 text-[12.5px] text-muted">
          <PlatformBadge platform={shop.platform} size="xs" />
          <span className="truncate">
            {vi.platform[shop.platform]} · {shop.displayName}
          </span>
        </span>
      )}
    </button>
  );
}

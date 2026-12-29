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

/** One chat in two lines: who, which shop and when; then the message, with the whole line to itself. Quiet on purpose: only an unread buyer's name is bold. */
export function ConversationRow({ item: it, shop, selected, now, onSelect, buttonRef }: Props) {
  // Once the shop has written last, nothing is left to read, whatever the platform still counts.
  const unread = it.unreadCount > 0 && it.lastMessageFrom !== 'seller_ai' && it.lastMessageFrom !== 'seller_human';
  const draft = it.counterpart !== 'non_buyer' && it.state === 'waiting_owner';
  const late = it.counterpart !== 'non_buyer' && (it.needsReply || draft) && waitingStatus(it.lastMessageAt, now).urgent;
  return (
    <button
      ref={buttonRef}
      type="button"
      data-testid={`conversation-${it.buyerName}`}
      onClick={() => onSelect(it.id)}
      aria-current={selected ? 'true' : undefined}
      className={`flex w-full min-w-0 items-start gap-3 rounded-[16px] px-3 py-3 text-left transition-colors duration-[var(--dur-fast)] ${selected ? 'bg-cobalt-tint' : 'hover:bg-paper'}`}
    >
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span data-line className="flex min-w-0 items-baseline gap-3">
          <span className={`min-w-0 flex-1 truncate text-base leading-6 ${unread ? 'font-semibold' : ''}`}>{it.buyerName}</span>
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
          <span data-testid={`time-${it.id}`} className={`w-[60px] shrink-0 text-right text-note whitespace-nowrap tabular-nums ${late ? 'text-lacquer-deep' : 'text-muted'}`}>
            {relativeTime(it.lastMessageAt, now)}
          </span>
        </span>
        <span data-line className={`block truncate text-sm ${unread ? 'text-ink' : 'text-muted'}`}>
          {draft && <span className="text-lacquer-deep">{vi.inbox.rowStatus.waiting} </span>}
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

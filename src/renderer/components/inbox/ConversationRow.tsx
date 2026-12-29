import type { InboxItem } from '../../../core/inbox/inbox-store';
import { vi } from '../../i18n/vi';
import { messageBody } from './message-body';
import { relativeTime, waitingStatus } from './time';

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

interface Props {
  item: InboxItem;
  selected: boolean;
  now: number;
  onSelect: (id: string) => void;
  buttonRef: (el: HTMLButtonElement | null) => void;
}

/** One chat. Its shop is the section it stands in, so the row doesn't repeat it. */
export function ConversationRow({ item: it, selected, now, onSelect, buttonRef }: Props) {
  const status = rowStatus(it, now);
  const unread = it.unreadCount > 0;
  const pill = status && (
    <span data-testid={`status-pill-${it.id}`} className={`pill shrink-0 ${status.className}`}>
      {status.text}
    </span>
  );
  return (
    <button
      ref={buttonRef}
      type="button"
      data-testid={`conversation-${it.buyerName}`}
      onClick={() => onSelect(it.id)}
      aria-current={selected ? 'true' : undefined}
      className={`flex w-full min-w-0 flex-col gap-1 rounded-[18px] border-2 px-3 py-2 text-left transition-colors duration-[var(--dur-fast)] ${
        selected ? 'border-cobalt bg-white' : 'border-transparent hover:bg-paper'
      }`}
    >
      <span className="flex min-w-0 items-center justify-between gap-2">
        <span className="min-w-0 truncate text-[15px] font-semibold">{it.buyerName}</span>
        {/* While the buyer waits, the pill already says how long: no second clock. */}
        {status?.waiting ? pill : <span className="shrink-0 text-xs text-muted tabular-nums">{relativeTime(it.lastMessageAt, now)}</span>}
      </span>
      <span className="flex min-w-0 items-center gap-2">
        <span className={`min-w-0 flex-1 truncate text-sm ${unread ? 'font-semibold' : 'text-quiet'}`}>{messageBody(it.lastKind, it.lastText)}</span>
        {!status?.waiting && pill}
        {unread && (
          <span data-testid={`unread-${it.id}`} className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-cobalt px-1.5 text-xs font-bold text-white">
            {it.unreadCount}
          </span>
        )}
      </span>
    </button>
  );
}

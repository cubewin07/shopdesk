import { useEffect, useRef, useState, type ReactNode } from 'react';
import { messageBody } from './message-body';
import { Photo } from './Photo';
import type { Sender } from '../../../connectors/types';
import type { StoredMessage } from '../../../core/inbox/inbox-store';
import { vi } from '../../i18n/vi';
import { dayKey, dayLabel } from './time';

const GROUP_WINDOW_MS = 3 * 60_000;
const NEAR_BOTTOM_PX = 80;

const time = (iso: string) => new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });

function SenderIcon({ sender }: { sender: Sender }) {
  if (sender === 'seller_ai') {
    return (
      <svg aria-hidden="true" viewBox="0 0 16 16" fill="currentColor" className="h-3.5 w-3.5 shrink-0 text-jade">
        <path d="M8 1.5 9.5 6.5 14.5 8 9.5 9.5 8 14.5 6.5 9.5 1.5 8 6.5 6.5Z" />
      </svg>
    );
  }
  if (sender === 'seller_human') {
    return (
      <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" className="h-3.5 w-3.5 shrink-0">
        <circle cx="8" cy="5.2" r="2.5" />
        <path strokeLinecap="round" d="M3.2 13.5a4.8 4.8 0 0 1 9.6 0" />
      </svg>
    );
  }
  if (sender === 'platform_bot') {
    return (
      <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="h-3.5 w-3.5 shrink-0">
        <path strokeLinejoin="round" d="M2.5 6.2 3.7 3h8.6l1.2 3.2v1.3a1.5 1.5 0 0 1-2.8.7 1.5 1.5 0 0 1-2.7 0 1.5 1.5 0 0 1-2.7 0 1.5 1.5 0 0 1-2.8-.7V6.2Z" />
        <path strokeLinecap="round" d="M3.5 9.5v3.5h9V9.5" />
      </svg>
    );
  }
  if (sender === 'system') {
    return (
      <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="h-3.5 w-3.5 shrink-0">
        <circle cx="8" cy="8" r="5.5" />
        <path strokeLinecap="round" d="M8 7.5v3.5M8 5.2h.01" />
      </svg>
    );
  }
  return null;
}

const isNotice = (m: StoredMessage) => m.sender === 'platform_bot' || m.sender === 'system';

/** The notices that follow each other from `start`, from one sender on one day. */
function noticeRun(messages: StoredMessage[], start: number): StoredMessage[] {
  const first = messages[start]!;
  const end = messages.findIndex((m, i) => i > start && (m.sender !== first.sender || dayKey(m.sentAt) !== dayKey(first.sentAt)));
  return messages.slice(start, end === -1 ? undefined : end);
}

/** What the platform wrote by itself: one quiet line with the newest, the rest on request. The buyer's words stand out. */
function Notices({ run }: { run: StoredMessage[] }) {
  const [open, setOpen] = useState(false);
  const last = run.at(-1)!;
  const sender = last.sender === 'system' ? 'system' : 'platform_bot';
  return (
    <div data-testid="notices" data-sender={sender} className="flex w-full max-w-[min(520px,86%)] flex-col self-center text-note text-muted">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-8 w-full min-w-0 items-center justify-center gap-1.5 rounded-full px-3 transition-colors duration-[var(--dur-fast)] hover:bg-paper"
      >
        <SenderIcon sender={sender} />
        <span className="shrink-0">{vi.inbox.thread.notices[sender](run.length)}</span>
        {!open && <span className="min-w-0 truncate">{messageBody(last.kind, last.text)}</span>}
        <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${open ? 'rotate-180' : ''}`}>
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <ul className="mt-1 flex flex-col gap-2 rounded-[16px] bg-paper px-4 py-3">
          {run.map((m) => (
            <li key={m.id} className="flex gap-3">
              <span className="shrink-0 tabular-nums">{time(m.sentAt)}</span>
              <span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{messageBody(m.kind, m.text)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The first of the last `unread` buyer messages; none when there is nothing read above it to part it from. */
function firstUnread(messages: StoredMessage[], unread: number): string | null {
  const first = unread > 0 ? messages.filter((m) => m.sender === 'buyer').at(-unread) : undefined;
  return first && first !== messages[0] ? first.id : null;
}

/** `unread`: how many messages were unread when the chat was opened. */
export function Thread({ messages, buyerName, now, footer, unread = 0 }: { messages: StoredMessage[]; buyerName: string; now?: number; footer?: ReactNode; unread?: number }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const nearBottomRef = useRef(true);
  const prevCountRef = useRef(0);
  const prevLastIdRef = useRef<string | null>(null);
  const [hasNewMessages, setHasNewMessages] = useState(false);
  // Set once, when the messages are in: reading them clears the count, not the place where the owner started.
  const [unreadFrom, setUnreadFrom] = useState<string | null | undefined>(undefined);
  if (unreadFrom === undefined && messages.length > 0) setUnreadFrom(firstUnread(messages, unread));
  const unreadLine = useRef<HTMLDivElement>(null);

  const effectiveNow = now ?? Date.now();

  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR_BOTTOM_PX;
    nearBottomRef.current = near;
    if (near) setHasNewMessages(false);
  }

  // Block body on purpose: newer Chromium returns a promise from scrollIntoView, which React
  // would then call as the effect's cleanup.
  useEffect(() => {
    const lastId = messages.at(-1)?.id ?? null;
    const isInitialLoad = prevCountRef.current === 0 && messages.length > 0;
    const hasAppended = prevCountRef.current > 0 && (messages.length > prevCountRef.current || (lastId !== null && lastId !== prevLastIdRef.current));

    if (isInitialLoad) {
      nearBottomRef.current = true;
      setHasNewMessages(false);
      end.current?.scrollIntoView?.({ block: 'end' });
      // More unread than fits: start at the first of them, not at the last.
      const el = scrollRef.current;
      const line = unreadLine.current;
      if (el && line && line.offsetTop < el.scrollTop) {
        nearBottomRef.current = false;
        el.scrollTop = line.offsetTop - 16;
      }
    } else if (hasAppended) {
      if (nearBottomRef.current) {
        setHasNewMessages(false);
        end.current?.scrollIntoView?.({ block: 'end' });
      } else {
        setHasNewMessages(true);
      }
    }

    prevCountRef.current = messages.length;
    prevLastIdRef.current = lastId;
  }, [messages]);

  // A draft card or a taller reply box shrinks the thread: keep the newest message, the one being answered, in view.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (nearBottomRef.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  function jumpToBottom() {
    nearBottomRef.current = true;
    setHasNewMessages(false);
    end.current?.scrollIntoView?.({ block: 'end' });
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col bg-sheet">
      <div ref={scrollRef} data-testid="thread" onScroll={handleScroll} className="relative flex flex-1 flex-col overflow-y-auto chat-column py-6">
        {/* A short chat stands on the reply box, where the owner's eyes are. */}
        <div data-testid="thread-top" className="mt-auto" />
        {messages.map((m, i) => {
          const prev = i > 0 ? messages[i - 1]! : null;
          const showDay = !prev || dayKey(prev.sentAt) !== dayKey(m.sentAt);
          const notice = isNotice(m);
          // Part of the line above it.
          if (notice && prev && !showDay && prev.sender === m.sender) return null;
          const deltaMs = prev ? new Date(m.sentAt).getTime() - new Date(prev.sentAt).getTime() : Number.POSITIVE_INFINITY;
          const startsUnread = m.id === unreadFrom;
          const grouped = Boolean(prev && !showDay && !startsUnread && !notice && prev.sender === m.sender && deltaMs >= 0 && deltaMs <= GROUP_WINDOW_MS);
          const topMargin = showDay || startsUnread ? 'mt-0' : grouped ? 'mt-1.5' : prev ? 'mt-6' : 'mt-0';
          const body = messageBody(m.kind, m.text);

          const mine = m.sender !== 'buyer';
          const ai = m.sender === 'seller_ai';
          // The buyer's words are the ones to read, so theirs is the stronger fill.
          const bubble = mine
            ? ai
              ? 'rounded-[20px_20px_6px_20px] bg-jade-tint/60'
              : 'rounded-[20px_20px_6px_20px] bg-paper'
            : 'rounded-[20px_20px_20px_6px] bg-cobalt-tint';

          return (
            <div key={m.id} className="flex flex-col">
              {showDay && (
                <div data-testid="day-separator" className={`self-center text-note text-muted ${prev ? 'mt-8 mb-5' : 'mb-5'}`}>
                  {dayLabel(m.sentAt, effectiveNow)}
                </div>
              )}
              {startsUnread && (
                <div ref={unreadLine} data-testid="unread-line" className={`flex items-center gap-3 text-note text-cobalt before:h-px before:flex-1 before:bg-cobalt/25 after:h-px after:flex-1 after:bg-cobalt/25 ${showDay ? 'mb-4' : 'mt-6 mb-4'}`}>
                  {vi.inbox.unread.line}
                </div>
              )}
              {notice ? (
                <div className={`${topMargin} flex flex-col`}>
                  <Notices run={noticeRun(messages, i)} />
                </div>
              ) : (
                <div
                  data-sender={m.sender}
                  data-grouped={grouped ? 'true' : 'false'}
                  className={`${topMargin} flex max-w-[min(520px,86%)] min-w-0 flex-col gap-1.5 ${mine ? 'items-end self-end' : 'items-start self-start'}`}
                >
                  {!grouped && (
                    <span data-testid="sender-label" className={`inline-flex items-center gap-1.5 text-note ${ai ? 'text-jade' : 'text-muted'}`}>
                      <SenderIcon sender={m.sender} />
                      {/* Whose chat it is stands above it: on screen, the buyer's side needs only the time. */}
                      <span className={m.sender === 'buyer' ? 'sr-only' : undefined}>{m.sender === 'buyer' ? buyerName : vi.inbox.sender[m.sender]}</span>
                      <span className="text-muted tabular-nums">{time(m.sentAt)}</span>
                    </span>
                  )}
                  {m.photo ? (
                    <Photo messageId={m.id} size={m.photo} from={m.sender === 'buyer' ? buyerName : vi.inbox.sender[m.sender]} />
                  ) : (
                    <div title={time(m.sentAt)} className={`max-w-full px-4 py-3 text-base leading-[26px] text-pretty whitespace-pre-wrap break-words [overflow-wrap:anywhere] ${bubble}`}>
                      {body}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {footer}
        <div ref={end} />
      </div>
      {hasNewMessages && (
        <button
          type="button"
          data-testid="new-messages-pill"
          onClick={jumpToBottom}
          className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-cobalt px-3.5 py-1.5 text-note font-semibold text-white shadow-[var(--shadow-raise)] transition-colors duration-[var(--dur-fast)] hover:bg-cobalt-deep active:scale-[0.98]"
        >
          {vi.inbox.thread.newMessages}
        </button>
      )}
    </div>
  );
}

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { messageBody } from './message-body';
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
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="h-3.5 w-3.5 shrink-0">
      <path strokeLinejoin="round" d="M2.5 4.5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H6l-3.5 2.5v-2.5a2 2 0 0 1 0-7Z" />
    </svg>
  );
}

export function Thread({ messages, buyerName, now, footer }: { messages: StoredMessage[]; buyerName: string; now?: number; footer?: ReactNode }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const nearBottomRef = useRef(true);
  const prevCountRef = useRef(0);
  const prevLastIdRef = useRef<string | null>(null);
  const [hasNewMessages, setHasNewMessages] = useState(false);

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
      <div ref={scrollRef} data-testid="thread" onScroll={handleScroll} className="flex flex-1 flex-col overflow-y-auto px-6 py-5">
        {messages.map((m, i) => {
          const prev = i > 0 ? messages[i - 1]! : null;
          const showDay = !prev || dayKey(prev.sentAt) !== dayKey(m.sentAt);
          const isNotice = m.sender === 'platform_bot' || m.sender === 'system';
          const prevNotice = prev ? prev.sender === 'platform_bot' || prev.sender === 'system' : false;
          const deltaMs = prev ? new Date(m.sentAt).getTime() - new Date(prev.sentAt).getTime() : Number.POSITIVE_INFINITY;
          const grouped = Boolean(prev && !showDay && !isNotice && !prevNotice && prev.sender === m.sender && deltaMs >= 0 && deltaMs <= GROUP_WINDOW_MS);
          const topMargin = showDay ? 'mt-0' : grouped ? 'mt-1' : prev ? 'mt-3' : 'mt-0';
          const body = messageBody(m.kind, m.text);

          const mine = m.sender !== 'buyer';
          const ai = m.sender === 'seller_ai';
          const bubble = mine
            ? ai
              ? 'rounded-[20px_20px_6px_20px] bg-jade-tint'
              : 'rounded-[20px_20px_6px_20px] bg-cobalt text-white'
            : 'rounded-[20px_20px_20px_6px] border-2 border-line bg-white';

          return (
            <div key={m.id} className="flex flex-col">
              {showDay && (
                <div data-testid="day-separator" className={`flex items-center gap-3 ${prev ? 'mt-5 mb-3' : 'mb-3'}`}>
                  <span className="h-px flex-1 bg-line-soft" />
                  <span className="rounded-full bg-paper px-2.5 py-0.5 text-[11.5px] font-semibold text-muted">{dayLabel(m.sentAt, effectiveNow)}</span>
                  <span className="h-px flex-1 bg-line-soft" />
                </div>
              )}
              {isNotice ? (
                <div
                  data-sender={m.sender}
                  data-grouped="false"
                  className={`${topMargin} max-w-[70%] self-center rounded-lg border border-dashed border-control px-3 py-1.5 text-center text-[13px] text-muted`}
                >
                  <div className="mb-0.5 inline-flex items-center gap-1 font-semibold">
                    <SenderIcon sender={m.sender} />
                    <span>{vi.inbox.sender[m.sender]}</span>
                    <span className="font-normal tabular-nums">· {time(m.sentAt)}</span>
                  </div>
                  <div className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{body}</div>
                </div>
              ) : (
                <div
                  data-sender={m.sender}
                  data-grouped={grouped ? 'true' : 'false'}
                  className={`${topMargin} flex max-w-[68%] min-w-0 flex-col gap-1 ${mine ? 'items-end self-end' : 'items-start self-start'}`}
                >
                  {!grouped && (
                    <span data-testid="sender-label" className={`inline-flex items-center gap-1 text-xs font-semibold ${ai ? 'text-jade' : 'text-muted'}`}>
                      <SenderIcon sender={m.sender} />
                      <span>{m.sender === 'buyer' ? buyerName : vi.inbox.sender[m.sender]}</span>
                      <span className="font-normal tabular-nums">· {time(m.sentAt)}</span>
                    </span>
                  )}
                  <div title={time(m.sentAt)} className={`max-w-full px-4 py-2.5 leading-normal whitespace-pre-wrap break-words [overflow-wrap:anywhere] ${bubble}`}>
                    {body}
                  </div>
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
          className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full border border-control bg-ink px-3.5 py-1.5 text-xs font-semibold text-white shadow-[var(--shadow-raise)] transition-colors duration-[var(--dur-fast)] hover:bg-cobalt-deep active:scale-[0.98]"
        >
          {vi.inbox.thread.newMessages}
        </button>
      )}
    </div>
  );
}

import { useEffect, useRef } from 'react';
import type { StoredMessage } from '../../../core/inbox/inbox-store';
import { vi } from '../../i18n/vi';

const time = (iso: string) => new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });

export function Thread({ messages, buyerName }: { messages: StoredMessage[]; buyerName: string }) {
  const end = useRef<HTMLDivElement>(null);
  // Block body on purpose: newer Chromium returns a promise from scrollIntoView, which React
  // would then call as the effect's cleanup.
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end' });
  }, [messages.length]);
  return (
    <div data-testid="thread" className="flex flex-1 flex-col gap-2.5 overflow-y-auto bg-sheet px-6 py-5">
      {messages.map((m) => {
        const body = m.text ?? `[${m.kind}]`;
        if (m.sender === 'platform_bot' || m.sender === 'system') {
          return (
            <div key={m.id} data-sender={m.sender} className="max-w-[70%] self-center rounded-lg border border-dashed border-control px-3 py-1.5 text-center text-[13px] text-muted">
              <span className="font-semibold">{vi.inbox.sender[m.sender]}</span> · {time(m.sentAt)}
              <div className="whitespace-pre-wrap break-words">{body}</div>
            </div>
          );
        }
        const mine = m.sender !== 'buyer';
        const ai = m.sender === 'seller_ai';
        const bubble = mine
          ? ai
            ? 'rounded-[14px_14px_4px_14px] bg-jade-tint'
            : 'rounded-[14px_14px_4px_14px] bg-ink text-white'
          : 'rounded-[14px_14px_14px_4px] border border-line bg-white';
        return (
          <div key={m.id} data-sender={m.sender} className={`flex max-w-[64%] flex-col gap-1 ${mine ? 'items-end self-end' : 'items-start self-start'}`}>
            <span className={`text-xs font-semibold ${ai ? 'text-jade' : 'text-muted'}`}>
              {m.sender === 'buyer' ? buyerName : vi.inbox.sender[m.sender]} · <span className="font-mono font-normal">{time(m.sentAt)}</span>
            </span>
            <div className={`px-3.5 py-2.5 leading-normal whitespace-pre-wrap break-words ${bubble}`}>{body}</div>
          </div>
        );
      })}
      <div ref={end} />
    </div>
  );
}

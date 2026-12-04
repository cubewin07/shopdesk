import { useEffect, useRef } from 'react';
import type { StoredMessage } from '../../../core/inbox/inbox-store';
import { vi } from '../../i18n/vi';

export function Thread({ messages, buyerName }: { messages: StoredMessage[]; buyerName: string }) {
  const end = useRef<HTMLDivElement>(null);
  // Block body on purpose: newer Chromium returns a promise from scrollIntoView, which React
  // would then call as the effect's cleanup.
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end' });
  }, [messages.length]);
  return (
    <div data-testid="thread" className="flex-1 space-y-2 overflow-y-auto bg-gray-50 p-4">
      {messages.map((m) => {
        const mine = m.sender === 'seller_human' || m.sender === 'seller_ai';
        const bot = m.sender === 'platform_bot' || m.sender === 'system';
        return (
          <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[70%] rounded-lg px-3 py-2 text-sm shadow-sm ${mine ? 'bg-orange-100' : bot ? 'bg-gray-200 text-gray-600' : 'bg-white'}`}>
              <div className="mb-0.5 text-[11px] text-gray-500">
                {m.sender === 'buyer' ? buyerName : vi.inbox.sender[m.sender]} · {new Date(m.sentAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}
              </div>
              <div className="whitespace-pre-wrap break-words">{m.text ?? `[${m.kind}]`}</div>
            </div>
          </div>
        );
      })}
      <div ref={end} />
    </div>
  );
}

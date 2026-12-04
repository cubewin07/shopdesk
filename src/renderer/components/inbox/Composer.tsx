import { useState } from 'react';
import type { EnqueueResult } from '../../../core/outbox/outbox';
import { vi } from '../../i18n/vi';

interface Props {
  /** Newest message the user can see; the reply is checked against it (freshness). */
  latestMessageId: string | null;
  send: (text: string, basedOnMessageId: string | null) => Promise<EnqueueResult>;
}

export function Composer({ latestMessageId, send }: Props) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string[] | null>(null);

  const submit = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await send(text, latestMessageId);
      if (res.status === 'queued') setText('');
      else if (res.status === 'blocked') setError([vi.inbox.blockedTitle, ...res.reasons.map((r) => vi.inbox.reasons[r])]);
      else if (res.status === 'stale') setError([vi.inbox.stale]);
      else setError([vi.inbox.invalid]);
    } catch {
      setError([vi.inbox.failed]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="border-t border-gray-200 p-3">
      {error && (
        <ul role="alert" data-testid="composer-error" className="mb-2 rounded bg-red-50 px-3 py-2 text-sm text-red-700">
          {error.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <textarea
          data-testid="composer-input"
          value={text}
          placeholder={vi.inbox.placeholder}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void submit();
            }
          }}
          rows={2}
          className="flex-1 resize-none rounded border border-gray-300 px-3 py-2 text-sm"
        />
        <button data-testid="composer-send" onClick={() => void submit()} disabled={busy || !text.trim()} className="rounded bg-orange-600 px-4 text-sm font-semibold text-white disabled:opacity-50">
          {busy ? vi.inbox.sending : vi.inbox.send}
        </button>
      </div>
    </div>
  );
}

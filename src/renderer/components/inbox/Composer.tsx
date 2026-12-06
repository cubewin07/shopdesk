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
    <div className="flex flex-col gap-1.5 border-t border-line bg-sheet px-6 pt-3.5 pb-4">
      {error && (
        <ul role="alert" data-testid="composer-error" className="rounded-xl border border-lacquer-line bg-lacquer-tint px-4 py-2.5 text-sm text-lacquer">
          {error.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      <div className="flex items-end gap-2.5">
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
          className="field min-w-0 flex-1 resize-none py-2.5 leading-normal"
        />
        <button data-testid="composer-send" onClick={() => void submit()} disabled={busy || !text.trim()} className="btn-primary min-h-[46px] px-5">
          {busy ? vi.inbox.sending : vi.inbox.send}
        </button>
      </div>
      <p className="text-[12.5px] text-muted">{vi.inbox.composerHint}</p>
    </div>
  );
}

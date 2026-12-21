import { useState } from 'react';
import type { UnsentMessage } from '../../../core/outbox/outbox';
import { vi } from '../../i18n/vi';

export type RetryResult = { ok: true } | { ok: false; message: string };

interface Props {
  items: UnsentMessage[];
  /** Send the text again as a new reply through the whole pipeline. */
  onRetry: (item: UnsentMessage) => Promise<RetryResult>;
  onDismiss: (item: UnsentMessage) => void;
}

/** Why a reply failed, in Vietnamese; an unknown platform code reads as a generic refusal. */
export function failureCause(error: string | null): string {
  const t = vi.inbox.unsent;
  return (error && t.causes[error]) || t.unknownCause;
}

/** Replies not delivered yet, after the thread's messages: on their way, or failed with Thử lại / Bỏ. */
export function UnsentMessages({ items, onRetry, onDismiss }: Props) {
  return (
    <>
      {items.map((item) => (
        <Unsent key={item.id} item={item} onRetry={onRetry} onDismiss={onDismiss} />
      ))}
    </>
  );
}

function Unsent({ item, onRetry, onDismiss }: { item: UnsentMessage; onRetry: Props['onRetry']; onDismiss: Props['onDismiss'] }) {
  const t = vi.inbox.unsent;
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  // Shadow week: recorded instead of sent. Not a failure, and retrying would only record it again.
  const dryRun = item.status === 'failed' && item.error === 'dry_run';
  const failed = item.status === 'failed' && !dryRun;
  const ai = item.origin === 'ai_auto' || item.origin === 'ai_after_instruction';

  const retry = async () => {
    setBusy(true);
    setRefusal(null);
    try {
      const res = await onRetry(item);
      if (!res.ok) setRefusal(res.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-testid={`unsent-${item.id}`} data-status={dryRun ? 'dry_run' : item.status} className="mt-3 flex max-w-[68%] min-w-0 flex-col items-end gap-1 self-end">
      <span className={`text-xs font-semibold ${ai ? 'text-jade' : 'text-muted'}`}>{ai ? vi.inbox.sender.seller_ai : vi.inbox.sender.seller_human}</span>
      <div
        className={`max-w-full rounded-[14px_14px_4px_14px] px-3.5 py-2.5 leading-normal whitespace-pre-wrap break-words [overflow-wrap:anywhere] ${
          failed ? 'border border-lacquer bg-white text-ink' : dryRun ? 'border border-dashed border-control bg-paper text-quiet' : 'bg-paper text-quiet'
        }`}
      >
        {item.text}
      </div>
      {dryRun ? (
        <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-xs">
          <span className="font-semibold text-muted">{t.dryRun}</span>
          <button type="button" onClick={() => onDismiss(item)} className="text-muted underline-offset-2 hover:underline">
            {t.dismiss}
          </button>
        </div>
      ) : failed ? (
        <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-xs">
          <span role="alert" className="font-semibold text-lacquer">
            {t.failed(failureCause(item.error))}
          </span>
          <button type="button" disabled={busy} onClick={() => void retry()} className="font-semibold text-ink underline-offset-2 hover:underline disabled:opacity-50">
            {t.retry}
          </button>
          <button type="button" disabled={busy} onClick={() => onDismiss(item)} className="text-muted underline-offset-2 hover:underline disabled:opacity-50">
            {t.dismiss}
          </button>
        </div>
      ) : (
        <span className="text-xs text-muted">{t.sending}</span>
      )}
      {refusal && <span className="text-xs font-semibold text-lacquer">{refusal}</span>}
    </div>
  );
}

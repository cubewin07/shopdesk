import { useEffect, useState } from 'react';
import type { ActResult, EscalationView, OperatorAction } from '../../../shared/ipc';
import { vi } from '../../i18n/vi';
import { relativeTime } from '../inbox/time';
import { formatMoney } from '../orders/format';

const t = vi.approvals;

function describe(res: ActResult): string[] | null {
  switch (res.status) {
    case 'done':
      return null;
    case 'blocked':
      return [vi.inbox.blockedTitle, ...res.reasons.map((r) => vi.inbox.reasons[r])];
    case 'stale':
      return [vi.inbox.stale];
    case 'invalid':
      return [t.errors[res.error] ?? vi.inbox.invalid];
  }
}

/** Minutes until the holding message, refreshed every minute. */
function HoldingChip({ item }: { item: EscalationView }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (item.holdingSent || !item.holdingDueAt) return;
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, [item.holdingSent, item.holdingDueAt]);
  let text: string;
  let style = 'bg-gray-100 text-gray-600';
  if (item.holdingSent) text = t.holdingSent;
  else if (!item.holdingDueAt) text = t.holdingNone;
  else {
    const minutes = Math.ceil((new Date(item.holdingDueAt).getTime() - now) / 60_000);
    text = minutes > 0 ? t.holdingIn(minutes) : t.holdingSoon;
    style = 'bg-amber-50 text-amber-800';
  }
  return (
    <span data-testid="holding-chip" className={`rounded px-2 py-0.5 text-xs font-medium ${style}`}>
      {text}
    </span>
  );
}

/** Reason codes in plain words; anything else is Claude's own explanation, shown as-is. */
const reasonText = (reason: string) =>
  reason
    .split(',')
    .map((r) => r.trim())
    .filter(Boolean)
    .map((r) => t.reasons[r] ?? r)
    .join(', ');

function EscalationCard({ item, onChanged }: { item: EscalationView; onChanged: () => void }) {
  const [text, setText] = useState(item.draftText ?? '');
  const [instructing, setInstructing] = useState(false);
  const [instruction, setInstruction] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string[] | null>(null);
  const edited = text.trim() !== (item.draftText ?? '').trim();

  const run = async (action: OperatorAction, body?: string) => {
    setBusy(true);
    setError(null);
    try {
      const msg = describe(await window.shopdesk.escalations.act(item.id, action, body));
      if (msg) setError(msg);
      else onChanged();
    } catch {
      setError([vi.inbox.failed]);
    } finally {
      setBusy(false);
    }
  };

  const btn = 'rounded px-3 py-1.5 text-sm disabled:opacity-50';
  return (
    <li data-testid={`escalation-${item.id}`} className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold">{item.buyerName}</span>
        <span className="text-gray-500">· {item.shopName}</span>
        <span className="rounded bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">{t.categories[item.category] ?? item.category}</span>
        <HoldingChip item={item} />
        <span className="ml-auto text-xs text-gray-500">{relativeTime(item.createdAt)}</span>
      </div>
      <p className="mb-2 text-xs text-gray-500">
        {t.reasonLabel}: {reasonText(item.reason)}
      </p>
      {item.lastBuyerTexts.length > 0 && (
        <div className="mb-3 rounded bg-gray-50 px-3 py-2 text-sm">
          <div className="mb-1 text-xs text-gray-500">{t.buyerSaid}</div>
          {item.lastBuyerTexts.map((line, i) => (
            <p key={i} className="whitespace-pre-wrap">
              {line}
            </p>
          ))}
        </div>
      )}
      {item.orders.length > 0 && (
        <div className="mb-3 text-sm">
          <div className="mb-1 text-xs text-gray-500">{t.orders}</div>
          {item.orders.map((o) => (
            <p key={o.platformOrderId} className="text-gray-700">
              📦 #{o.platformOrderId} · {vi.orderStatus[o.status]} · {formatMoney(o.total, 'VND')} · {o.items}
            </p>
          ))}
        </div>
      )}
      <label className="mb-1 block text-xs text-gray-500">{item.draftText ? t.draft : t.noDraft}</label>
      <textarea data-testid="escalation-text" value={text} onChange={(e) => setText(e.target.value)} rows={3} className="mb-2 w-full resize-y rounded border border-gray-300 px-3 py-2 text-sm" />
      {error && (
        <ul role="alert" className="mb-2 rounded bg-red-50 px-3 py-2 text-sm text-red-700">
          {error.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      {instructing ? (
        <div className="flex gap-2">
          <input
            data-testid="esc-instruct-text"
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            placeholder={t.instructPlaceholder}
            className="flex-1 rounded border border-gray-300 px-3 py-1.5 text-sm"
          />
          <button data-testid="esc-instruct-confirm" disabled={busy || !instruction.trim()} onClick={() => void run('instruct', instruction.trim())} className={`${btn} bg-indigo-600 text-white`}>
            {t.instructConfirm}
          </button>
          <button onClick={() => setInstructing(false)} className={`${btn} text-gray-600`}>
            {t.cancel}
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button data-testid="esc-send" disabled={busy || edited || !item.draftText} onClick={() => void run('send')} className={`${btn} bg-orange-600 font-semibold text-white`}>
            {busy ? t.working : t.send}
          </button>
          <button data-testid="esc-edit" disabled={busy || !edited || !text.trim()} onClick={() => void run('edit', text.trim())} className={`${btn} border border-orange-600 text-orange-700`}>
            {t.edit}
          </button>
          <button data-testid="esc-instruct" disabled={busy} onClick={() => setInstructing(true)} className={`${btn} border border-indigo-600 text-indigo-700`}>
            {t.instruct}
          </button>
          <button data-testid="esc-ignore" disabled={busy} onClick={() => void run('ignore')} className={`${btn} text-gray-600 hover:bg-gray-100`}>
            {t.ignore}
          </button>
        </div>
      )}
    </li>
  );
}

/** Cần duyệt: conversations Claude handed to the operator (spec §6.4 escalation behaviour, §6.8). */
export function ApprovalsView({ items, onChanged }: { items: EscalationView[]; onChanged: () => void }) {
  if (!items.length) return <p className="p-8 text-center text-sm text-gray-500">{t.empty}</p>;
  return (
    <ul className="mx-auto flex max-w-3xl flex-col gap-3 overflow-y-auto p-4">
      {items.map((item) => (
        <EscalationCard key={`${item.id}:${item.draftText ?? ''}`} item={item} onChanged={onChanged} />
      ))}
    </ul>
  );
}

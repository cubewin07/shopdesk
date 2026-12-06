import { useEffect, useState } from 'react';
import type { ActResult, EscalationView, OperatorAction } from '../../../shared/ipc';
import { vi } from '../../i18n/vi';
import { relativeTime } from '../inbox/time';
import { formatMoney, statusClass } from '../orders/format';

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
  let style = 'bg-white/70 text-lacquer-deep';
  if (item.holdingSent) text = t.holdingSent;
  else if (!item.holdingDueAt) text = t.holdingNone;
  else {
    const minutes = Math.ceil((new Date(item.holdingDueAt).getTime() - now) / 60_000);
    text = minutes > 0 ? t.holdingIn(minutes) : t.holdingSoon;
    style = 'bg-turmeric-tint text-turmeric';
  }
  return (
    <span data-testid="holding-chip" className={`pill ${style}`}>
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

  return (
    <li data-testid={`escalation-${item.id}`} className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 bg-lacquer-tint px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-base font-bold">{item.buyerName}</h2>
          <span className="text-[13.5px] text-lacquer-deep">{item.shopName}</span>
          <span className="pill bg-lacquer text-white">{t.categories[item.category] ?? item.category}</span>
          <HoldingChip item={item} />
        </div>
        <span className="text-[13px] text-lacquer-deep">{relativeTime(item.createdAt)}</span>
      </div>
      <div className="flex flex-wrap">
        <div className="flex min-w-0 flex-[1_1_340px] flex-col gap-2.5 border-line-soft px-5 py-[18px] [&:not(:last-child)]:border-r">
          {item.lastBuyerTexts.length > 0 && (
            <>
              <h3 className="label-sm">{t.buyerSaid}</h3>
              {item.lastBuyerTexts.map((line, i) => (
                <p key={i} className="max-w-[90%] self-start rounded-[14px_14px_14px_4px] border border-line bg-white px-3.5 py-2 leading-normal whitespace-pre-wrap">
                  {line}
                </p>
              ))}
            </>
          )}
          {item.orders.length > 0 && (
            <>
              <h3 className="label-sm mt-1">{t.orders}</h3>
              {item.orders.map((o) => (
                <div key={o.platformOrderId} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-[10px] border border-line px-3 py-2.5 text-[13.5px]">
                  <span className="font-mono text-[12.5px]">#{o.platformOrderId}</span>
                  <span className="min-w-0 flex-1">{o.items}</span>
                  <span className="font-mono text-[12.5px]">{formatMoney(o.total, 'VND')}</span>
                  <span className={`pill ${statusClass(o.status)}`}>{vi.orderStatus[o.status]}</span>
                </div>
              ))}
            </>
          )}
        </div>
        <div className="flex min-w-0 flex-[1_1_340px] flex-col gap-2.5 px-5 py-[18px]">
          <h3 className="label-sm">{t.reasonLabel}</h3>
          <p className="leading-normal">{reasonText(item.reason)}</p>
          <label htmlFor={`esc-text-${item.id}`} className="label-sm mt-1">
            {item.draftText ? t.draft : t.noDraft}
          </label>
          <textarea
            id={`esc-text-${item.id}`}
            data-testid="escalation-text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={3}
            className="resize-y rounded-xl border border-transparent bg-jade-tint px-3.5 py-2.5 leading-normal focus:border-jade focus:bg-white"
          />
          {error && (
            <ul role="alert" className="rounded-xl border border-lacquer-line bg-lacquer-tint px-4 py-2.5 text-sm text-lacquer">
              {error.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
          {instructing ? (
            <div className="flex flex-wrap gap-2">
              <input
                data-testid="esc-instruct-text"
                aria-label={t.instruct}
                value={instruction}
                onChange={(e) => setInstruction(e.target.value)}
                placeholder={t.instructPlaceholder}
                className="field min-w-0 flex-1"
              />
              <button data-testid="esc-instruct-confirm" disabled={busy || !instruction.trim()} onClick={() => void run('instruct', instruction.trim())} className="btn-claude min-h-11">
                {t.instructConfirm}
              </button>
              <button onClick={() => setInstructing(false)} className="btn-secondary min-h-11">
                {t.cancel}
              </button>
            </div>
          ) : (
            <div className="mt-1 flex flex-wrap gap-2">
              <button data-testid="esc-send" disabled={busy || edited || !item.draftText} onClick={() => void run('send')} className="btn-claude min-h-11">
                {busy ? t.working : t.send}
              </button>
              <button data-testid="esc-edit" disabled={busy || !edited || !text.trim()} onClick={() => void run('edit', text.trim())} className="btn-secondary min-h-11">
                {t.edit}
              </button>
              <button data-testid="esc-instruct" disabled={busy} onClick={() => setInstructing(true)} className="btn-secondary min-h-11">
                {t.instruct}
              </button>
              <button data-testid="esc-ignore" disabled={busy} onClick={() => void run('ignore')} className="btn-quiet-danger min-h-11">
                {t.ignore}
              </button>
            </div>
          )}
        </div>
      </div>
    </li>
  );
}

/** Cần duyệt: conversations Claude handed to the operator (spec §6.4 escalation behaviour, §6.8). */
export function ApprovalsView({ items, onChanged }: { items: EscalationView[]; onChanged: () => void }) {
  return (
    <div className="flex max-w-[1120px] flex-col gap-5 px-8 pt-7 pb-10">
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-3xl font-bold tracking-tight">{vi.tabs.approvals}</h1>
        <p className="text-muted">{items.length ? t.summary(items.length) : t.empty}</p>
      </div>
      {items.length > 0 && (
        <ul className="flex flex-col gap-5">
          {items.map((item) => (
            <EscalationCard key={`${item.id}:${item.draftText ?? ''}`} item={item} onChanged={onChanged} />
          ))}
        </ul>
      )}
    </div>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import type { EscalationView } from '../../../shared/ipc';
import { vi } from '../../i18n/vi';
import { useEscalationAction } from '../../state/useEscalationAction';
import { relativeTime } from '../inbox/time';
import { formatMoney, statusClass } from '../orders/format';

const t = vi.approvals;
const HOLDING_REFRESH_MS = 15_000;
const COLLAPSE_MS = 180;
const FALLBACK_HOLDING_WINDOW_MS = 10 * 60_000;
const PRESS_TRANSITION = 'transition-all duration-150 active:scale-[0.98] motion-reduce:transition-none';

/** Reason codes in plain words; anything else is Claude's own explanation, shown as-is. */
const reasonText = (reason: string) =>
  reason
    .split(',')
    .map((r) => r.trim())
    .filter(Boolean)
    .map((r) => t.reasons[r] ?? r)
    .join(', ');

function computeHoldingState(item: EscalationView, now: number): { text: string; percent: number; urgent: boolean } | null {
  if (item.holdingSent || !item.holdingDueAt) return null;
  const dueMs = new Date(item.holdingDueAt).getTime();
  const startMs = new Date(item.createdAt).getTime();
  const remainingMs = Math.max(0, dueMs - now);
  const minutes = Math.ceil(remainingMs / 60_000);
  const text = minutes > 0 ? t.holdingIn(minutes) : t.holdingSoon;

  let percent: number;
  const totalMs = dueMs - startMs;
  if (remainingMs <= 0) {
    percent = 100;
  } else if (totalMs > 0) {
    percent = Math.round(Math.min(100, Math.max(0, ((now - startMs) / totalMs) * 100)));
  } else {
    const fallbackWindow = Math.max(remainingMs, FALLBACK_HOLDING_WINDOW_MS);
    percent = Math.round(Math.min(100, Math.max(0, (1 - remainingMs / fallbackWindow) * 100)));
  }

  return { text, percent, urgent: remainingMs <= 2 * 60_000 };
}

/** Holding message countdown pill and thin progress bar, refreshed every 15s. */
function HoldingCountdown({ item }: { item: EscalationView }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (item.holdingSent || !item.holdingDueAt) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), HOLDING_REFRESH_MS);
    return () => clearInterval(id);
  }, [item.holdingSent, item.holdingDueAt]);

  const active = computeHoldingState(item, now);
  if (!active) {
    const label = item.holdingSent ? t.holdingSent : t.holdingNone;
    return (
      <span data-testid="holding-chip" className="pill bg-white/80 text-lacquer-deep ring-1 ring-lacquer-line/70">
        {label}
      </span>
    );
  }

  return (
    <div className="flex min-w-[200px] flex-1 flex-col gap-1.5 sm:max-w-[280px]">
      <div className="flex items-center justify-between gap-2">
        <span
          data-testid="holding-chip"
          className={`text-[12.5px] font-semibold ${active.urgent ? 'text-lacquer' : 'text-turmeric'}`}
        >
          {active.text}
        </span>
      </div>
      <div
        data-testid="holding-progress"
        role="progressbar"
        aria-valuenow={active.percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={active.text}
        className="h-1.5 w-full overflow-hidden rounded-full bg-turmeric-line/70"
      >
        <div
          className={`h-full rounded-full transition-[width] duration-150 ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none ${
            active.urgent ? 'bg-lacquer' : 'bg-turmeric'
          }`}
          style={{ width: `${active.percent}%` }}
        />
      </div>
    </div>
  );
}

function EscalationCard({
  item,
  exiting,
  onActed,
}: {
  item: EscalationView;
  exiting: boolean;
  onActed: (item: EscalationView) => void;
}) {
  const [text, setText] = useState(item.draftText ?? '');
  const [instructing, setInstructing] = useState(false);
  const [confirmingIgnore, setConfirmingIgnore] = useState(false);
  const [instruction, setInstruction] = useState('');
  const { run, busy, error } = useEscalationAction(item.id, () => onActed(item));

  useEffect(() => {
    setText(item.draftText ?? '');
  }, [item.draftText]);

  const trimmed = text.trim();
  const original = (item.draftText ?? '').trim();
  const edited = trimmed !== original;
  const canRevert = edited && Boolean(item.draftText);
  const canSend = edited ? trimmed.length > 0 : Boolean(original);
  const headline = t.headlines[item.category] ?? t.categories[item.category] ?? item.category;
  const secondaryReason = reasonText(item.reason);
  const controlsDisabled = busy || exiting;

  const triggerPrimary = () => {
    if (controlsDisabled || !canSend) return;
    if (edited) void run('edit', trimmed);
    else void run('send');
  };

  return (
    <li
      data-testid={`escalation-${item.id}`}
      data-exiting={exiting ? 'true' : undefined}
      className={`grid transition-[grid-template-rows,opacity,transform,margin] duration-[180ms] ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none ${
        exiting ? 'pointer-events-none mb-0 scale-[0.98] grid-rows-[0fr] opacity-0' : 'mb-5 grid-rows-[1fr] scale-100 opacity-100 last:mb-0'
      }`}
    >
      <div className="min-h-0 overflow-hidden">
        <div className="card overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-lacquer-line/60 bg-lacquer-tint px-5 py-3.5">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0 flex-1">
                <h2 className="font-display text-[17px] leading-snug font-bold text-ink [overflow-wrap:anywhere]">{headline}</h2>
                <p className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] text-lacquer-deep [overflow-wrap:anywhere]">
                  <span className="font-semibold text-ink">{item.buyerName}</span>
                  <span aria-hidden="true">·</span>
                  <span>{item.shopName}</span>
                  {secondaryReason && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{secondaryReason}</span>
                    </>
                  )}
                </p>
              </div>
              <span className="shrink-0 pt-0.5 text-[12.5px] font-medium text-lacquer-deep">{relativeTime(item.createdAt)}</span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <HoldingCountdown item={item} />
            </div>
          </div>

          <div className="flex flex-wrap">
            <div className="flex min-w-0 flex-[1_1_340px] flex-col gap-2.5 border-line-soft px-5 py-[18px] [&:not(:last-child)]:border-r">
              {item.lastBuyerTexts.length > 0 && (
                <>
                  <h3 className="label-sm">{t.buyerSaid}</h3>
                  {item.lastBuyerTexts.map((line, i) => (
                    <p
                      key={i}
                      className="min-w-0 max-w-[92%] self-start rounded-[14px_14px_14px_4px] border border-line bg-white px-3.5 py-2 leading-normal whitespace-pre-wrap [overflow-wrap:anywhere]"
                    >
                      {line}
                    </p>
                  ))}
                </>
              )}
              {item.orders.length > 0 && (
                <>
                  <h3 className="label-sm mt-1">{t.orders}</h3>
                  {item.orders.map((o) => (
                    <div
                      key={o.platformOrderId}
                      className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-[10px] border border-line bg-white/60 px-3 py-2.5 text-[13.5px]"
                    >
                      <span className="font-mono text-[12.5px]">#{o.platformOrderId}</span>
                      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{o.items}</span>
                      <span className="shrink-0 font-mono text-[12.5px]">{formatMoney(o.total, 'VND')}</span>
                      <span className={`pill shrink-0 ${statusClass(o.status)}`}>{vi.orderStatus[o.status]}</span>
                    </div>
                  ))}
                </>
              )}
            </div>

            <div className="flex min-w-0 flex-[1_1_340px] flex-col gap-2.5 px-5 py-[18px]">
              <div className="mt-0.5 flex items-center justify-between gap-2">
                <label htmlFor={`esc-text-${item.id}`} className="label-sm">
                  {item.draftText ? t.draft : t.noDraft}
                </label>
                {canRevert && (
                  <button
                    type="button"
                    data-testid="esc-revert"
                    disabled={controlsDisabled}
                    onClick={() => setText(item.draftText ?? '')}
                    className={`rounded-md px-2 py-0.5 text-xs font-semibold text-jade hover:bg-jade-tint disabled:opacity-45 ${PRESS_TRANSITION}`}
                  >
                    {t.revert}
                  </button>
                )}
              </div>
              <textarea
                id={`esc-text-${item.id}`}
                data-testid="escalation-text"
                disabled={controlsDisabled}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                    e.preventDefault();
                    triggerPrimary();
                  }
                }}
                rows={3}
                className="resize-y rounded-xl border border-transparent bg-jade-tint px-3.5 py-2.5 leading-normal transition-[border-color,background-color] duration-150 focus:border-jade focus:bg-white disabled:opacity-60 motion-reduce:transition-none"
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
                    disabled={controlsDisabled}
                    value={instruction}
                    onChange={(e) => setInstruction(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && instruction.trim() && !controlsDisabled) {
                        e.preventDefault();
                        void run('instruct', instruction.trim());
                      } else if (e.key === 'Escape' && !controlsDisabled) {
                        setInstructing(false);
                      }
                    }}
                    placeholder={t.instructPlaceholder}
                    className="field min-w-0 flex-1"
                  />
                  <button
                    type="button"
                    data-testid="esc-instruct-confirm"
                    disabled={controlsDisabled || !instruction.trim()}
                    onClick={() => void run('instruct', instruction.trim())}
                    className={`btn-claude min-h-11 ${PRESS_TRANSITION}`}
                  >
                    {t.instructConfirm}
                  </button>
                  <button
                    type="button"
                    disabled={controlsDisabled}
                    onClick={() => setInstructing(false)}
                    className={`btn-secondary min-h-11 ${PRESS_TRANSITION}`}
                  >
                    {t.cancel}
                  </button>
                </div>
              ) : confirmingIgnore ? (
                <div className="mt-1 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-lacquer-line bg-lacquer-tint px-3.5 py-2.5">
                  <span className="text-sm font-medium text-lacquer-deep">{t.ignoreConfirmPrompt}</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      data-testid="esc-ignore-confirm"
                      disabled={controlsDisabled}
                      onClick={() => void run('ignore')}
                      className={`btn-danger min-h-9 px-3.5 text-sm ${PRESS_TRANSITION}`}
                    >
                      {busy ? t.working : t.ignoreConfirm}
                    </button>
                    <button
                      type="button"
                      data-testid="esc-ignore-cancel"
                      disabled={controlsDisabled}
                      onClick={() => setConfirmingIgnore(false)}
                      className={`btn-secondary min-h-9 px-3.5 text-sm ${PRESS_TRANSITION}`}
                    >
                      {t.ignoreCancel}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="esc-send"
                    disabled={controlsDisabled || !canSend}
                    onClick={triggerPrimary}
                    className={`btn-claude min-h-11 ${PRESS_TRANSITION}`}
                  >
                    <span>{busy ? t.working : edited ? t.sendEdited : t.send}</span>
                    {!busy && canSend && (
                      <kbd
                        aria-hidden="true"
                        className="rounded bg-white/20 px-1.5 py-0.5 font-mono text-[11px] font-medium text-white/95"
                      >
                        ⌘↵
                      </kbd>
                    )}
                  </button>
                  <button
                    type="button"
                    data-testid="esc-instruct"
                    disabled={controlsDisabled}
                    onClick={() => {
                      setConfirmingIgnore(false);
                      setInstructing(true);
                    }}
                    className={`btn-secondary min-h-11 ${PRESS_TRANSITION}`}
                  >
                    {t.instruct}
                  </button>
                  <button
                    type="button"
                    data-testid="esc-ignore"
                    disabled={controlsDisabled}
                    onClick={() => setConfirmingIgnore(true)}
                    className={`btn-quiet-danger ml-auto min-h-11 ${PRESS_TRANSITION}`}
                  >
                    {t.ignore}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </li>
  );
}

/** Cần duyệt: conversations Claude handed to the operator (spec §6.4 escalation behaviour, §6.8). */
export function ApprovalsView({ items, onChanged }: { items: EscalationView[]; onChanged: () => void }) {
  const [exiting, setExiting] = useState<Record<string, EscalationView>>({});
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    };
  }, []);

  const handleActed = (actedItem: EscalationView) => {
    onChanged();
    const reducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) return;

    setExiting((prev) => ({ ...prev, [actedItem.id]: actedItem }));
    const existing = timersRef.current.get(actedItem.id);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => {
      timersRef.current.delete(actedItem.id);
      setExiting((prev) => {
        if (!(actedItem.id in prev)) return prev;
        const next = { ...prev };
        delete next[actedItem.id];
        return next;
      });
    }, COLLAPSE_MS);
    timersRef.current.set(actedItem.id, timer);
  };

  const visibleCards = useMemo(() => {
    const seen = new Set<string>();
    const list: { item: EscalationView; exiting: boolean }[] = [];
    for (const item of items) {
      seen.add(item.id);
      list.push({ item, exiting: item.id in exiting });
    }
    for (const item of Object.values(exiting)) {
      if (!seen.has(item.id)) list.push({ item, exiting: true });
    }
    return list;
  }, [items, exiting]);

  return (
    <div className="flex max-w-[1120px] flex-col gap-5 px-8 pt-7 pb-10">
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-3xl font-bold tracking-tight">{vi.tabs.approvals}</h1>
        {items.length > 0 && <p className="text-muted">{t.summary(items.length)}</p>}
      </div>
      {visibleCards.length > 0 ? (
        <ul className="flex flex-col">
          {visibleCards.map(({ item, exiting: isExiting }) => (
            <EscalationCard key={item.id} item={item} exiting={isExiting} onActed={handleActed} />
          ))}
        </ul>
      ) : (
        <div className="card flex flex-col items-start gap-1.5 px-6 py-8">
          <p className="font-display text-lg font-semibold text-ink">{t.empty}</p>
          <p className="text-sm text-muted">{t.emptyHint}</p>
        </div>
      )}
    </div>
  );
}

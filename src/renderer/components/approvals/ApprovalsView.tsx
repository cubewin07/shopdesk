import { useEffect, useMemo, useRef, useState } from 'react';
import type { EscalationView, OperatorAction } from '../../../shared/ipc';
import { vi } from '../../i18n/vi';
import { relativeTime } from '../inbox/time';
import { formatMoney, statusClass } from '../orders/format';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { useToast } from '../ui/Toast';
import { EmptyState } from '../ui/EmptyState';
import {
  EscalationDraftControls,
  escalationHeadline,
  escalationReasonText,
  HoldingCountdown,
  PRESS_TRANSITION,
} from './EscalationDraftControls';

const t = vi.approvals;
const COLLAPSE_MS = 180;

function EscalationCard({
  item,
  exiting,
  onActed,
  onOpenConversation,
}: {
  item: EscalationView;
  exiting: boolean;
  onActed: (item: EscalationView, action: OperatorAction) => void;
  onOpenConversation?: (conversationId: string) => void;
}) {
  const [confirmingIgnore, setConfirmingIgnore] = useState(false);
  const [ignoreRun, setIgnoreRun] = useState<(() => Promise<void>) | null>(null);

  const headline = escalationHeadline(item);
  const secondaryReason = escalationReasonText(item.reason);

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
              {onOpenConversation && (
                <button
                  type="button"
                  data-testid="esc-open-conversation"
                  onClick={() => onOpenConversation(item.conversationId)}
                  className="self-start rounded text-[13.5px] font-semibold text-jade hover:text-jade-deep hover:underline"
                >
                  {t.openConversation}
                </button>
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
                      <span className="shrink-0 font-semibold tabular-nums">{formatMoney(o.total, 'VND')}</span>
                      <span className={`pill shrink-0 ${statusClass(o.status)}`}>{vi.orderStatus[o.status]}</span>
                    </div>
                  ))}
                </>
              )}
            </div>

            <div className="flex min-w-0 flex-[1_1_340px] flex-col gap-2.5 px-5 py-[18px]">
              <EscalationDraftControls
                item={item}
                disabled={exiting}
                onActed={(action) => onActed(item, action)}
                extraActions={({ run, disabled }) => (
                  <button
                    type="button"
                    data-testid="esc-ignore"
                    disabled={disabled}
                    onClick={() => {
                      setIgnoreRun(() => () => run('ignore'));
                      setConfirmingIgnore(true);
                    }}
                    className={`btn-quiet-danger ml-auto min-h-11 ${PRESS_TRANSITION}`}
                  >
                    {t.ignore}
                  </button>
                )}
              />
            </div>
          </div>
        </div>
      </div>
      <ConfirmDialog
        open={confirmingIgnore}
        tone="danger"
        title={t.ignoreConfirmTitle}
        body={t.ignoreConfirmBody}
        confirmLabel={t.ignoreConfirm}
        cancelLabel={t.ignoreCancel}
        confirmTestId="esc-ignore-confirm"
        onConfirm={() => (ignoreRun ? ignoreRun() : Promise.resolve())}
        onClose={() => setConfirmingIgnore(false)}
      />
    </li>
  );
}

/** Cần duyệt: conversations Claude handed to the operator (spec §6.4 escalation behaviour, §6.8). */
export function ApprovalsView({
  items,
  onChanged,
  onOpenConversation,
}: {
  items: EscalationView[];
  onChanged: () => void;
  onOpenConversation?: (conversationId: string) => void;
}) {
  const toast = useToast();
  const [exiting, setExiting] = useState<Record<string, EscalationView>>({});
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    };
  }, []);

  const handleActed = (actedItem: EscalationView, action: OperatorAction) => {
    toast.show({ tone: 'success', title: t.toasts[action] });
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
            <EscalationCard key={item.id} item={item} exiting={isExiting} onActed={handleActed} onOpenConversation={onOpenConversation} />
          ))}
        </ul>
      ) : (
        <EmptyState title={t.empty} hint={t.emptyHint} />
      )}
    </div>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AnswerKind } from '../../../core/answers/answers-store';
import type { Shop } from '../../../core/domain';
import type { AnswerFilter, AnswerPeriod, AnswerView } from '../../../shared/ipc';
import { vi } from '../../i18n/vi';
import { formatDateTime } from '../orders/format';
import { PlatformBadge } from '../PlatformBadge';
import { Dialog } from '../ui/Dialog';
import { useToast } from '../ui/Toast';

const t = vi.history;
const KINDS: AnswerKind[] = ['auto', 'approved', 'edited', 'instructed'];
const PERIODS: AnswerPeriod[] = ['today', '7d', 'all'];
const KIND_STYLE: Record<AnswerKind, string> = {
  auto: 'bg-jade-tint text-jade-deep',
  approved: 'bg-line-soft text-ink-soft',
  edited: 'bg-turmeric-tint text-turmeric',
  instructed: 'bg-lacquer-tint text-lacquer-deep',
};
const PRESS_TRANSITION = 'transition-all duration-150 active:scale-[0.98] motion-reduce:transition-none';

function AnswerRow({
  a,
  shop,
  onOpen,
  onSubmitted,
}: {
  a: AnswerView;
  shop: Shop | undefined;
  onOpen: (conversationId: string) => void;
  onSubmitted: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [correcting, setCorrecting] = useState(false);
  const [text, setText] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const save = async () => {
    const trimmed = text.trim();
    if (!trimmed || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      await window.shopdesk.answers.correct(a.id, trimmed);
      if (!mountedRef.current) return;
      setDone(true);
      setText('');
      setCorrecting(false);
      onSubmitted();
    } catch {
      if (mountedRef.current) setError(t.saveFailed);
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  return (
    <li
      data-testid={`answer-${a.id}`}
      className="card overflow-hidden transition-colors duration-150 hover:border-control motion-reduce:transition-none"
    >
      <button
        type="button"
        data-testid={`answer-toggle-${a.id}`}
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full cursor-pointer flex-col gap-2 px-5 py-4 text-left transition-colors duration-150 hover:bg-white/60 motion-reduce:transition-none"
      >
        <div className="flex w-full min-w-0 flex-wrap items-center gap-2 text-sm">
          <span data-testid="answer-kind" className={`pill shrink-0 ${KIND_STYLE[a.kind]}`}>
            {t.kinds[a.kind]}
          </span>
          <span className="min-w-0 font-semibold text-ink [overflow-wrap:anywhere]">{a.buyerName}</span>
          <span className="flex min-w-0 items-center gap-1.5 text-muted">
            <span aria-hidden="true">·</span>
            {shop && <PlatformBadge platform={shop.platform} size="xs" />}
            <span className="min-w-0 [overflow-wrap:anywhere]">{a.shopName}</span>
          </span>
          <span aria-hidden="true" className="text-xs text-muted">
            ·
          </span>
          <span className={`text-xs ${a.status === 'failed' ? 'font-semibold text-lacquer' : 'text-muted'}`}>{t.status[a.status]}</span>
          <div className="ml-auto flex shrink-0 items-center gap-2 text-xs text-muted">
            <span className="font-mono">{formatDateTime(a.createdAt)}</span>
            <svg
              aria-hidden="true"
              viewBox="0 0 20 20"
              fill="none"
              className={`h-4 w-4 transition-transform duration-150 ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none ${
                expanded ? 'rotate-180' : ''
              }`}
            >
              <path d="M5.5 7.5 10 12l4.5-4.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
        </div>
        {!expanded && (
          <p className="line-clamp-2 min-w-0 text-[14.5px] leading-relaxed text-ink-soft [overflow-wrap:anywhere]">{a.text}</p>
        )}
      </button>

      {expanded && (
        <div className="space-y-3 border-t border-line-soft bg-paper/35 px-5 py-4">
          {a.question.length > 0 && (
            <div className="rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm">
              <div className="mb-1 text-xs font-semibold text-muted">{t.buyerAsked}</div>
              {a.question.map((q, i) => (
                <p key={i} className="leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
                  {q}
                </p>
              ))}
            </div>
          )}
          <div className="text-sm">
            <div className="mb-1 text-xs font-semibold text-muted">{t.answered}</div>
            <p className="rounded-xl bg-jade-tint px-3.5 py-2.5 leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{a.text}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <button type="button" data-testid={`answer-open-${a.id}`} onClick={() => onOpen(a.conversationId)} className={`btn-secondary min-h-10 ${PRESS_TRANSITION}`}>
              {t.open}
            </button>
            <button
              type="button"
              data-testid={`answer-wrong-${a.id}`}
              onClick={() => {
                setError(null);
                setCorrecting(true);
              }}
              className={`btn-quiet-danger min-h-10 ${PRESS_TRANSITION}`}
            >
              {t.wrong}
            </button>
            {done && <span className="pill ml-auto bg-jade-tint text-jade-deep">{t.corrected}</span>}
          </div>
        </div>
      )}

      <Dialog
        open={correcting}
        onClose={() => !busy && setCorrecting(false)}
        title={t.wrongDialogTitle}
        description={t.correctHelp}
        size="md"
        dismissible={!busy}
        testId={`answer-wrong-dialog-${a.id}`}
        footer={
          <>
            <button type="button" disabled={busy} onClick={() => setCorrecting(false)} className={`btn-secondary min-h-11 ${PRESS_TRANSITION}`}>
              {t.cancel}
            </button>
            <button
              type="button"
              data-testid="answer-correct-save"
              disabled={busy || !text.trim()}
              onClick={() => void save()}
              className={`btn-claude min-h-11 ${PRESS_TRANSITION}`}
            >
              {busy ? t.saving : t.correctSave}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          {a.question.length > 0 && (
            <div className="rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm">
              <div className="mb-1 text-xs font-semibold text-muted">{t.buyerAsked}</div>
              {a.question.map((q, i) => (
                <p key={i} className="leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
                  {q}
                </p>
              ))}
            </div>
          )}
          <div className="text-sm">
            <div className="mb-1 text-xs font-semibold text-muted">{t.answered}</div>
            <p className="rounded-xl bg-jade-tint px-3.5 py-2.5 leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{a.text}</p>
          </div>
          <div className="space-y-1.5">
            <label htmlFor={`answer-correct-${a.id}`} className="label-sm block">
              {t.correctLabel}
            </label>
            <textarea
              id={`answer-correct-${a.id}`}
              data-testid="answer-correct-text"
              data-autofocus=""
              disabled={busy}
              rows={4}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && text.trim() && !busy) {
                  e.preventDefault();
                  void save();
                }
              }}
              placeholder={t.correctPlaceholder}
              className="w-full resize-y rounded-xl border border-control bg-white px-3.5 py-2.5 text-[15px] leading-relaxed text-ink transition-colors duration-150 placeholder:text-muted focus:border-jade focus:outline-none disabled:opacity-60 motion-reduce:transition-none"
            />
          </div>
          {error && (
            <p role="alert" className="rounded-xl border border-lacquer-line bg-lacquer-tint px-3.5 py-2 text-sm text-lacquer">
              {error}
            </p>
          )}
        </div>
      </Dialog>
    </li>
  );
}

/** Lịch sử trả lời: every answer Claude got to a buyer, newest first (spec §6.8). Nothing is sent from here. */
export function HistoryView({ shops, onOpenConversation }: { shops: Shop[]; onOpenConversation: (conversationId: string) => void }) {
  const toast = useToast();
  const [period, setPeriod] = useState<AnswerPeriod>('7d');
  const [shopId, setShopId] = useState('');
  const [kind, setKind] = useState<AnswerKind | ''>('');
  const [items, setItems] = useState<AnswerView[] | null>(null);

  const shopById = useMemo(() => new Map(shops.map((s) => [s.id, s])), [shops]);

  const refresh = useCallback(async () => {
    const filter: AnswerFilter = { period, ...(shopId ? { shopId } : {}), ...(kind ? { kind } : {}) };
    setItems(await window.shopdesk.answers.list(filter));
  }, [period, shopId, kind]);

  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(
    () =>
      window.shopdesk.onEvent((e) => {
        if (e.type === 'outbox.sent' || e.type === 'outbox.failed' || e.type === 'escalation.changed') void refresh();
      }),
    [refresh],
  );

  const select = 'field';
  return (
    <div className="flex h-full min-h-0 max-w-[1040px] flex-col gap-4 px-8 pt-7 pb-6">
      <h1 className="font-display text-3xl font-bold tracking-tight">{vi.tabs.history}</h1>
      <div className="flex flex-wrap gap-2">
        <select data-testid="history-shop" aria-label={t.allShops} className={select} value={shopId} onChange={(e) => setShopId(e.target.value)}>
          <option value="">{t.allShops}</option>
          {shops.map((s) => (
            <option key={s.id} value={s.id}>
              {s.displayName}
            </option>
          ))}
        </select>
        <select data-testid="history-kind" aria-label={t.allKinds} className={select} value={kind} onChange={(e) => setKind(e.target.value as AnswerKind | '')}>
          <option value="">{t.allKinds}</option>
          {KINDS.map((k) => (
            <option key={k} value={k}>
              {t.kinds[k]}
            </option>
          ))}
        </select>
        <select data-testid="history-period" aria-label={t.periods[period]} className={select} value={period} onChange={(e) => setPeriod(e.target.value as AnswerPeriod)}>
          {PERIODS.map((p) => (
            <option key={p} value={p}>
              {t.periods[p]}
            </option>
          ))}
        </select>
      </div>
      {items !== null && items.length === 0 ? (
        <div className="card flex flex-col items-start gap-1.5 px-6 py-8">
          <p className="font-display text-lg font-semibold text-ink">{t.empty}</p>
          <p className="text-sm text-muted">{t.emptyHint}</p>
        </div>
      ) : (
        <ul className="flex min-h-0 flex-col gap-3 overflow-y-auto pb-2">
          {(items ?? []).map((a) => (
            <AnswerRow
              key={a.id}
              a={a}
              shop={shopById.get(a.shopId)}
              onOpen={onOpenConversation}
              onSubmitted={() => toast.show({ tone: 'success', title: t.toastSubmitted })}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

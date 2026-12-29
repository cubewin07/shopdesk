import { useEffect, useState, type ReactNode } from 'react';
import type { EscalationView, OperatorAction } from '../../../shared/ipc';
import { vi } from '../../i18n/vi';
import { useEscalationAction } from '../../state/useEscalationAction';

const t = vi.approvals;
const HOLDING_REFRESH_MS = 15_000;
const FALLBACK_HOLDING_WINDOW_MS = 10 * 60_000;
export const PRESS_TRANSITION = 'transition-all duration-150 active:scale-[0.98] motion-reduce:transition-none';

/** Plain-words headline for an escalation category. */
export const escalationHeadline = (item: Pick<EscalationView, 'category'>): string =>
  t.headlines[item.category] ?? t.categories[item.category] ?? item.category;

/** Reason codes in plain words; anything else is Claude's own explanation, shown as-is. */
export const escalationReasonText = (reason: string): string =>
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

/** When the holding message goes out: words and a thin bar, or the words alone (`compact`). Refreshed every 15s. */
export function HoldingCountdown({ item, compact = false }: { item: EscalationView; compact?: boolean }) {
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
      <span data-testid="holding-chip" className={compact ? 'shrink-0 text-note text-muted' : 'pill bg-white/80 text-lacquer-deep ring-1 ring-lacquer-line/70'}>
        {label}
      </span>
    );
  }

  if (compact) {
    return (
      <span data-testid="holding-chip" className={`shrink-0 text-note ${active.urgent ? 'text-lacquer-deep' : 'text-muted'}`}>
        {active.text}
      </span>
    );
  }

  return (
    <div className="flex min-w-[200px] flex-1 flex-col gap-1.5 sm:max-w-[280px]">
      <div className="flex items-center justify-between gap-2">
        <span data-testid="holding-chip" className={`text-[12.5px] font-semibold ${active.urgent ? 'text-lacquer' : 'text-turmeric'}`}>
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

interface EscalationDraftControlsProps {
  item: EscalationView;
  disabled?: boolean;
  compact?: boolean;
  instructLabel?: string;
  onActed: (action: OperatorAction) => void;
  extraActions?: (ctx: {
    run: (action: OperatorAction, text?: string) => Promise<void>;
    busy: boolean;
    disabled: boolean;
  }) => ReactNode;
}

/** Shared editable draft, smart primary button (Gửi / Gửi bản đã sửa + ⌘Enter), revert and instruct flow. */
export function EscalationDraftControls({
  item,
  disabled = false,
  compact = false,
  instructLabel = t.instruct,
  onActed,
  extraActions,
}: EscalationDraftControlsProps) {
  const [text, setText] = useState(item.draftText ?? '');
  const [instructing, setInstructing] = useState(false);
  const [instruction, setInstruction] = useState('');
  const { run, busy, error } = useEscalationAction(item.id, onActed);

  useEffect(() => {
    setText(item.draftText ?? '');
  }, [item.draftText]);

  const trimmed = text.trim();
  const original = (item.draftText ?? '').trim();
  const edited = trimmed !== original;
  const canRevert = edited && Boolean(item.draftText);
  const canSend = edited ? trimmed.length > 0 : Boolean(original);
  const controlsDisabled = busy || disabled;
  const btnMinH = compact ? 'px-4 text-sm' : 'min-h-11';
  // In Hộp thư the draft sits inside the reply box, whose outline is the only one.
  const btnSecondary = compact ? 'btn bg-paper text-cobalt hover:bg-cobalt-tint' : 'btn-secondary';

  const triggerPrimary = () => {
    if (controlsDisabled || !canSend) return;
    if (edited) void run('edit', trimmed);
    else void run('send');
  };

  const label = (
    <label htmlFor={`esc-text-${item.id}`} className={compact ? 'sr-only' : 'label-sm'}>
      {item.draftText ? t.draft : t.noDraft}
    </label>
  );
  const revert = canRevert && (
    <button
      type="button"
      data-testid="esc-revert"
      disabled={controlsDisabled}
      onClick={() => setText(item.draftText ?? '')}
      className={compact ? `btn px-4 text-sm text-cobalt hover:bg-paper ${PRESS_TRANSITION}` : `ml-auto rounded-md px-2 py-0.5 text-xs font-semibold text-jade hover:bg-jade-tint disabled:opacity-45 ${PRESS_TRANSITION}`}
    >
      {t.revert}
    </button>
  );
  const send = (
    <button
      type="button"
      data-testid="esc-send"
      disabled={controlsDisabled || !canSend}
      onClick={triggerPrimary}
      className={`btn-claude ${compact ? 'ml-auto' : ''} ${btnMinH} ${PRESS_TRANSITION}`}
    >
      <span>{busy ? t.working : edited ? t.sendEdited : t.send}</span>
      {!busy && canSend && (
        <kbd aria-hidden="true" className="rounded bg-jade-deep px-1.5 py-0.5 font-mono text-[11px] font-medium text-white/70">
          ⌘↵
        </kbd>
      )}
    </button>
  );

  return (
    <div className="flex flex-col gap-2">
      {compact ? (
        label
      ) : (
        <div className="flex items-center justify-between gap-2">
          {label}
          {revert}
        </div>
      )}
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
        rows={compact ? 2 : 3}
        className={`disabled:opacity-60 ${
          compact ? 'field-sizing-content max-h-48 min-h-[42px] resize-none bg-transparent px-2 py-2 text-base leading-[26px] focus:outline-none' : 'resize-y rounded-[18px] border-2 border-transparent bg-jade-tint px-3.5 py-2.5 leading-normal transition-[border-color,background-color] duration-150 focus:border-cobalt focus:bg-white motion-reduce:transition-none'
        }`}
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
            className={`${compact ? 'field-soft text-sm' : 'field'} min-w-0 flex-1`}
          />
          <button
            type="button"
            data-testid="esc-instruct-confirm"
            disabled={controlsDisabled || !instruction.trim()}
            onClick={() => void run('instruct', instruction.trim())}
            className={`btn-claude ${btnMinH} ${PRESS_TRANSITION}`}
          >
            {t.instructConfirm}
          </button>
          <button
            type="button"
            disabled={controlsDisabled}
            onClick={() => setInstructing(false)}
            className={`${btnSecondary} ${btnMinH} ${PRESS_TRANSITION}`}
          >
            {t.cancel}
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {/* In the reply box Gửi stands last, where the owner's own Gửi is. */}
          {!compact && send}
          <button
            type="button"
            data-testid="esc-instruct"
            disabled={controlsDisabled}
            onClick={() => setInstructing(true)}
            className={`${btnSecondary} ${btnMinH} ${PRESS_TRANSITION}`}
          >
            {instructLabel}
          </button>
          {extraActions?.({ run, busy, disabled: controlsDisabled })}
          {compact && revert}
          {compact && send}
        </div>
      )}
    </div>
  );
}

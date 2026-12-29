import type { EscalationView, OperatorAction } from '../../../shared/ipc';
import { vi } from '../../i18n/vi';
import {
  EscalationDraftControls,
  escalationHeadline,
  escalationReasonText,
  HoldingCountdown,
  PRESS_TRANSITION,
} from '../approvals/EscalationDraftControls';
import { useToast } from '../ui/Toast';

/** Claude's draft waiting for the owner, in the place of their own reply box. */
export function InlineDraft({
  item,
  onActed,
  onWriteOwn,
}: {
  item: EscalationView;
  onActed: () => void;
  /** The owner would rather answer in their own words; the draft keeps waiting. */
  onWriteOwn: () => void;
}) {
  const toast = useToast();
  const headline = escalationHeadline(item);
  const secondaryReason = escalationReasonText(item.reason);

  const handleActed = (action: OperatorAction) => {
    toast.show({ tone: 'success', title: vi.approvals.toasts[action] });
    onActed();
  };

  return (
    <section
      data-testid="inline-draft"
      aria-label={vi.inbox.inlineDraft.title}
      className="mx-6 mt-2 mb-5 overflow-hidden rounded-[20px] border-2 border-lacquer-line bg-sheet shadow-[var(--shadow-raise)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-lacquer-line/60 bg-lacquer-tint px-4 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="font-display text-[15px] leading-snug font-bold text-ink [overflow-wrap:anywhere]">{headline}</div>
          {secondaryReason && (
            <div className="mt-0.5 text-[12.5px] text-lacquer-deep [overflow-wrap:anywhere]">{secondaryReason}</div>
          )}
        </div>
        <HoldingCountdown item={item} compact />
      </div>
      <div className="px-4 py-3">
        <EscalationDraftControls
          item={item}
          compact
          instructLabel={vi.inbox.inlineDraft.instruct}
          onActed={handleActed}
          extraActions={({ disabled }) => (
            <button
              type="button"
              data-testid="inline-draft-write-own"
              disabled={disabled}
              onClick={onWriteOwn}
              className={`btn ml-auto min-h-9 px-3 text-[13.5px] text-cobalt hover:bg-paper ${PRESS_TRANSITION}`}
            >
              {vi.inbox.inlineDraft.writeOwn}
            </button>
          )}
        />
      </div>
    </section>
  );
}

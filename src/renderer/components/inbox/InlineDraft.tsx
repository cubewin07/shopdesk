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
    <div className="chat-column bg-sheet pt-3 pb-6">
      <section data-testid="inline-draft" aria-label={vi.inbox.inlineDraft.title} className="rounded-[24px] bg-jade-tint p-4">
        <div className="mb-3 flex flex-wrap items-baseline gap-x-4 px-1" title={secondaryReason}>
          <p className="text-sm font-semibold text-jade-deep">{vi.inbox.inlineDraft.by}</p>
          <p className="flex-1 text-sm whitespace-nowrap">{headline}</p>
          <HoldingCountdown item={item} compact />
          {/* Why Claude asked, in full on Cần duyệt; here it is one hover away. */}
          <span className="sr-only">{secondaryReason}</span>
        </div>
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
              className={`btn ml-auto min-h-9 px-4 text-sm text-cobalt hover:bg-white/70 ${PRESS_TRANSITION}`}
            >
              {vi.inbox.inlineDraft.writeOwn}
            </button>
          )}
        />
      </section>
    </div>
  );
}

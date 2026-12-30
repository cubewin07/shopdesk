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

/** Claude's draft waiting for the owner, in the place of their own reply box and shaped like it. */
export function InlineDraft({
  item,
  onActed,
  onWriteOwn,
}: {
  item: EscalationView;
  onActed: () => void;
  /** The owner would rather answer in their own words; the draft waits until they send, which closes it. */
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
      <section data-testid="inline-draft" aria-label={vi.inbox.inlineDraft.title} className="relative rounded-[24px] border-2 border-line bg-white p-1.5 transition-colors duration-[var(--dur-fast)] focus-within:border-jade">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 px-2 pt-1.5" title={secondaryReason}>
          <p className="text-sm font-semibold text-jade-deep">{vi.inbox.inlineDraft.by}</p>
          <p className="flex-1 text-sm whitespace-nowrap text-muted max-xl:order-last max-xl:basis-full">{headline}</p>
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
              className={`btn px-4 text-sm text-cobalt hover:bg-paper ${PRESS_TRANSITION}`}
            >
              {vi.inbox.inlineDraft.writeOwn}
            </button>
          )}
        />
      </section>
    </div>
  );
}

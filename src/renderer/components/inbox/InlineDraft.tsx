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
    <div className="chat-column bg-sheet pt-2 pb-5">
      <section data-testid="inline-draft" aria-label={vi.inbox.inlineDraft.title} className="rounded-[20px] border-2 border-line bg-sheet p-3">
        {/* In a narrow window the headline keeps a line of its own; only the reason is ever cut short. */}
        <div className="mb-2 flex flex-wrap items-baseline gap-x-3 px-1">
          <p className="max-w-full text-sm">
            <span className="font-bold text-jade">{vi.inbox.inlineDraft.by}</span>
            <span className="font-semibold"> · {headline}</span>
          </p>
          <p className="min-w-0 flex-1 basis-32 truncate text-[12.5px] text-muted" title={secondaryReason}>
            {secondaryReason}
          </p>
          <HoldingCountdown item={item} compact />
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
              className={`btn ml-auto min-h-9 px-3 text-[13.5px] text-cobalt hover:bg-paper ${PRESS_TRANSITION}`}
            >
              {vi.inbox.inlineDraft.writeOwn}
            </button>
          )}
        />
      </section>
    </div>
  );
}

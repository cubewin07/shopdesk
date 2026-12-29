import type { InboxItem } from '../../../core/inbox/inbox-store';
import { vi } from '../../i18n/vi';
import { Kbd } from '../ui/Kbd';

/** Hộp thư with no conversation open: how many wait, and one button to start. Who they are is in the list beside it. */
export function NextUp({ queue, hasConversations, onOpen }: { queue: InboxItem[]; hasConversations: boolean; onOpen: (item: InboxItem) => void }) {
  const t = vi.inbox.nextUp;
  const [first] = queue;
  const drafts = queue.filter((it) => it.state === 'waiting_owner').length;
  const done = !first && hasConversations;
  return (
    <div data-testid="next-up" className="flex min-w-0 flex-1 flex-col items-center justify-center gap-2 bg-sheet px-10 text-center">
      {done && (
        <svg aria-hidden="true" width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="mb-2 text-jade">
          <circle cx="12" cy="12" r="9.2" />
          <path d="m8.2 12.3 2.6 2.6 5-5.4" />
        </svg>
      )}
      <h1 className="page-title">{first ? t.title(queue.length) : done ? t.allDone : t.noneYet}</h1>
      <p className="max-w-[44ch] text-muted">{first ? (drafts > 0 ? t.withDrafts(drafts) : t.order) : done ? t.allDoneHint : t.noneYetHint}</p>
      {first && (
        <button type="button" data-testid="next-up-start" onClick={() => onOpen(first)} className="btn-primary mt-4 min-h-11">
          {t.start}
          <Kbd dark>⌘J</Kbd>
        </button>
      )}
    </div>
  );
}

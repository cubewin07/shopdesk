import { useEffect, useState } from 'react';
import type { Shop } from '../../../core/domain';
import type { InboxItem } from '../../../core/inbox/inbox-store';
import { vi } from '../../i18n/vi';
import { PlatformBadge } from '../PlatformBadge';
import { Kbd } from '../ui/Kbd';
import { messageBody } from './message-body';
import { waitingStatus } from './time';

const SHOWN = 5;

/** Hộp thư with no conversation open: who is waiting, in the order to answer them. */
export function NextUp({ queue, shops, hasConversations, onOpen }: { queue: InboxItem[]; shops: Shop[]; hasConversations: boolean; onOpen: (item: InboxItem) => void }) {
  const t = vi.inbox.nextUp;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  const [first] = queue;
  if (!first) {
    return (
      <div data-testid="next-up" className="flex flex-1 flex-col items-center justify-center gap-2 bg-sheet px-10 text-center">
        {hasConversations && (
          <svg aria-hidden="true" width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="mb-2 text-jade">
            <circle cx="12" cy="12" r="9.2" />
            <path d="m8.2 12.3 2.6 2.6 5-5.4" />
          </svg>
        )}
        <h1 className="font-display text-2xl font-bold tracking-tight">{hasConversations ? t.allDone : t.noneYet}</h1>
        <p className="max-w-[44ch] text-muted">{hasConversations ? t.allDoneHint : t.noneYetHint}</p>
      </div>
    );
  }
  const drafts = queue.filter((it) => it.state === 'waiting_owner').length;
  return (
    <div data-testid="next-up" className="flex min-w-0 flex-1 flex-col overflow-y-auto bg-sheet px-10 py-12">
      <div className="m-auto flex w-full max-w-[620px] flex-col gap-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-col gap-1">
            <h1 className="font-display text-3xl font-bold tracking-tight">{t.title(queue.length)}</h1>
            <p className="text-muted">{drafts > 0 ? t.withDrafts(drafts) : t.order}</p>
          </div>
          <button type="button" data-testid="next-up-start" onClick={() => onOpen(first)} className="btn-primary min-h-11">
            {t.start}
            <Kbd className="border-rail-line bg-ink-soft text-paper shadow-none">⌘J</Kbd>
          </button>
        </div>
        <ul className="border-t border-line">
          {queue.slice(0, SHOWN).map((it) => {
            const shop = shops.find((s) => s.id === it.shopId);
            const draft = it.state === 'waiting_owner';
            const wait = waitingStatus(it.lastMessageAt, now);
            return (
              <li key={it.id} className="border-b border-line">
                <button
                  type="button"
                  data-testid={`next-up-${it.buyerName}`}
                  onClick={() => onOpen(it)}
                  className="-mx-3 flex w-[calc(100%+1.5rem)] min-w-0 items-center gap-3.5 rounded-lg px-3 py-3 text-left transition-colors duration-[var(--dur-fast)] hover:bg-paper"
                >
                  {shop && <PlatformBadge platform={shop.platform} />}
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-semibold">{it.buyerName}</span>
                    <span className="truncate text-sm text-quiet">{messageBody(it.lastKind, it.lastText)}</span>
                  </span>
                  <span className={`pill shrink-0 ${draft || wait.urgent ? 'bg-lacquer-tint text-lacquer' : 'bg-turmeric-tint text-turmeric'}`}>
                    {draft ? vi.inbox.rowStatus.waiting : wait.text}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        {queue.length > SHOWN && <p className="-mt-2 text-sm text-muted">{t.more(queue.length - SHOWN)}</p>}
      </div>
    </div>
  );
}

import { useEffect, useState } from 'react';
import type { InboxItem } from '../../../core/inbox/inbox-store';
import type { Shop } from '../../../core/domain';
import type { InboxView as View } from '../../../core/inbox/inbox-store';
import { vi } from '../../i18n/vi';
import { useConversation, useInbox } from '../../state/useInbox';
import { BuyerPanel } from './BuyerPanel';
import { Composer } from './Composer';
import { ConversationList } from './ConversationList';
import { Thread } from './Thread';

export function InboxView({ shops, openConversationId }: { shops: Shop[]; openConversationId?: string | null }) {
  const api = window.shopdesk;
  const [view, setView] = useState<View>('all');
  const [picked, setPicked] = useState<InboxItem | null>(null);
  const selectedId = picked?.id ?? null;
  const { items } = useInbox(view);
  // Opened from elsewhere (e.g. an order's buyer): select it once it is listed.
  useEffect(() => {
    if (!openConversationId) return;
    const item = items.find((i) => i.id === openConversationId);
    if (item) setPicked((cur) => (cur?.id === openConversationId ? cur : item));
  }, [openConversationId, items]);
  const { messages } = useConversation(selectedId);
  // Fresh data while it is listed; the last known copy once it drops out of the filter
  // (e.g. replied to under "Chưa trả lời"), so the open thread never vanishes.
  const selected = items.find((i) => i.id === selectedId) ?? picked;
  const shop = selected ? shops.find((s) => s.id === selected.shopId) : undefined;

  return (
    <div data-testid="inbox" className="flex h-full min-h-0">
      <ConversationList items={items} shops={shops} view={view} onFilter={setView} selectedId={selectedId} onSelect={(id) => setPicked(items.find((i) => i.id === id) ?? null)} />
      {selected ? (
        <>
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="border-b border-gray-200 px-4 py-2 text-sm font-semibold">{selected.buyerName}</div>
            <Thread messages={messages} buyerName={selected.buyerName} />
            <Composer
              key={selected.id}
              latestMessageId={messages.at(-1)?.platformMessageId ?? null}
              send={(text, basedOnMessageId) => api.inbox.send({ conversationId: selected.id, text, basedOnMessageId })}
            />
          </div>
          <BuyerPanel item={selected} shop={shop} onSimulate={() => void api.dev.simulateBuyerMessage(selected.shopId, vi.inbox.simulateText, selected.platformConversationId)} />
        </>
      ) : (
        <div className="flex flex-1 items-center justify-center text-sm text-gray-500">{vi.inbox.pick}</div>
      )}
    </div>
  );
}

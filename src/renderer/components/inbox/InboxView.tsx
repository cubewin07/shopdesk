import { useState } from 'react';
import type { Shop } from '../../../core/domain';
import type { InboxView as View } from '../../../core/inbox/inbox-store';
import { vi } from '../../i18n/vi';
import { useConversation, useInbox } from '../../state/useInbox';
import { BuyerPanel } from './BuyerPanel';
import { Composer } from './Composer';
import { ConversationList } from './ConversationList';
import { Thread } from './Thread';

export function InboxView({ shops }: { shops: Shop[] }) {
  const api = window.shopdesk;
  const [view, setView] = useState<View>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { items } = useInbox(view);
  const { messages } = useConversation(selectedId);
  const selected = items.find((i) => i.id === selectedId) ?? null;
  const shop = selected ? shops.find((s) => s.id === selected.shopId) : undefined;

  return (
    <div data-testid="inbox" className="flex h-full min-h-0">
      <ConversationList items={items} shops={shops} view={view} onFilter={setView} selectedId={selectedId} onSelect={setSelectedId} />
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

import { useEffect, useRef, useState } from 'react';
import type { InboxItem } from '../../../core/inbox/inbox-store';
import type { UnsentMessage } from '../../../core/outbox/outbox';
import type { Shop } from '../../../core/domain';
import type { InboxView as View } from '../../../core/inbox/inbox-store';
import { vi } from '../../i18n/vi';
import { PlatformBadge } from '../PlatformBadge';
import { inShadowWeek } from '../shop-display';
import { useEscalations } from '../../state/useEscalations';
import { useConversation, useInbox, useInboxCounts, useUnsent } from '../../state/useInbox';
import { BuyerPanel } from './BuyerPanel';
import { Composer, type ComposerHandle } from './Composer';
import { ConversationList } from './ConversationList';
import { InlineDraft } from './InlineDraft';
import { refusalLines } from './send-result';
import { Thread } from './Thread';
import { UnsentMessages, type RetryResult } from './UnsentMessages';

export function InboxView({
  shops,
  openConversationId,
  onOpenApprovals,
  onOpenShop,
  shopManagerDryRun = false,
}: {
  shops: Shop[];
  /** ShopManager is in dry run (the shadow week): its shops' replies are only recorded. */
  shopManagerDryRun?: boolean;
  openConversationId?: string | null;
  onOpenApprovals?: () => void;
  onOpenShop?: (shopId: string) => void;
}) {
  const api = window.shopdesk;
  const [view, setView] = useState<View>('all');
  const [picked, setPicked] = useState<InboxItem | null>(null);
  const selectedId = picked?.id ?? null;
  const composerRef = useRef<ComposerHandle>(null);
  const { items } = useInbox(view);
  const counts = useInboxCounts();
  const escalations = useEscalations();
  // Opened from elsewhere (e.g. an order's buyer): select it once it is listed.
  useEffect(() => {
    if (!openConversationId) return;
    const item = items.find((i) => i.id === openConversationId);
    if (item) setPicked((cur) => (cur?.id === openConversationId ? cur : item));
  }, [openConversationId, items]);
  const { messages } = useConversation(selectedId);
  const { unsent, refresh: refreshUnsent } = useUnsent(selectedId);
  const latestMessageId = messages.at(-1)?.platformMessageId ?? null;

  /** Thử lại: the same text as a new owner reply through the whole pipeline; the failed one is put aside. */
  const retry = async (item: UnsentMessage): Promise<RetryResult> => {
    if (!selected) return { ok: false, message: vi.inbox.invalid };
    const res = await api.inbox.send({ conversationId: selected.id, text: item.text, basedOnMessageId: latestMessageId });
    const refusal = refusalLines(res);
    if (refusal) return { ok: false, message: refusal.join(' · ') };
    await api.inbox.dismiss(item.id);
    void refreshUnsent();
    return { ok: true };
  };
  // Fresh data while it is listed; the last known copy once it drops out of the filter
  // (e.g. replied to under "Chưa trả lời"), so the open thread never vanishes.
  const selected = items.find((i) => i.id === selectedId) ?? picked;
  const shop = selected ? shops.find((s) => s.id === selected.shopId) : undefined;
  const shadow = shop ? inShadowWeek(shop, shopManagerDryRun) : false;
  const pendingEscalation = selected ? (escalations.items.find((e) => e.conversationId === selected.id) ?? null) : null;
  const [maxLength, setMaxLength] = useState<number | null>(null);
  useEffect(() => {
    const platform = shop?.platform;
    if (!platform) {
      setMaxLength(null);
      return;
    }
    let live = true;
    void api.policy.limits(platform).then((r) => {
      if (live) setMaxLength(r.maxLength);
    });
    return () => {
      live = false;
    };
  }, [api.policy, shop?.platform]);

  return (
    <div data-testid="inbox" className="flex h-full min-h-0">
      <ConversationList
        items={items}
        shops={shops}
        view={view}
        counts={counts}
        onFilter={setView}
        selectedId={selectedId}
        onSelect={(id) => setPicked(items.find((i) => i.id === id) ?? null)}
      />
      {selected ? (
        <>
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex flex-col gap-0.5 border-b border-line bg-sheet px-6 py-3.5">
              <h1 className="font-display text-xl font-bold tracking-tight">{selected.buyerName}</h1>
              {shop && (
                <span className="flex items-center gap-1.5 text-[13px] text-muted">
                  <PlatformBadge platform={shop.platform} size="xs" />
                  {vi.platform[shop.platform]} · {shop.displayName}
                </span>
              )}
            </div>
            <Thread
              key={selected.id}
              messages={messages}
              buyerName={selected.buyerName}
              footer={
                <UnsentMessages
                  items={unsent}
                  onRetry={retry}
                  onDismiss={(item) => void api.inbox.dismiss(item.id).then(refreshUnsent)}
                />
              }
            />
            {pendingEscalation && (
              <InlineDraft
                key={pendingEscalation.id}
                item={pendingEscalation}
                onActed={escalations.refresh}
                onOpenApprovals={onOpenApprovals}
              />
            )}
            {shadow && (
              <p role="note" data-testid="composer-dry-run-note" className="mx-5 mb-1 text-[13px] text-muted">
                {vi.inbox.unsent.composerDryRun}
              </p>
            )}
            <Composer
              key={selected.id}
              ref={composerRef}
              latestMessageId={latestMessageId}
              maxLength={maxLength}
              pendingDraftNote={pendingEscalation ? vi.inbox.inlineDraft.composerNote : null}
              send={async (text, basedOnMessageId) => {
                const res = await api.inbox.send({ conversationId: selected.id, text, basedOnMessageId });
                void refreshUnsent();
                return res;
              }}
            />
          </div>
          <BuyerPanel
            item={selected}
            shop={shop}
            onSimulate={() => void api.dev.simulateBuyerMessage(selected.shopId, vi.inbox.simulateText, selected.platformConversationId)}
            onInsertProduct={(line) => composerRef.current?.insert(line)}
            onOpenShop={onOpenShop}
          />
        </>
      ) : (
        <div className="flex flex-1 items-center justify-center bg-sheet font-display text-xl font-bold text-quiet">{vi.inbox.pick}</div>
      )}
    </div>
  );
}

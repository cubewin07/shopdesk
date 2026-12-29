import { useEffect, useRef, useState } from 'react';
import type { InboxItem } from '../../../core/inbox/inbox-store';
import type { UnsentMessage } from '../../../core/outbox/outbox';
import type { Platform, Shop } from '../../../core/domain';
import { vi } from '../../i18n/vi';
import { PlatformBadge } from '../PlatformBadge';
import { useOverlayStore } from '../ui/overlay';
import { inShadowWeek } from '../shop-display';
import { inScope, type ShopScope } from '../shop-scope';
import { useHotkeys } from '../../state/useHotkeys';
import { useEscalations } from '../../state/useEscalations';
import { useConversation, useInbox, useInboxCountsByShop, useUnsent } from '../../state/useInbox';
import { BuyerPanel } from './BuyerPanel';
import { Composer, type ComposerHandle } from './Composer';
import { ConversationList } from './ConversationList';
import { InlineDraft } from './InlineDraft';
import { nextAfter } from './next-up';
import { NextUp } from './NextUp';
import { listSections } from './list-sections';
import { listLayout, sumCounts } from './list-state';
import { refusalLines } from './send-result';
import { Thread } from './Thread';
import { keepTypedReply, typedReply } from './typed-replies';
import { unreadMessages } from './unread';
import { UnsentMessages, type RetryResult } from './UnsentMessages';

/** The most the list loads at once (the IPC maximum). */
const LIST_LIMIT = 500;

export function InboxView({
  shops,
  openConversationId,
  onOpenShop,
  shopManagerDryRun,
}: {
  shops: Shop[];
  /** ShopManager is in dry run (the shadow week): its shops' replies are only recorded. */
  shopManagerDryRun?: readonly Platform[];
  openConversationId?: string | null;
  onOpenShop?: (shopId: string) => void;
}) {
  const api = window.shopdesk;
  const [picked, setPicked] = useState<InboxItem | null>(null);
  const selectedId = picked?.id ?? null;
  const [panelOpen, setPanelOpen] = useState(false);
  const [orders, setOrders] = useState<{ of: string; count: number } | null>(null);
  const orderCount = orders && orders.of === selectedId ? orders.count : 0;
  const composerRef = useRef<ComposerHandle>(null);
  // Opened from elsewhere, the chat may be of any shop.
  const [chosen, setScope] = useState<ShopScope>(openConversationId ? 'all' : listLayout.scope);
  // The chosen shop may have been removed meanwhile.
  const scope = shops.some((s) => inScope(s, chosen)) ? chosen : 'all';
  useEffect(() => void (listLayout.scope = scope), [scope]);
  const shown = shops.filter((s) => inScope(s, scope));
  // One shop's chats are loaded on their own, so busier shops never push its older ones out.
  const { items: newest, loaded } = useInbox('all', LIST_LIMIT, scope.startsWith('shop:') ? scope.slice('shop:'.length) : undefined);
  const counts = useInboxCountsByShop();
  const escalations = useEscalations();
  const toApprove = useInbox('waiting_owner');
  const toAnswer = useInbox('needs_reply');
  // Waiting chats are asked for on their own too, so one older than the newest ones is still listed.
  const items = [...newest, ...toApprove.items, ...toAnswer.items].filter((i) => shown.some((s) => s.id === i.shopId));
  // The queue follows the chosen shops, like the list next to it.
  const queue = listSections(items).waiting;
  const next = nextAfter(queue, selectedId);
  // Opened to be answered, the reply box has the cursor; passed with the arrow keys, the list keeps it.
  // A draft of Claude's never gets it: sending one should take a look and a click.
  const [writeTo, setWriteTo] = useState<string | null>(null);
  const open = (item: InboxItem | undefined, browsing = false) => {
    if (!item) return;
    setPicked(item);
    setWriteTo(browsing ? null : item.id);
    if (!browsing && item.id === selectedId) composerRef.current?.focus();
  };
  const overlay = useOverlayStore();
  useHotkeys({
    'mod+j': (e) => {
      if (overlay.isOpen()) return;
      e.preventDefault();
      open(next);
    },
  });
  // Opened from elsewhere (e.g. an order's buyer): select it once it is listed, and only once, so the owner can go on to another.
  const openedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!openConversationId || openedFor.current === openConversationId) return;
    const item = items.find((i) => i.id === openConversationId);
    if (!item) return;
    openedFor.current = openConversationId;
    setPicked(item);
    setWriteTo(item.id);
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
  // Once this buyer needs nothing more, going on is the main thing to do.
  const waitsHere = queue.some((it) => it.id === selectedId);
  const shop = selected ? shops.find((s) => s.id === selected.shopId) : undefined;
  const shadow = shop ? inShadowWeek(shop, shopManagerDryRun) : false;
  const pendingEscalation = selected ? (escalations.items.find((e) => e.conversationId === selected.id) ?? null) : null;
  const draftId = pendingEscalation?.id ?? null;
  // One reply box: Claude's draft, or the owner's own. Decided when a draft appears, so nothing swaps
  // under the owner's hands: what they are typing, or sending, stays.
  const sending = useRef(false);
  const [reply, setReply] = useState<{ draftId: string | null; own: boolean; focus: boolean }>({ draftId: null, own: false, focus: false });
  if (reply.draftId !== draftId) setReply({ draftId, own: selectedId !== null && (sending.current || typedReply(selectedId).trim() !== ''), focus: false });
  const showDraft = pendingEscalation !== null && !reply.own;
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
        counts={counts}
        scope={scope}
        onScope={setScope}
        onOpenShop={onOpenShop}
        selectedId={selectedId}
        onSelect={(id, browsing) => open(items.find((i) => i.id === id), browsing)}
      />
      {selected ? (
        <div className="flex min-w-0 flex-1 flex-col bg-sheet">
          <div className="flex h-[76px] shrink-0 items-center gap-2 border-b border-line-soft px-6">
            <div className="flex min-w-0 flex-1 flex-col">
              <h1 className="truncate text-xl font-semibold tracking-[-0.01em]">{selected.buyerName}</h1>
              {shop && (
                <p className="flex min-w-0 items-center gap-1.5 text-sm text-muted">
                  <PlatformBadge platform={shop.platform} size="xs" />
                  <span data-testid="chat-shop" className="relative truncate">
                    <span className="text-ink">{shop.displayName}</span> <span className="max-xl:sr-only">{vi.inbox.onPlatform(vi.platform[shop.platform])}</span>
                  </span>
                </p>
              )}
            </div>
            {selected.lastMessageFrom !== 'seller_ai' && selected.lastMessageFrom !== 'seller_human' && (
              <button
                type="button"
                data-testid="mark-unread"
                aria-label={vi.inbox.unread.mark}
                title={vi.inbox.unread.mark}
                onClick={() => {
                  // Closed first: an open chat is a read one.
                  setPicked(null);
                  void api.inbox.markUnread(selected.id);
                }}
                className="btn w-10 px-0 text-muted hover:bg-paper hover:text-ink"
              >
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M13.5 5H5.5A2.5 2.5 0 0 0 3 7.5v9A2.5 2.5 0 0 0 5.5 19h13a2.5 2.5 0 0 0 2.5-2.5V11" />
                  <path d="m3.5 7.5 8.5 6 4-2.8" />
                  <circle cx="19" cy="6" r="2.6" fill="currentColor" stroke="none" />
                </svg>
              </button>
            )}
            <button
              type="button"
              data-testid="toggle-buyer-panel"
              aria-expanded={panelOpen}
              aria-controls="buyer-panel"
              onClick={() => setPanelOpen((v) => !v)}
              className={`btn px-4 text-sm text-cobalt ${panelOpen ? 'bg-cobalt-tint' : 'bg-paper hover:bg-cobalt-tint'}`}
            >
              {orderCount > 0 ? vi.inbox.buyerPanel.count(orderCount) : vi.inbox.buyerPanel.show}
            </button>
            {next && (
              <button type="button" data-testid="next-buyer" title={`${next.buyerName} (⌘J)`} aria-keyshortcuts="Meta+J" onClick={() => open(next)} className={waitsHere ? 'btn bg-paper px-4 text-sm text-cobalt hover:bg-cobalt-tint' : 'btn-primary text-sm'}>
                {vi.inbox.nextUp.next}
              </button>
            )}
          </div>
          {/* The orders stand under the bar, so opening them never squeezes the names or moves its buttons. */}
          <div className="relative flex min-h-0 flex-1">
            <div className="flex min-w-0 flex-1 flex-col">
              {/* Siblings need keys of their own: with one key for both, React left the last buyer's messages in the next buyer's chat. */}
              <Thread
                key={`thread-${selected.id}`}
                messages={messages}
                buyerName={selected.buyerName}
                unread={picked ? unreadMessages(picked) : 0}
                footer={
                  <UnsentMessages
                    items={unsent}
                    onRetry={retry}
                    onDismiss={(item) => void api.inbox.dismiss(item.id).then(refreshUnsent)}
                  />
                }
              />
              {showDraft && (
                <InlineDraft
                  key={pendingEscalation.id}
                  item={pendingEscalation}
                  onActed={escalations.refresh}
                  onWriteOwn={() => setReply({ draftId, own: true, focus: true })}
                />
              )}
              {shadow && (
                <p role="note" data-testid="composer-dry-run-note" className="chat-column pb-1 text-note text-muted">
                  {vi.inbox.unsent.composerDryRun}
                </p>
              )}
              {!showDraft && <Composer
                key={`composer-${selected.id}`}
                ref={composerRef}
                autoFocus={reply.focus || writeTo === selected.id}
                latestMessageId={latestMessageId}
                initialText={typedReply(selected.id)}
                onTextChange={(text) => keepTypedReply(selected.id, text)}
                onTyping={(active) => void api.inbox.typing(selected.id, active)}
                maxLength={maxLength}
                placeholder={shop && vi.inbox.placeholderFrom(shop.displayName, vi.platform[shop.platform])}
                onShowDraft={pendingEscalation ? () => setReply({ draftId, own: false, focus: false }) : undefined}
                send={async (text, basedOnMessageId) => {
                  sending.current = true;
                  try {
                    const res = await api.inbox.send({ conversationId: selected.id, text, basedOnMessageId });
                    void refreshUnsent();
                    return res;
                  } finally {
                    sending.current = false;
                  }
                }}
              />}
            </div>
            <BuyerPanel
              item={selected}
              shop={shop}
              onSimulate={() => void api.dev.simulateBuyerMessage(selected.shopId, vi.inbox.simulateText, selected.platformConversationId)}
              onInsertProduct={(line) => {
                // Over the chat, the panel would cover the line it just wrote.
                if (!window.matchMedia?.('(min-width: 1280px)')?.matches) setPanelOpen(false);
                if (!showDraft) return composerRef.current?.insert(line);
                const typed = typedReply(selected.id);
                keepTypedReply(selected.id, typed ? `${typed}\n${line}` : line);
                void api.inbox.typing(selected.id, true);
                setReply({ draftId, own: true, focus: true });
              }}
              onOpenShop={onOpenShop}
              onOrders={(of, count) => setOrders({ of, count })}
              open={panelOpen}
            />
          </div>
        </div>
      ) : (
        loaded && toApprove.loaded && toAnswer.loaded && (
          <NextUp queue={queue} hasConversations={items.length > 0 || sumCounts(counts, shops).all > 0} onOpen={open} />
        )
      )}
    </div>
  );
}

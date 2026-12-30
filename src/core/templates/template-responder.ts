import type { AuditLog } from '../audit';
import type { Shop } from '../domain';
import type { EscalationsStore } from '../escalations/escalations-store';
import type { EventBus } from '../events';
import type { InboxStore } from '../inbox/inbox-store';
import type { OrdersStore } from '../orders/orders-store';
import { checkSensitivity } from '../policy/sensitivity';
import type { ReplyService } from '../replies/reply-service';
import { matchTemplate } from './templates';

export interface TemplateResponderDeps {
  inbox: InboxStore;
  escalations: EscalationsStore;
  orders: OrdersStore;
  replies: ReplyService;
  audit: AuditLog;
  shopOf: (shopId: string) => Shop | null;
  /** Replies to the conversation still waiting to be sent (the outbox). */
  pendingCount: (conversationId: string) => number;
}

/**
 * Drafts the owner's quick replies before Claude sees a buyer message. Templates never skip the
 * pipeline: in `draft_only` shops, and for owner-only templates, the reply becomes an escalation
 * draft; otherwise it goes through ReplyService (gate → guard → outbox). Anything sensitive that a
 * harmless template doesn't cover is left to Claude.
 *
 * Subscribes to `inbox.updated` by type, so it runs before the EventFeed's catch-all listener and
 * `handled()` is current when the feed decides whether to wake Claude.
 */
export class TemplateResponder {
  /** Conversation id → the buyer message id a template answered. */
  private readonly answered = new Map<string, string>();
  private readonly off: () => void;

  constructor(
    bus: EventBus,
    private readonly d: TemplateResponderDeps,
  ) {
    this.off = bus.on('inbox.updated', (e) => {
      if (e.live) this.consider(e.conversationId);
    });
  }

  /** True when a template already answered the conversation's latest buyer message. */
  handled(conversationId: string): boolean {
    const latest = this.latestBuyerMessageId(conversationId);
    return latest !== null && this.answered.get(conversationId) === latest;
  }

  dispose(): void {
    this.off();
  }

  private consider(conversationId: string): void {
    const { inbox, escalations, replies } = this.d;
    const conv = inbox.get(conversationId);
    if (!conv || conv.lastMessageFrom !== 'buyer' || escalations.pendingFor(conversationId)) return;
    if (conv.counterpart === 'non_buyer') return; // another shop's promotion: replies refuse it anyway
    // A reply is on its way (an approved draft resolves before a slow platform send lands).
    if (this.d.pendingCount(conversationId) > 0) return;
    const shop = this.d.shopOf(conv.shopId);
    if (!shop || shop.mode === 'off') return;

    const buyerTexts = inbox.buyerMessagesSinceShopReply(conversationId).map((m) => m.text ?? '');
    const match = matchTemplate(buyerTexts);
    const basedOn = this.latestBuyerMessageId(conversationId);
    if (!match || !basedOn) return;

    const gate = checkSensitivity({ mode: 'auto', buyerTexts, linkedOrderStatuses: this.d.orders.forConversation(conversationId).map((o) => o.status) });
    const topics = gate.escalate ? gate.categories : [];
    if (gate.escalate && !match.escalate) return;

    let outcome: string;
    if (match.escalate || shop.mode !== 'auto') {
      const r = replies.escalate({
        conversationId,
        category: `template:${match.id}`,
        reason: ['template', ...topics].join(','),
        draftReply: match.text,
        sendHoldingMessage: false,
      });
      outcome = r.status;
    } else {
      outcome = replies.sendReply({ conversationId, text: match.text, basedOnMessageId: basedOn, confidence: 'high' }).status;
    }
    if (outcome === 'stale' || outcome === 'held') return; // a person has this chat: nothing was drafted
    if (outcome === 'escalated' || outcome === 'sent' || outcome === 'blocked') this.answered.set(conversationId, basedOn);
    this.d.audit.record({ actor: 'system', action: 'template.drafted', shopId: shop.id, conversationId, details: { platform: shop.platform, templateId: match.id, outcome, topics } });
  }

  private latestBuyerMessageId(conversationId: string): string | null {
    const buyer = this.d.inbox.buyerMessagesSinceShopReply(conversationId);
    return buyer.at(-1)?.platformMessageId ?? null;
  }
}

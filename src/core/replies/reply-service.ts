import type { AnswersStore } from '../answers/answers-store';
import type { AuditLog } from '../audit';
import type { Shop } from '../domain';
import type { EscalationsStore } from '../escalations/escalations-store';
import type { EventBus } from '../events';
import type { HandbookStore } from '../handbooks/handbook-store';
import type { InboxStore } from '../inbox/inbox-store';
import type { OrdersStore } from '../orders/orders-store';
import type { EnqueueInput, EnqueueResult, Outbox } from '../outbox/outbox';
import { checkSensitivity, type GateReason } from '../policy/sensitivity';
import type { GuardReason } from '../policy/guard';
import type { Settings } from '../settings';
import type { ChatHolds } from './chat-holds';
import { holdingDelayMinutes } from './holding-delay';

export { HOLDING_DELAY_KEY, HOLDING_DELAYS, holdingDelay, type HoldingDelay } from './holding-delay';

export interface ReplyServiceDeps {
  inbox: InboxStore;
  escalations: EscalationsStore;
  handbooks: HandbookStore;
  settings: Settings;
  orders: OrdersStore;
  /** The answer history: every Claude answer queued for a buyer. */
  answers: AnswersStore;
  audit: AuditLog;
  bus: EventBus;
  shopOf: (shopId: string) => Shop | null;
  /** Steps 2–5 of the pipeline: ConnectorHost.send (guard → freshness → queue). */
  send: (req: EnqueueInput) => EnqueueResult;
  /** What is on its way to a buyer, and whether a person has answered. Sending goes through `send` only. */
  outbox: Pick<Outbox, 'pendingCount' | 'personPending' | 'personSent' | 'personAnswered' | 'claudeSending' | 'openQuestions'>;
  /** Chats a person is typing in. */
  holds: ChatHolds;
  now?: () => Date;
}


export interface SendReplyRequest {
  conversationId: string;
  text: string;
  basedOnMessageId: string | null;
  /** Default true: one message per line. */
  splitLines?: boolean;
  confidence?: 'high' | 'low';
}

export type SendReplyResult =
  | { status: 'sent'; outboxIds: string[] }
  | { status: 'escalated'; reasons: string[]; escalationId: string }
  | { status: 'blocked'; reasons: GuardReason[]; escalationId: string }
  | { status: 'stale' }
  /** A person is typing in this chat. */
  | { status: 'held' }
  | { status: 'paused' }
  | { status: 'invalid'; error: string };

export interface EscalateRequest {
  conversationId: string;
  category: string;
  reason: string;
  draftReply: string | null;
  /** Default true. Scheduled only when the escalation is new; sent after the holding delay if the owner hasn't answered. */
  sendHoldingMessage?: boolean;
}

export type EscalateResult =
  | { status: 'escalated'; escalationId: string; holding: 'scheduled' | 'skipped' }
  | { status: 'stale' }
  /** A person is typing in this chat. */
  | { status: 'held' }
  | { status: 'paused' }
  | { status: 'invalid'; error: string };

/** A person's own reply to a buyer, typed in the chat. */
export interface AnswerRequest {
  conversationId: string;
  text: string;
  basedOnMessageId: string | null;
}

/** `claude_sending`: Claude's reply is leaving right now. Nothing was queued; the person reads it and decides. */
export type AnswerResult = EnqueueResult | { status: 'claude_sending'; text: string };

export type OperatorAction = 'send' | 'edit' | 'instruct' | 'ignore';
export type ActResult = { status: 'done' } | { status: 'blocked'; reasons: GuardReason[] } | { status: 'stale' } | { status: 'invalid'; error: string };

/**
 * Step 1 of the outgoing pipeline (spec §6.4) plus escalations and the operator's actions.
 * The gate here can only turn a send into an escalation; everything that reaches a buyer
 * still goes through `send` (the outbox).
 */
export class ReplyService {
  constructor(private readonly deps: ReplyServiceDeps) {
    // Also while ShopDesk was closed: the backfill announces what a person typed on the platform.
    deps.bus.on('inbox.updated', (e) => this.closeIfAnswered(e.conversationId));
    deps.bus.on('chat.hold_ended', (e) => this.offerTheRest(e.conversationId, e.dropped));
  }

  sendReply(req: SendReplyRequest): SendReplyResult {
    const { inbox, escalations, orders } = this.deps;
    const ctx = this.context(req.conversationId);
    if ('status' in ctx) return ctx;
    const taken = this.takenByPerson(req.conversationId);
    if (taken) return { status: taken };

    if (escalations.pendingFor(req.conversationId)) {
      return this.escalateFromReply(req, ['already_waiting_owner'], 'already_waiting_owner');
    }

    const instruction = escalations.unusedInstruction(req.conversationId);
    if (!instruction) {
      const gate = checkSensitivity({
        mode: ctx.shop.mode,
        buyerTexts: [...inbox.buyerMessagesSinceShopReply(req.conversationId), ...this.deps.outbox.openQuestions(req.conversationId)].map((m) => m.text ?? ''),
        linkedOrderStatuses: orders.forConversation(req.conversationId).map((o) => o.status),
        confidence: req.confidence,
      });
      if (gate.escalate) return this.escalateFromReply(req, gate.reasons, gate.categories[0] ?? gate.reasons[0]!);
    }

    const question = instruction ? escalations.buyerTexts(instruction.id) : inbox.buyerMessagesSinceShopReply(req.conversationId).map((m) => m.text ?? '');
    const res = this.deps.send({
      conversationId: req.conversationId,
      text: req.text,
      origin: instruction ? 'ai_after_instruction' : 'ai_auto',
      basedOnMessageId: req.basedOnMessageId,
      splitLines: req.splitLines ?? true,
    });
    switch (res.status) {
      case 'queued':
        if (instruction) escalations.markInstructionUsed(instruction.id);
        this.deps.answers.record({ conversationId: req.conversationId, kind: instruction ? 'instructed' : 'auto', question, text: req.text, escalationId: instruction?.id ?? null, outboxIds: res.outboxIds });
        return { status: 'sent', outboxIds: res.outboxIds };
      case 'blocked': {
        const opened = this.open({ conversationId: req.conversationId, category: 'guard_blocked', reason: res.reasons.join(','), draftReply: req.text }, true);
        return { status: 'blocked', reasons: res.reasons, escalationId: opened.escalationId };
      }
      case 'stale':
        return { status: 'stale' };
      case 'invalid':
        return res;
    }
  }

  escalate(req: EscalateRequest): EscalateResult {
    const ctx = this.context(req.conversationId);
    if ('status' in ctx) return ctx;
    const taken = this.takenByPerson(req.conversationId);
    if (taken) return { status: taken };
    return { status: 'escalated', ...this.open(req, req.sendHoldingMessage ?? true) };
  }

  markHandled(conversationId: string, note?: string): { status: 'handled' } | { status: 'invalid'; error: string } {
    const owner = this.deps.inbox.shopOf(conversationId);
    if (!owner) return { status: 'invalid', error: 'unknown_conversation' };
    this.deps.inbox.setState(conversationId, 'handled', note);
    this.deps.audit.record({ actor: 'claude', action: 'conversation.handled', shopId: owner.shopId, conversationId, details: { note: note ?? null } });
    return { status: 'handled' };
  }

  /** A person answers the buyer directly. It beats Claude's queued replies and closes its draft (R1, R3, R5). */
  answer(req: AnswerRequest): AnswerResult {
    const leaving = this.deps.outbox.claudeSending(req.conversationId);
    if (leaving !== null) {
      this.deps.holds.hold(req.conversationId); // the rest of Claude's reply stops here
      return { status: 'claude_sending', text: leaving };
    }
    const res = this.deps.send({ ...req, origin: 'human_app' });
    if (res.status === 'queued') {
      const { escalations } = this.deps;
      const draft = escalations.pendingFor(req.conversationId);
      if (draft) this.resolve(draft.id, 'answered', 'operator');
      const instruction = escalations.unusedInstruction(req.conversationId);
      if (instruction) escalations.markInstructionUsed(instruction.id);
      this.deps.holds.release(req.conversationId);
    }
    return res;
  }

  /** The operator's answer to an escalation (Gửi / Sửa / Bảo Claude / Bỏ qua). */
  act(escalationId: string, action: OperatorAction, text?: string, opts: { by?: 'operator' | 'owner' } = {}): ActResult {
    const by = opts.by ?? 'operator';
    const { escalations, inbox } = this.deps;
    const esc = escalations.get(escalationId);
    if (!esc || esc.status !== 'pending') return { status: 'invalid', error: 'not_pending' };
    const ownerText = text?.trim() ?? '';
    if ((action === 'edit' || action === 'instruct') && !ownerText) return { status: 'invalid', error: 'text_required' };

    if (action === 'send' || action === 'edit') {
      const body = action === 'send' ? esc.draftText : ownerText;
      if (!body?.trim()) return { status: 'invalid', error: 'no_draft' };
      // Based on what the draft (or the owner's view) last covered, so a buyer who wrote again makes it stale.
      const latest = inbox.stats(esc.conversationId).latestMessageId;
      const res = this.deps.send({ conversationId: esc.conversationId, text: body, origin: by === 'owner' ? 'owner_telegram' : 'human_app', basedOnMessageId: esc.basedOnMessageId ?? latest });
      if (res.status === 'stale') {
        // Show the owner the new messages; their next try is based on them.
        escalations.markSeen(esc.id, latest);
        this.deps.bus.emit({ type: 'escalation.changed', escalationId: esc.id, conversationId: esc.conversationId, status: 'pending' });
      }
      if (res.status !== 'queued') return res;
      this.deps.holds.release(esc.conversationId);
      this.deps.answers.record({ conversationId: esc.conversationId, kind: action === 'send' ? 'approved' : 'edited', question: escalations.buyerTexts(esc.id), text: body, escalationId: esc.id, outboxIds: res.outboxIds });
      this.resolve(esc.id, action === 'send' ? 'sent_draft' : 'sent_edited', by, action === 'edit' ? ownerText : undefined);
      return { status: 'done' };
    }
    this.deps.holds.release(esc.conversationId);
    // Only what a person sends after this cancels the instruction.
    if (action === 'instruct') escalations.markSeen(esc.id, inbox.stats(esc.conversationId).latestMessageId);
    this.resolve(esc.id, action === 'instruct' ? 'instructed' : 'ignored', by, action === 'instruct' ? ownerText : undefined);
    return { status: 'done' };
  }

  /**
   * Sends the holding message of every escalation whose delay ran out while the owner hadn't answered.
   * Runs on a timer. It only ever goes through the outbox, and is dropped (never retried) when the shop
   * is off, someone from the shop already replied, a reply is waiting to be sent, or the guard or
   * freshness check refuses it. While Claude is paused it waits. Returns how many were queued.
   */
  sendDueHolding(): number {
    const { escalations, handbooks, inbox, audit, bus, settings, holds } = this.deps;
    if (settings.isPaused()) return 0;
    let queued = 0;
    for (const esc of escalations.holdingDue(this.now())) {
      if (holds.active(esc.conversationId)) continue; // a person is typing: later, if still needed
      const shop = this.deps.shopOf(esc.shopId);
      const text = shop ? handbooks.holdingMessage(shop.id, shop.platform) : null;
      let result: string;
      if (!shop || shop.mode === 'off' || !text) result = 'skipped';
      else if (inbox.buyerMessagesSinceShopReply(esc.conversationId).length === 0 || this.deps.outbox.pendingCount(esc.conversationId) > 0) result = 'answered';
      else result = this.deps.send({ conversationId: esc.conversationId, text, origin: 'ai_auto', basedOnMessageId: inbox.stats(esc.conversationId).latestMessageId }).status;
      if (result === 'queued') {
        escalations.markHoldingSent(esc.id);
        queued++;
      } else escalations.clearHoldingDue(esc.id);
      audit.record({ actor: 'system', action: 'escalation.holding', shopId: esc.shopId, conversationId: esc.conversationId, details: { escalationId: esc.id, result } });
      // Sent or dropped, the countdown is over: the app and the phone cards must stop showing it.
      bus.emit({ type: 'escalation.changed', escalationId: esc.id, conversationId: esc.conversationId, status: 'pending' });
    }
    return queued;
  }

  /** Expire escalations older than `maxAgeMs`. Nothing is ever sent on timeout (spec §6.4). Returns the count. */
  expireStale(maxAgeMs: number): number {
    const expired = this.deps.escalations.expireOlderThan(maxAgeMs);
    for (const e of expired) {
      this.deps.audit.record({ actor: 'system', action: 'escalation.expired', shopId: e.shopId, conversationId: e.conversationId, details: { escalationId: e.id } });
      this.deps.bus.emit({ type: 'escalation.changed', escalationId: e.id, conversationId: e.conversationId, status: 'expired' });
    }
    return expired.length;
  }

  /**
   * A person always beats Claude: they are typing (R6), or their reply has reached the buyer or is on
   * its way (R4). After "Bảo Claude", only replies sent since the instruction count.
   */
  private takenByPerson(conversationId: string): 'held' | 'stale' | null {
    const { outbox, escalations, holds } = this.deps;
    if (holds.active(conversationId)) return 'held';
    const instruction = escalations.unusedInstruction(conversationId);
    // With an instruction still open, nothing was sent from ShopDesk after it: `answer` would have used it up.
    const answered = outbox.personPending(conversationId) || outbox.personAnswered(conversationId, instruction?.basedOnMessageId) || (!instruction && outbox.personSent(conversationId));
    return answered ? 'stale' : null;
  }

  /** A person answered on the platform itself: the draft, or an instruction Claude hasn't used, is settled. */
  private closeIfAnswered(conversationId: string): void {
    const { escalations, outbox } = this.deps;
    const draft = escalations.pendingFor(conversationId);
    if (draft && outbox.personAnswered(conversationId, draft.basedOnMessageId)) this.resolve(draft.id, 'answered', 'system');
    const instruction = escalations.unusedInstruction(conversationId);
    if (instruction && outbox.personAnswered(conversationId, instruction.basedOnMessageId)) escalations.markInstructionUsed(instruction.id);
  }

  /**
   * Typing stopped a reply of Claude's after its first line had left, and then nobody wrote. The chat looks
   * answered, so Claude isn't told of it again: the owner gets the rest as a draft. Nothing is sent.
   */
  private offerTheRest(conversationId: string, dropped: readonly string[]): void {
    const { inbox, outbox, escalations } = this.deps;
    if (dropped.length === 0 || escalations.pendingFor(conversationId)) return;
    if (outbox.personPending(conversationId) || outbox.personSent(conversationId) || outbox.personAnswered(conversationId)) return;
    // Nothing of it left, or the buyer wrote again: Claude is told of the chat and reads all of it.
    if (inbox.get(conversationId)?.needsReply && outbox.claudeSending(conversationId) === null) return;
    this.open({ conversationId, category: 'cut_short', reason: 'cut_short', draftReply: dropped.join('\n') }, false);
  }

  private context(conversationId: string): { shop: Shop } | { status: 'paused' } | { status: 'invalid'; error: string } {
    const owner = this.deps.inbox.shopOf(conversationId);
    const shop = owner ? this.deps.shopOf(owner.shopId) : null;
    if (!shop) return { status: 'invalid', error: 'unknown_conversation' };
    // Ads, vouchers and vendor pitches: Claude never answers or escalates them (decision 2026-12-21).
    if (this.deps.inbox.get(conversationId)?.counterpart === 'non_buyer') return { status: 'invalid', error: 'not_a_buyer' };
    if (this.deps.settings.isPaused() || shop.mode === 'off') return { status: 'paused' };
    return { shop };
  }

  private escalateFromReply(req: SendReplyRequest, reasons: (GateReason | string)[], category: string): SendReplyResult {
    const opened = this.open({ conversationId: req.conversationId, category, reason: reasons.join(','), draftReply: req.text }, true);
    return { status: 'escalated', reasons, escalationId: opened.escalationId };
  }

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  private open(req: EscalateRequest, wantHolding: boolean): { escalationId: string; holding: 'scheduled' | 'skipped' } {
    const { escalations, handbooks, audit, bus } = this.deps;
    const owner = this.deps.inbox.shopOf(req.conversationId);
    const shop = owner ? this.deps.shopOf(owner.shopId) : null;
    const minutes = holdingDelayMinutes(this.deps.settings);
    const plan = wantHolding && minutes !== null && shop !== null && handbooks.holdingMessage(shop.id, shop.platform) !== null;
    const holdingDueAt = plan ? new Date(this.now().getTime() + minutes * 60_000).toISOString() : null;
    const { escalation, created } = escalations.open({ conversationId: req.conversationId, category: req.category, reason: req.reason, draftText: req.draftReply, holdingDueAt });
    const holding = created && escalation.holdingDueAt ? 'scheduled' : 'skipped';
    audit.record({
      actor: 'claude',
      action: created ? 'escalation.opened' : 'escalation.updated',
      shopId: escalation.shopId,
      conversationId: req.conversationId,
      details: { escalationId: escalation.id, category: req.category, reason: req.reason, holding },
    });
    bus.emit({ type: 'escalation.changed', escalationId: escalation.id, conversationId: req.conversationId, status: 'pending' });
    return { escalationId: escalation.id, holding };
  }

  private resolve(id: string, status: 'sent_draft' | 'sent_edited' | 'instructed' | 'ignored' | 'answered', by: 'operator' | 'owner' | 'system', ownerText?: string): void {
    const esc = this.deps.escalations.resolve(id, status, ownerText);
    this.deps.audit.record({ actor: by, action: `escalation.${status}`, shopId: esc.shopId, conversationId: esc.conversationId, details: { escalationId: id } });
    this.deps.bus.emit({ type: 'escalation.changed', escalationId: id, conversationId: esc.conversationId, status });
  }
}

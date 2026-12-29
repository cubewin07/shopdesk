import type { AuditLog } from '../core/audit';
import type { Shop } from '../core/domain';
import type { DutyRoster } from '../core/duty';
import type { EscalationsStore } from '../core/escalations/escalations-store';
import type { AutopilotAlert, EventBus } from '../core/events';
import type { HandbookStore } from '../core/handbooks/handbook-store';
import type { InboxStore } from '../core/inbox/inbox-store';
import { ordersForClaude } from '../core/orders/orders-for-claude';
import type { OrdersStore } from '../core/orders/orders-store';
import type { ProductsStore } from '../core/orders/products-store';
import type { Outbox } from '../core/outbox/outbox';
import type { ReplyService } from '../core/replies/reply-service';
import type { Settings } from '../core/settings';
import { AUTOPILOT_INSTRUCTIONS, buildContext, type RunContext } from './context';
import { lookupTools } from './lookup-tools';
import { currentModel, type AutopilotModel, type DecideOutcome, type DecisionModel } from './model';
import type { RunOutcome, RunsStore, RunTrigger } from './runs-store';

export type { AutopilotAlert } from '../core/events';

export interface AutopilotDeps {
  bus: EventBus;
  settings: Settings;
  roster: DutyRoster;
  runs: RunsStore;
  replies: ReplyService;
  /** A reply still waiting to be sent means the conversation is answered: running again would only come back stale. */
  outbox: Pick<Outbox, 'pendingCount' | 'personSent'>;
  /** Chats a person is typing in: a run there would be paid for nothing. */
  holds: { active(conversationId: string): boolean };
  inbox: InboxStore;
  orders: OrdersStore;
  products: ProductsStore;
  escalations: EscalationsStore;
  handbooks: HandbookStore;
  shops: { get(id: string): Shop | null; list(): Shop[] };
  audit: AuditLog;
  /** The Claude client, or null while there is no usable API key. */
  model: () => DecisionModel | null;
  log: (msg: string) => void;
  now?: () => Date;
}

export const SETTING = {
  enabled: 'autopilot.enabled',
  model: 'autopilot.model',
  dailyLimit: 'autopilot.dailyLimit',
  debounceSeconds: 'autopilot.debounceSeconds',
} as const;

const DEFAULT_DAILY_LIMIT = 300;
const DEFAULT_DEBOUNCE_SECONDS = 15;
const MAX_IN_FLIGHT = 3;
const COOLDOWN_MS = 2 * 60_000;

interface Job {
  conversationId: string;
  trigger: RunTrigger;
}

/** Positive number from a setting, or the default. */
const positive = (v: string | null, fallback: number) => {
  const n = Number(v);
  return v !== null && Number.isFinite(n) && n > 0 ? n : fallback;
};

/**
 * The built-in autopilot (spec §6.11): a code-controlled workflow. For each conversation that
 * needs a reply on a shop it holds, it asks the model for a decision and carries it out through
 * ReplyService — the same §6.4 pipeline as every other reply. Uncertainty always ends with the
 * owner; errors never touch the conversation.
 */
export class Autopilot {
  private readonly queue: Job[] = [];
  private readonly queued = new Set<string>();
  private readonly inFlight = new Set<string>();
  /** Conversations that changed while their run was in flight: run them again afterwards. */
  private readonly again = new Map<string, RunTrigger>();
  private readonly staleRetried = new Set<string>();
  private readonly cooling = new Map<string, number>();
  /** Chats whose reply was only recorded (dry run): the message it answered, and whether the shop was in Chạy thử. */
  private readonly dryRunAnswered = new Map<string, { messageId: string | null; shopDryRun: boolean }>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly running = new Set<Promise<void>>();
  private offs: (() => void)[] = [];
  private started = false;
  private lastError: AutopilotAlert | null = null;

  constructor(private readonly d: AutopilotDeps) {}

  start(): void {
    if (this.started) return;
    this.started = true;
    this.offs = [
      this.d.bus.on('inbox.updated', (e) => {
        if (e.live && this.d.roster.holder(e.shopId) === 'autopilot') this.debounce(e.conversationId);
      }),
      this.d.bus.on('escalation.changed', (e) => {
        if (e.status === 'instructed') this.enqueue({ conversationId: e.conversationId, trigger: 'instruction' });
      }),
      this.d.bus.on('chat.hold_ended', (e) => {
        const shop = this.d.shops.get(e.shopId);
        if (shop && !this.answeredInDryRun(e.conversationId, shop)) this.enqueue({ conversationId: e.conversationId, trigger: 'buyer' });
      }),
      this.d.bus.on('outbox.failed', (e) => {
        if (e.reason === 'dry_run') this.dryRunAnswered.set(e.conversationId, { messageId: this.latestBuyerMessage(e.conversationId), shopDryRun: this.d.shops.get(e.shopId)?.dryRun ?? false });
      }),
    ];
  }

  stop(): void {
    this.started = false;
    for (const off of this.offs) off();
    this.offs = [];
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    this.queue.length = 0;
    this.queued.clear();
  }

  /** The 60 s sweep: every waiting conversation and unused owner instruction on autopilot shops. */
  tick(): void {
    if (!this.started || !this.active()) return;
    for (const shop of this.d.roster.autopilotShops(this.d.shops.list())) {
      if (shop.mode === 'off') continue;
      for (const c of this.d.inbox.list({ view: 'all', shopId: shop.id, limit: 200 })) {
        if (this.d.escalations.unusedInstruction(c.id)) this.enqueue({ conversationId: c.id, trigger: 'instruction' });
        else if (c.needsReply && !this.answeredInDryRun(c.id, shop)) this.enqueue({ conversationId: c.id, trigger: 'sweep' });
      }
    }
  }

  private latestBuyerMessage(conversationId: string): string | null {
    return this.d.inbox.stats(conversationId).latestBuyerMessageId;
  }

  /** A dry-run reply leaves the chat waiting: don't answer the same message again until the buyer writes or the shop goes live. */
  private answeredInDryRun(conversationId: string, shop: Shop): boolean {
    const a = this.dryRunAnswered.get(conversationId);
    return a !== undefined && a.shopDryRun === shop.dryRun && a.messageId === this.latestBuyerMessage(conversationId);
  }

  /** Resolves once nothing is queued or running. */
  async idle(): Promise<void> {
    while (this.running.size > 0) await Promise.all(this.running);
  }

  /** The owner switched the autopilot on again or saved a new key: the old alert no longer applies. */
  clearError(): void {
    this.lastError = null;
  }

  state(): { running: boolean; lastError: AutopilotAlert | null; inFlight: number } {
    return { running: this.started && this.active(), lastError: this.lastError, inFlight: this.inFlight.size };
  }

  private now(): number {
    return (this.d.now?.() ?? new Date()).getTime();
  }

  private active(): boolean {
    return this.d.settings.get(SETTING.enabled) === '1' && !this.d.settings.isPaused() && this.d.model() !== null;
  }

  private modelId(): AutopilotModel {
    return currentModel(this.d.settings.get(SETTING.model));
  }

  /** Buyers often send several messages in a row: wait until they pause. */
  private debounce(conversationId: string): void {
    const existing = this.timers.get(conversationId);
    if (existing) clearTimeout(existing);
    const ms = positive(this.d.settings.get(SETTING.debounceSeconds), DEFAULT_DEBOUNCE_SECONDS) * 1000;
    this.timers.set(
      conversationId,
      setTimeout(() => {
        this.timers.delete(conversationId);
        this.enqueue({ conversationId, trigger: 'buyer' });
      }, ms),
    );
  }

  private enqueue(job: Job): void {
    if (!this.started) return;
    if (this.inFlight.has(job.conversationId)) {
      if (job.trigger !== 'sweep') this.again.set(job.conversationId, job.trigger);
      return;
    }
    if (this.queued.has(job.conversationId)) return;
    this.queued.add(job.conversationId);
    this.queue.push(job);
    this.pump();
  }

  private pump(): void {
    while (this.started && this.inFlight.size < MAX_IN_FLIGHT && this.queue.length > 0) {
      const job = this.queue.shift()!;
      this.queued.delete(job.conversationId);
      if (!this.eligible(job.conversationId)) continue;
      if (this.overDailyLimit()) return this.disable('daily_limit');
      this.inFlight.add(job.conversationId);
      const p: Promise<void> = this.run(job)
        .catch((err: unknown) => this.d.log(`autopilot run failed: ${err instanceof Error ? err.name : 'error'}`))
        .finally(() => {
          this.inFlight.delete(job.conversationId);
          this.running.delete(p);
          const trigger = this.again.get(job.conversationId);
          this.again.delete(job.conversationId);
          if (trigger) this.enqueue({ conversationId: job.conversationId, trigger });
          this.pump();
        });
      this.running.add(p);
    }
  }

  private eligible(conversationId: string): boolean {
    if (!this.active()) return false;
    const item = this.d.inbox.get(conversationId);
    const shop = item ? this.d.shops.get(item.shopId) : null;
    if (!item || !shop || shop.mode === 'off' || this.d.roster.holder(shop.id) !== 'autopilot') return false;
    if ((this.cooling.get(conversationId) ?? 0) > this.now()) return false;
    if (this.d.outbox.pendingCount(conversationId) > 0 || this.d.holds.active(conversationId)) return false;
    if (this.d.escalations.unusedInstruction(conversationId)) return true;
    // A person's reply can be sent before its copy is in the inbox: until then the chat still looks unanswered.
    return item.needsReply && !this.d.escalations.pendingFor(conversationId) && !this.d.outbox.personSent(conversationId);
  }

  private overDailyLimit(): boolean {
    const midnight = new Date(this.now());
    midnight.setHours(0, 0, 0, 0);
    const limit = positive(this.d.settings.get(SETTING.dailyLimit), DEFAULT_DAILY_LIMIT);
    return this.d.runs.countSince(midnight.toISOString()) + this.inFlight.size >= limit;
  }

  private alert(kind: AutopilotAlert): void {
    this.lastError = kind;
    this.d.bus.emit({ type: 'autopilot.alert', kind });
  }

  private disable(kind: AutopilotAlert): void {
    this.d.settings.set(SETTING.enabled, '0');
    this.alert(kind);
    this.d.bus.emit({ type: 'autopilot.changed' });
  }

  private async run(job: Job): Promise<void> {
    const model = this.d.model();
    const ctx = buildContext(job.conversationId, this.d);
    if (!model || !ctx) return;
    const modelId = this.modelId();
    const started = this.now();
    let outcome: DecideOutcome;
    try {
      outcome = await model.decide({ model: modelId, instructions: AUTOPILOT_INSTRUCTIONS, handbook: ctx.handbook.text, turn: ctx.turn, tools: lookupTools(ctx.shopId, { ...this.d, orders: ordersForClaude(this.d.orders) }, ctx.conversationId) });
    } catch {
      outcome = { kind: 'error', error: 'unknown' };
    }
    const { result, error } = this.act(ctx, outcome);
    if (result === 'stale' && !this.staleRetried.has(ctx.conversationId)) {
      this.staleRetried.add(ctx.conversationId);
      this.again.set(ctx.conversationId, 'buyer');
    } else if (result !== 'stale') {
      this.staleRetried.delete(ctx.conversationId);
    }
    if (result !== 'error' && this.lastError !== 'daily_limit') this.lastError = null;

    const decision = outcome.kind === 'decision' ? outcome.decision : null;
    const runId = this.d.runs.record({
      shopId: ctx.shopId,
      conversationId: ctx.conversationId,
      trigger: job.trigger,
      model: modelId,
      servedBy: 'servedBy' in outcome ? outcome.servedBy : null,
      handbookVersion: ctx.handbook.version,
      input: { turn: ctx.turn, toolCalls: outcome.kind === 'decision' ? outcome.toolCalls : [] },
      decision,
      outcome: result,
      error,
      usage: 'usage' in outcome ? outcome.usage : null,
      latencyMs: this.now() - started,
    });
    this.d.audit.record({
      actor: 'claude',
      action: 'autopilot.decision',
      shopId: ctx.shopId,
      conversationId: ctx.conversationId,
      details: { runId, action: decision?.action ?? null, category: decision?.category || null, outcome: result, model: modelId, servedBy: 'servedBy' in outcome ? outcome.servedBy : null },
    });
  }

  /** Carries a decision out through ReplyService. Anything uncertain becomes an escalation. */
  private act(ctx: RunContext, outcome: DecideOutcome): { result: RunOutcome; error: string | null } {
    const unsure = (reason: string, result: RunOutcome, draft: string | null = null, category = 'autopilot_unsure') => {
      const r = this.d.replies.escalate({ conversationId: ctx.conversationId, category, reason, draftReply: draft });
      if (r.status === 'paused' || r.status === 'stale' || r.status === 'held') return { result: r.status, error: null };
      if (r.status === 'invalid') return { result: 'invalid' as const, error: r.error };
      return { result, error: null };
    };
    switch (outcome.kind) {
      case 'refused':
        return unsure('refused', 'refused');
      case 'invalid':
        return { ...unsure('invalid_output', 'invalid'), error: outcome.detail };
      case 'error':
        this.cooling.set(ctx.conversationId, this.now() + COOLDOWN_MS);
        if (outcome.error === 'auth') this.disable('invalid_key');
        else if (outcome.error === 'bad_request') {
          this.alert('rejected');
          unsure('api_rejected', 'error');
        } else this.alert('unreachable');
        return { result: 'error', error: outcome.error };
      case 'decision': {
        const dec = outcome.decision;
        if (dec.action === 'reply' && dec.text.trim()) {
          const r = this.d.replies.sendReply({ conversationId: ctx.conversationId, text: dec.text, basedOnMessageId: ctx.latestMessageId, confidence: dec.confidence });
          return r.status === 'invalid' ? { result: 'invalid', error: r.error } : { result: r.status, error: null };
        }
        if (dec.action === 'no_reply' && dec.confidence === 'high') {
          const r = this.d.replies.markHandled(ctx.conversationId, dec.reason);
          return r.status === 'handled' ? { result: 'handled', error: null } : { result: 'invalid', error: r.error };
        }
        if (dec.action === 'escalate') return unsure(dec.reason || 'escalated', 'escalated', dec.text.trim() || null, dec.category || 'autopilot_unsure');
        return unsure(dec.reason || 'unsure', 'escalated');
      }
    }
  }
}

import { DutyRoster } from '../core/duty';
import { replyFixture } from '../core/replies/test-helpers';
import { Autopilot, type AutopilotDeps } from './autopilot';
import { FakeDecisionModel, type DecisionModel } from './model';
import { RunsStore } from './runs-store';

/** One fake shop on autopilot duty, enabled, with a scripted model. Call `ap.start()` yourself. */
export function autopilotFixture(opts: { now?: () => Date; model?: DecisionModel | null } = {}) {
  const f = replyFixture({ now: opts.now });
  const roster = new DutyRoster(f.settings, f.bus);
  roster.set(f.shop.id, 'autopilot');
  f.settings.set('autopilot.enabled', '1');
  const runs = new RunsStore(f.db, opts.now);
  const model = new FakeDecisionModel();
  const logs: string[] = [];
  const deps: AutopilotDeps = {
    bus: f.bus,
    settings: f.settings,
    roster,
    runs,
    replies: f.replies,
    outbox: f.outbox,
    holds: f.holds,
    inbox: f.inbox,
    orders: f.orders,
    products: f.products,
    escalations: f.escalations,
    handbooks: f.handbooks,
    shops: f.repo,
    audit: f.audit,
    model: () => (opts.model === undefined ? model : opts.model),
    log: (m) => logs.push(m),
    now: opts.now,
  };
  const ap = new Autopilot(deps);
  /** A live buyer message, as the connector host would announce it. */
  const incoming = (text: string, platformConversationId = 'c1') => {
    const r = f.buyer(text, platformConversationId);
    f.bus.emit({ type: 'inbox.updated', shopId: f.shop.id, conversationId: r.conversationId, live: true });
    return r;
  };
  return { ...f, roster, runs, model, logs, deps, ap, incoming };
}

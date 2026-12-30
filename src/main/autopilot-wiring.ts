import { Autopilot } from '../autopilot/autopilot';
import { RunsStore } from '../autopilot/runs-store';
import type { AuditLog } from '../core/audit';
import type { DutyRoster } from '../core/duty';
import type { EscalationsStore } from '../core/escalations/escalations-store';
import type { EventBus } from '../core/events';
import type { HandbookStore } from '../core/handbooks/handbook-store';
import type { InboxStore } from '../core/inbox/inbox-store';
import type { OrdersStore } from '../core/orders/orders-store';
import type { ProductsStore } from '../core/orders/products-store';
import type { Outbox } from '../core/outbox/outbox';
import type { ReplyService } from '../core/replies/reply-service';
import type { SecretStore } from '../core/secrets';
import type { Settings } from '../core/settings';
import type { Database } from '../core/store/db';
import type { ShopsRepo } from '../core/store/shops-repo';
import { AutopilotHost } from './autopilot-host';
import { registerAutopilotIpc } from './autopilot-ipc';
import type { IpcMainLike } from './ipc';

export interface AutopilotWiringDeps {
  db: Database;
  ipc: IpcMainLike;
  secrets: SecretStore;
  bus: EventBus;
  audit: AuditLog;
  roster: DutyRoster;
  replies: ReplyService;
  outbox: Pick<Outbox, 'pendingCount' | 'personSent'>;
  holds: { active(conversationId: string): boolean };
  escalations: EscalationsStore;
  inbox: InboxStore;
  orders: OrdersStore;
  products: ProductsStore;
  shops: ShopsRepo;
  handbooks: HandbookStore;
  settings: Settings;
  log: (msg: string) => void;
}

const TICK_MS = 60_000;
const KEEP_RUNS_DAYS = 90;

/** The built-in autopilot (spec §6.11): runs store, engine, key host, IPC and the 60 s sweep. */
export function wireAutopilot(d: AutopilotWiringDeps): { host: AutopilotHost; autopilot: Autopilot; start(): void; stop(): void } {
  const runs = new RunsStore(d.db);
  runs.prune(KEEP_RUNS_DAYS);
  let host: AutopilotHost | null = null;
  const autopilot = new Autopilot({ ...d, runs, model: () => host?.model() ?? null });
  host = new AutopilotHost({
    secrets: d.secrets,
    settings: d.settings,
    roster: d.roster,
    runs,
    shops: d.shops,
    bus: d.bus,
    audit: d.audit,
    autopilot: () => autopilot,
    // Test-only: e2e points the client at a fake Messages API on 127.0.0.1.
    baseURL: process.env.SHOPDESK_ANTHROPIC_BASE_URL || undefined,
  });
  registerAutopilotIpc(d.ipc, host);
  let timer: ReturnType<typeof setInterval> | null = null;
  return {
    host,
    autopilot,
    start: () => {
      autopilot.start();
      autopilot.tick();
      timer = setInterval(() => autopilot.tick(), TICK_MS);
    },
    stop: () => {
      if (timer) clearInterval(timer);
      autopilot.stop();
    },
  };
}

import { z } from 'zod';
import type { AuditLog } from '../core/audit';
import { PLATFORMS } from '../core/domain';
import type { BankStore } from '../core/finance/bank-store';
import type { SettlementsStore, StoredPayout } from '../core/finance/settlements-store';
import type { Reconcile } from '../core/reconcile/reconcile';
import { ReconcileRulesSchema, reconcileRules, saveReconcileRules } from '../core/reconcile/rules';
import type { Settings } from '../core/settings';
import type { Database } from '../core/store/db';
import { PeriodSpecSchema } from '../core/stats/period';
import { CHANNELS, type MatchResult } from '../shared/ipc';
import type { IpcMainLike } from './ipc';

export interface ReconcileIpcDeps {
  db: Database;
  reconcile: Reconcile;
  settlements: SettlementsStore;
  bank: BankStore;
  settings: Settings;
  audit: AuditLog;
}

const Id = z.string().min(1).max(200);
export const ReconcileQuerySchema = z.object({ period: PeriodSpecSchema, platform: z.enum(PLATFORMS).optional(), shopId: Id.optional() });

/** Đối soát for the app's renderer. It compares and remembers matches; it never moves money. */
export function registerReconcileIpc(ipc: IpcMainLike, d: ReconcileIpcDeps): void {
  const payout = (id: string): StoredPayout | undefined => d.settlements.payouts().find((p) => p.id === id);
  /** The change and its line in Nhật ký, or neither. */
  const together = <T>(fn: () => T): T => d.db.transaction(fn)();
  const record = (action: string, p: StoredPayout, entryId: string) => {
    const entry = d.bank.moneyIn().find((e) => e.id === entryId);
    d.audit.record({ actor: 'operator', action, shopId: p.shopId, details: { payoutRef: p.ref, payoutAmount: p.amount, bankAmount: entry?.amount, bankText: entry?.description } });
  };

  ipc.handle(CHANNELS.reconcileGet, (_e, query) => {
    const q = ReconcileQuerySchema.parse(query);
    // Files may have come in since the last look.
    d.reconcile.matchCertain();
    return d.reconcile.report(q);
  });
  ipc.handle(CHANNELS.reconcileOrder, (_e, shopId, platformOrderId) => d.reconcile.orderLines(Id.parse(shopId), Id.parse(platformOrderId)));
  ipc.handle(CHANNELS.reconcilePayout, (_e, id) => d.reconcile.payoutLines(Id.parse(id)));
  ipc.handle(CHANNELS.reconcileBankChoices, (_e, id) => d.reconcile.bankChoices(Id.parse(id)));
  ipc.handle(CHANNELS.reconcileMatch, (_e, payoutId, bankEntryId): MatchResult => {
    const [id, entryId] = [Id.parse(payoutId), Id.parse(bankEntryId)];
    return together((): MatchResult => {
      const error = d.settlements.matchByHand(id, entryId);
      if (error) return { ok: false, error };
      record('reconcile.matched', payout(id)!, entryId);
      return { ok: true };
    });
  });
  ipc.handle(CHANNELS.reconcileUndo, (_e, payoutId) => {
    const id = Id.parse(payoutId);
    together(() => {
      const entryId = d.settlements.undoMatch(id);
      if (entryId) record('reconcile.unmatched', payout(id)!, entryId);
    });
  });
  ipc.handle(CHANNELS.reconcileSetRules, (_e, value) => {
    const rules = ReconcileRulesSchema.parse(value);
    const before = reconcileRules(d.settings);
    if (rules.tolerance === before.tolerance && rules.overdueDays === before.overdueDays) return;
    together(() => {
      saveReconcileRules(d.settings, rules);
      d.audit.record({ actor: 'operator', action: 'settings.reconcile', details: { ...rules } });
    });
  });
}

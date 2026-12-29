import { z } from 'zod';
import type { Settings } from '../settings';

/** What the owner can change on Đối soát (overview-money plan, track F). */
export const ReconcileRulesSchema = z.object({
  /** Differences up to this many đồng don't count. */
  tolerance: z.number().int().min(0).max(1_000_000),
  /** An order is overdue this many days after delivery or, without that date, after the order. */
  overdueDays: z.number().int().min(1).max(90),
});
export type ReconcileRules = z.infer<typeof ReconcileRulesSchema>;
export const DEFAULT_RULES: ReconcileRules = { tolerance: 1_000, overdueDays: 14 };

const KEY = 'reconcile.rules';

export function reconcileRules(settings: Pick<Settings, 'get'>): ReconcileRules {
  const saved = settings.get(KEY);
  if (saved === null) return DEFAULT_RULES;
  try {
    return ReconcileRulesSchema.catch(DEFAULT_RULES).parse(JSON.parse(saved));
  } catch {
    return DEFAULT_RULES;
  }
}

export const saveReconcileRules = (settings: Pick<Settings, 'set'>, rules: ReconcileRules): void => settings.set(KEY, JSON.stringify(ReconcileRulesSchema.parse(rules)));

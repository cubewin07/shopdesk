import { expect, test } from 'vitest';
import { EventBus } from '../events';
import { Settings } from '../settings';
import { openDb } from '../store/db';
import { DEFAULT_RULES, reconcileRules, saveReconcileRules } from './rules';

test('1.000 ₫ and 14 days until the owner says otherwise; a broken setting falls back to them', () => {
  const settings = new Settings(openDb(':memory:'), new EventBus());
  expect(reconcileRules(settings)).toEqual({ tolerance: 1_000, overdueDays: 14 });
  saveReconcileRules(settings, { tolerance: 0, overdueDays: 21 });
  expect(reconcileRules(settings)).toEqual({ tolerance: 0, overdueDays: 21 });
  expect(() => saveReconcileRules(settings, { tolerance: -1, overdueDays: 21 })).toThrow();
  for (const bad of ['{', '{"tolerance":"x"}']) {
    settings.set('reconcile.rules', bad);
    expect(reconcileRules(settings)).toEqual(DEFAULT_RULES);
  }
});

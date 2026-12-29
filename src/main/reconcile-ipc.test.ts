import { beforeEach, expect, test } from 'vitest';
import { AuditLog } from '../core/audit';
import { EventBus } from '../core/events';
import { BankStore } from '../core/finance/bank-store';
import { SettlementsStore } from '../core/finance/settlements-store';
import { Reconcile, type ReconcileReport } from '../core/reconcile/reconcile';
import { reconcileRules } from '../core/reconcile/rules';
import { Settings } from '../core/settings';
import { openDb } from '../core/store/db';
import { ShopsRepo } from '../core/store/shops-repo';
import { CHANNELS } from '../shared/ipc';
import type { IpcMainLike } from './ipc';
import { registerReconcileIpc } from './reconcile-ipc';

let audit: AuditLog;
let bank: BankStore;
let settings: Settings;
let shop: string;
let invoke: (channel: string, ...args: unknown[]) => Promise<unknown>;
const YEAR = { period: { kind: 'custom', from: '2026-01-01', to: '2026-12-31' } };
const report = async () => (await invoke(CHANNELS.reconcileGet, YEAR)) as ReconcileReport;

beforeEach(() => {
  const db = openDb(':memory:');
  shop = new ShopsRepo(db).create({ platform: 'shopee', displayName: 'Gia Dụng Hà' }).id;
  const settlements = new SettlementsStore(db);
  bank = new BankStore(db);
  audit = new AuditLog(db);
  settings = new Settings(db, new EventBus());
  const reconcile = new Reconcile({ db, settlements, bank, rules: () => reconcileRules(settings) });
  settlements.addPayouts(shop, [{ ref: 'P1', paidAt: '2026-12-10T03:00:00.000Z', amount: 440_000 }]);
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
  registerReconcileIpc({ handle: (channel, fn) => void handlers.set(channel, fn), on: () => {} } satisfies IpcMainLike, { db, reconcile, settlements, bank, settings, audit });
  invoke = async (channel, ...args) => handlers.get(channel)!({}, ...args);
});

test('matching and undoing by hand are in Nhật ký; an automatic match is not', async () => {
  bank.add([{ bookedAt: '2026-12-11T03:00:00.000Z', amount: 440_000, description: 'SHOPEE CK', naturalKey: 'b1' }]);
  const [p] = (await report()).payouts;
  expect(p).toMatchObject({ state: 'matched', matchedBy: 'auto' });
  expect(audit.recent(10)).toEqual([]);
  await invoke(CHANNELS.reconcileUndo, p!.id);
  await invoke(CHANNELS.reconcileUndo, p!.id); // nothing left to undo
  expect((await report()).payouts[0]).toMatchObject({ state: 'choose', bank: null });
  expect(await invoke(CHANNELS.reconcileMatch, p!.id, p!.bank!.id)).toEqual({ ok: true });
  expect(await invoke(CHANNELS.reconcileMatch, p!.id, p!.bank!.id)).toEqual({ ok: false, error: 'already_matched' });
  expect(audit.recent(10).map((e) => [e.action, e.actor, e.shopId, e.details])).toEqual(
    ['reconcile.matched', 'reconcile.unmatched'].map((action) => [action, 'operator', shop, { payoutRef: 'P1', payoutAmount: 440_000, bankAmount: 440_000, bankText: 'SHOPEE CK' }]),
  );
});

test('the owner changes the rules, once in Nhật ký per change', async () => {
  const rules = { tolerance: 5_000, overdueDays: 21 };
  await invoke(CHANNELS.reconcileSetRules, rules);
  await invoke(CHANNELS.reconcileSetRules, rules);
  expect((await report()).rules).toEqual(rules);
  expect(audit.recent(10)).toMatchObject([{ action: 'settings.reconcile', details: rules }]);
});

test('what Nhật ký can’t write down does not happen', async () => {
  bank.add([{ bookedAt: '2026-12-11T03:00:00.000Z', amount: 440_000, description: 'SHOPEE CK', naturalKey: 'b1' }]);
  const [p] = (await report()).payouts;
  audit.record = () => {
    throw new Error('disk full');
  };
  await expect(invoke(CHANNELS.reconcileUndo, p!.id)).rejects.toThrow('disk full');
  expect((await report()).payouts[0]).toMatchObject({ state: 'matched', matchedBy: 'auto' });
  await expect(invoke(CHANNELS.reconcileSetRules, { tolerance: 5_000, overdueDays: 21 })).rejects.toThrow('disk full');
  expect((await report()).rules.tolerance).toBe(1_000);
});

test('refuses what the renderer should never send', async () => {
  await expect(invoke(CHANNELS.reconcileGet, { period: { kind: 'always' } })).rejects.toThrow();
  await expect(invoke(CHANNELS.reconcileGet, { ...YEAR, platform: 'ebay' })).rejects.toThrow();
  await expect(invoke(CHANNELS.reconcileMatch, '', 'x')).rejects.toThrow();
  await expect(invoke(CHANNELS.reconcileSetRules, { tolerance: 1.5, overdueDays: 0 })).rejects.toThrow();
});

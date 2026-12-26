import { beforeEach, describe, expect, test, vi } from 'vitest';
import { Autopilot } from '../autopilot/autopilot';
import type { ClaudeModel } from '../autopilot/claude-model';
import { autopilotFixture } from '../autopilot/test-helpers';
import { MemorySecretStore, secretKeys } from '../core/secrets';
import { AutopilotHost, estimateUsd } from './autopilot-host';

const KEY = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz012345';

let f: ReturnType<typeof autopilotFixture>;
let secrets: MemorySecretStore;
let verify: 'ok' | 'auth' | 'network';
let made: string[];
let host: AutopilotHost;
let ap: Autopilot;

beforeEach(() => {
  f = autopilotFixture();
  f.settings.set('autopilot.enabled', '0');
  secrets = new MemorySecretStore();
  verify = 'ok';
  made = [];
  const makeModel = (key: string): ClaudeModel => {
    made.push(key);
    return { verifyKey: vi.fn(async () => verify), decide: vi.fn() };
  };
  ap = new Autopilot({ ...f.deps, model: () => host.model() });
  host = new AutopilotHost({ secrets, settings: f.settings, roster: f.roster, runs: f.runs, shops: f.repo, bus: f.bus, audit: f.audit, autopilot: () => ap, makeModel });
});

describe('AutopilotHost', () => {
  test('setKey rejects invalid key without storing it', async () => {
    expect(await host.setKey('not-a-key')).toEqual({ ok: false, error: 'invalid_format' });
    expect(made).toEqual([]);
    verify = 'auth';
    expect(await host.setKey(KEY)).toEqual({ ok: false, error: 'invalid_key' });
    expect(secrets.get(secretKeys.anthropicApiKey)).toBeNull();
    expect(host.status().keyState).toBe('none');
    expect(host.model()).toBeNull();
  });

  test('setKey stores on ok', async () => {
    expect(await host.setKey(`  ${KEY}\n`)).toEqual({ ok: true });
    expect(secrets.get(secretKeys.anthropicApiKey)).toBe(KEY);
    expect(host.status().keyState).toBe('ok');
    expect(host.model()).not.toBeNull();
    expect(f.audit.recent(5).map((a) => a.action)).toContain('autopilot.key_set');
  });

  test('setKey stores as unverified on network', async () => {
    verify = 'network';
    expect(await host.setKey(KEY)).toEqual({ ok: true });
    expect(host.status().keyState).toBe('unverified');
    expect(host.model()).not.toBeNull();
  });

  test('setKey reports secrets_unavailable when encryption is off', async () => {
    secrets.set = () => {
      throw new Error('OS secret encryption is unavailable');
    };
    expect(await host.setKey(KEY)).toEqual({ ok: false, error: 'secrets_unavailable' });
  });

  test('an invalid_key alert marks the stored key invalid', async () => {
    await host.setKey(KEY);
    f.bus.emit({ type: 'autopilot.alert', kind: 'invalid_key' });
    expect(host.status().keyState).toBe('invalid');
    expect(host.model()).toBeNull();
  });

  test('status never contains the key', async () => {
    await host.setKey(KEY);
    expect(JSON.stringify(host.status())).not.toContain(KEY);
    expect(JSON.stringify(f.audit.recent(10))).not.toContain(KEY);
  });

  test('setEnabled without key → no_key', () => {
    expect(host.setEnabled(true)).toEqual({ ok: false, error: 'no_key' });
    expect(f.settings.get('autopilot.enabled')).toBe('0');
  });

  test('setEnabled, setModel and setDuty persist and show in status', async () => {
    await host.setKey(KEY);
    expect(host.setEnabled(true)).toEqual({ ok: true });
    host.setModel('claude-sonnet-5-6');
    host.setModel('gpt-4');
    host.setDuty(f.shop.id, 'mcp');
    expect(host.status()).toMatchObject({ enabled: true, model: 'claude-sonnet-5-6', shops: [{ id: f.shop.id, name: 'Shop Hà', platform: 'fake', mode: 'auto', holder: 'mcp' }] });
    expect(f.events.filter((e) => e.type === 'autopilot.changed').length).toBeGreaterThanOrEqual(3);
  });

  test('a Sonnet 5.5 choice saved by an older version shows as Sonnet 5.6', () => {
    f.settings.set('autopilot.model', 'claude-sonnet-5-5');
    expect(host.status().model).toBe('claude-sonnet-5-6');
  });

  test('enabling again clears the last alert', async () => {
    await host.setKey(KEY);
    host.setEnabled(true);
    f.settings.set('autopilot.dailyLimit', '1');
    f.runs.record({ shopId: f.shop.id, conversationId: 'c', trigger: 'buyer', model: 'claude-opus-5-6', servedBy: null, handbookVersion: null, input: {}, decision: null, outcome: 'sent', error: null, usage: null, latencyMs: 1 });
    ap.start();
    f.buyer('còn hàng không');
    ap.tick();
    expect(host.status().lastError).toBe('daily_limit');
    expect(host.status().enabled).toBe(false);
    f.settings.set('autopilot.dailyLimit', '10'); // the owner raises the limit (or it's a new day)
    host.setEnabled(true);
    expect(host.status().lastError).toBeNull();
    ap.stop();
  });

  test('clearKey forgets the key and disables', async () => {
    await host.setKey(KEY);
    host.setEnabled(true);
    host.clearKey();
    expect(secrets.get(secretKeys.anthropicApiKey)).toBeNull();
    expect(host.status()).toMatchObject({ keyState: 'none', enabled: false });
  });

  test('a stored key from an earlier session is used', () => {
    secrets.set(secretKeys.anthropicApiKey, KEY);
    f.settings.set('autopilot.keyState', 'ok');
    const h = new AutopilotHost({ secrets, settings: f.settings, roster: f.roster, runs: f.runs, shops: f.repo, bus: f.bus, audit: f.audit, autopilot: () => new Autopilot(f.deps), makeModel: (k) => ({ verifyKey: async () => 'ok', decide: vi.fn(), k }) as never });
    expect(h.status().keyState).toBe('ok');
    expect(h.model()).not.toBeNull();
  });

  test('today counts runs and estimates cost', () => {
    f.runs.record({ shopId: 's', conversationId: 'c', trigger: 'buyer', model: 'claude-opus-5-6', servedBy: null, handbookVersion: null, input: {}, decision: null, outcome: 'sent', error: null, usage: { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }, latencyMs: 1 });
    f.runs.record({ shopId: 's', conversationId: 'c', trigger: 'buyer', model: 'claude-opus-5-6', servedBy: null, handbookVersion: null, input: {}, decision: null, outcome: 'refused', error: null, usage: null, latencyMs: 1 });
    expect(host.status().today).toEqual({ runs: 2, sent: 1, escalated: 1, estimatedUsd: 4 });
  });
});

test('estimateUsd matches price table', () => {
  const m = (input: number, output: number, cacheRead = 0, cacheWrite = 0) => ({ input, output, cacheRead, cacheWrite });
  expect(estimateUsd({ 'claude-opus-5-6': m(1e6, 1e6, 1e6, 1e6) })).toBeCloseTo(4 + 20 + 0.2 + 5);
  expect(estimateUsd({ 'claude-sonnet-5-6': m(1e6, 1e6, 1e6, 1e6) })).toBeCloseTo(2 + 10 + 0.1 + 2.5);
  expect(estimateUsd({ 'claude-haiku-5-5': m(1e6, 1e6, 1e6, 1e6) })).toBeCloseTo(0.1 + 0.5 + 0.01 + 0.125);
  // Runs from before the 5.6 models, and refusals served by a 5.5 fallback.
  expect(estimateUsd({ 'claude-opus-5-5': m(1e6, 1e6, 1e6, 1e6) })).toBeCloseTo(4 + 20 + 0.2 + 5);
  expect(estimateUsd({ 'claude-sonnet-5-5': m(1e6, 1e6, 1e6, 1e6) })).toBeCloseTo(2 + 10 + 0.1 + 2.5);
  expect(estimateUsd({ 'unknown-model': m(1e6, 0) })).toBeCloseTo(4);
});

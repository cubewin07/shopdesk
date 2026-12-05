import type { Autopilot } from '../autopilot/autopilot';
import { SETTING } from '../autopilot/autopilot';
import { createClaudeModel, type ClaudeModel } from '../autopilot/claude-model';
import { DEFAULT_MODEL, isAutopilotModel, type DecisionModel } from '../autopilot/model';
import type { RunsStore, Usage } from '../autopilot/runs-store';
import type { AuditLog } from '../core/audit';
import type { Shop } from '../core/domain';
import type { DutyHolder, DutyRoster } from '../core/duty';
import type { EventBus } from '../core/events';
import { secretKeys, type SecretStore } from '../core/secrets';
import type { Settings } from '../core/settings';
import type { AutopilotKeyState, AutopilotStatus, SetKeyResult } from '../shared/ipc';

/** Anthropic API keys: `sk-ant-` then letters, digits, `-` and `_`. */
export const KEY_FORMAT = /^sk-ant-[A-Za-z0-9_-]{20,}$/;

const KEY_STATE = 'autopilot.keyState';

/** USD per million tokens: input, output, cache read, cache write (5-minute TTL = 1.25× input). */
const PRICES: Record<string, [number, number, number, number]> = {
  'claude-opus-5-5': [4, 20, 0.2, 5],
  'claude-sonnet-5-5': [2, 10, 0.1, 2.5],
  'claude-haiku-5-5': [0.1, 0.5, 0.01, 0.125],
};

/** An approximate cost from recorded usage; unknown models are priced as Opus (the safe side). */
export function estimateUsd(usageByModel: Record<string, Usage>): number {
  let usd = 0;
  for (const [model, u] of Object.entries(usageByModel)) {
    const [i, o, cr, cw] = PRICES[model] ?? PRICES[DEFAULT_MODEL]!;
    usd += (u.input * i + u.output * o + u.cacheRead * cr + u.cacheWrite * cw) / 1e6;
  }
  return Math.round(usd * 10_000) / 10_000;
}

export interface AutopilotHostDeps {
  secrets: SecretStore;
  settings: Settings;
  roster: DutyRoster;
  runs: RunsStore;
  shops: { list(): Shop[] };
  bus: EventBus;
  audit: AuditLog;
  autopilot: () => Autopilot;
  makeModel?: (key: string) => ClaudeModel;
  /** Test-only: a fake Messages API (SHOPDESK_ANTHROPIC_BASE_URL). */
  baseURL?: string;
  now?: () => Date;
}

/**
 * Main-process owner of the API key (spec §6.11: stored with safeStorage). The key goes in through
 * setKey and never comes back out: not in status, logs, audit or errors.
 */
export class AutopilotHost {
  private cached: { key: string; model: ClaudeModel } | null = null;

  constructor(private readonly d: AutopilotHostDeps) {
    d.bus.on('autopilot.alert', (e) => {
      if (e.kind === 'invalid_key') this.setKeyState('invalid');
    });
  }

  private makeModel(key: string): ClaudeModel {
    return this.d.makeModel ? this.d.makeModel(key) : createClaudeModel({ apiKey: key, baseURL: this.d.baseURL });
  }

  private storedKey(): string | null {
    try {
      return this.d.secrets.get(secretKeys.anthropicApiKey);
    } catch {
      return null;
    }
  }

  private keyState(): AutopilotKeyState {
    if (this.storedKey() === null) return 'none';
    const s = this.d.settings.get(KEY_STATE);
    return s === 'invalid' || s === 'unverified' ? s : 'ok';
  }

  private setKeyState(s: AutopilotKeyState): void {
    this.d.settings.set(KEY_STATE, s);
    this.changed();
  }

  private changed(): void {
    this.d.bus.emit({ type: 'autopilot.changed' });
  }

  /** The Claude client, or null while there is no usable key. */
  model(): DecisionModel | null {
    const key = this.storedKey();
    if (key === null || this.keyState() === 'invalid') return null;
    if (this.cached?.key !== key) this.cached = { key, model: this.makeModel(key) };
    return this.cached.model;
  }

  async setKey(raw: string): Promise<SetKeyResult> {
    const key = raw.trim();
    if (!KEY_FORMAT.test(key)) return { ok: false, error: 'invalid_format' };
    const model = this.makeModel(key);
    const verified = await model.verifyKey();
    if (verified === 'auth') return { ok: false, error: 'invalid_key' };
    try {
      this.d.secrets.set(secretKeys.anthropicApiKey, key);
    } catch {
      return { ok: false, error: 'secrets_unavailable' };
    }
    this.cached = { key, model };
    this.d.audit.record({ actor: 'operator', action: 'autopilot.key_set', details: { verified: verified === 'ok' } });
    this.setKeyState(verified === 'ok' ? 'ok' : 'unverified');
    return { ok: true };
  }

  clearKey(): void {
    this.d.secrets.delete(secretKeys.anthropicApiKey);
    this.cached = null;
    this.d.settings.set(SETTING.enabled, '0');
    this.d.audit.record({ actor: 'operator', action: 'autopilot.key_cleared' });
    this.setKeyState('none');
  }

  setEnabled(on: boolean): { ok: boolean; error?: 'no_key' } {
    if (on && this.model() === null) return { ok: false, error: 'no_key' };
    this.d.settings.set(SETTING.enabled, on ? '1' : '0');
    this.d.audit.record({ actor: 'operator', action: on ? 'autopilot.enabled' : 'autopilot.disabled' });
    this.changed();
    if (on) this.d.autopilot().tick();
    return { ok: true };
  }

  setModel(model: string): void {
    if (!isAutopilotModel(model)) return;
    this.d.settings.set(SETTING.model, model);
    this.d.audit.record({ actor: 'operator', action: 'autopilot.model_set', details: { model } });
    this.changed();
  }

  setDuty(shopId: string, holder: DutyHolder): void {
    this.d.roster.set(shopId, holder);
    this.d.audit.record({ actor: 'operator', action: 'autopilot.duty_set', shopId, details: { holder } });
    this.changed();
    this.d.autopilot().tick();
  }

  status(): AutopilotStatus {
    const midnight = this.d.now?.() ?? new Date();
    midnight.setHours(0, 0, 0, 0);
    const s = this.d.runs.summarySince(midnight.toISOString());
    const n = (k: keyof typeof s.byOutcome) => s.byOutcome[k] ?? 0;
    const model = this.d.settings.get(SETTING.model);
    return {
      keyState: this.keyState(),
      enabled: this.d.settings.get(SETTING.enabled) === '1',
      model: isAutopilotModel(model) ? model : DEFAULT_MODEL,
      shops: this.d.shops.list().map((x) => ({ id: x.id, name: x.displayName, platform: x.platform, mode: x.mode, holder: this.d.roster.holder(x.id) })),
      today: { runs: s.runs, sent: n('sent'), escalated: n('escalated') + n('blocked') + n('refused') + n('invalid'), estimatedUsd: estimateUsd(s.usageByModel) },
      lastError: this.d.autopilot().state().lastError,
    };
  }
}

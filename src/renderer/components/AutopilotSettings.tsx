import { useCallback, useEffect, useState } from 'react';
import type { DutyHolder } from '../../core/duty';
import type { AutopilotStatus } from '../../shared/ipc';
import { vi } from '../i18n/vi';
import { PlatformBadge } from './PlatformBadge';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { Select } from './ui/Select';
import { Switch } from './ui/Switch';
import { useToast } from './ui/Toast';

const t = vi.autopilot;
const MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'] as const;

/** Settings → Claude tự động (spec §6.11): API key (write-only), on/off, model, who's on duty per shop. */
export function AutopilotSettings() {
  const [status, setStatus] = useState<AutopilotStatus | null>(null);
  const [key, setKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmingClear, setConfirmingClear] = useState(false);
  const toast = useToast();

  const refresh = useCallback(async () => setStatus(await window.shopdesk.autopilot.status()), []);
  useEffect(() => {
    void refresh();
    return window.shopdesk.onEvent((e) => {
      if (e.type === 'autopilot.changed' || e.type === 'duty.changed' || e.type === 'shop.updated' || e.type === 'shop.added' || e.type === 'shop.removed') void refresh();
    });
  }, [refresh]);
  if (!status) return null;

  const save = async () => {
    setSaving(true);
    setNotice(null);
    const r = await window.shopdesk.autopilot.setKey(key.trim());
    setKey('');
    if (!r.ok) setNotice(t.keyErrors[r.error] ?? r.error);
    else toast.show({ tone: 'success', title: t.toasts.keySaved });
    setSaving(false);
    await refresh();
  };
  const clear = async () => {
    await window.shopdesk.autopilot.clearKey();
    toast.show({ tone: 'info', title: t.toasts.keyCleared });
    await refresh();
  };
  const toggle = async (on: boolean) => {
    await window.shopdesk.autopilot.setEnabled(on);
    toast.show({ tone: 'success', title: on ? t.toasts.on : t.toasts.off });
    await refresh();
  };
  const setModel = async (m: string) => {
    await window.shopdesk.autopilot.setModel(m);
    toast.show({ tone: 'success', title: t.toasts.model(t.models[m as (typeof MODELS)[number]] ?? m) });
    await refresh();
  };
  const setDuty = async (shopId: string, name: string, holder: DutyHolder) => {
    await window.shopdesk.autopilot.setDuty(shopId, holder);
    toast.show({ tone: 'success', title: t.toasts.duty(name, t.holders[holder]) });
    await refresh();
  };

  const usable = status.keyState === 'ok' || status.keyState === 'unverified';
  const { today } = status;
  return (
    <section className="card p-6">
      <h2 className="section-title mb-2">{t.title}</h2>
      <p className="mb-2 text-sm text-muted">{t.intro}</p>
      <p data-testid="ap-status" className={`mb-1 text-sm ${status.keyState === 'ok' ? 'text-jade-deep' : status.keyState === 'invalid' ? 'text-lacquer' : 'text-muted'}`}>
        {t.keyState[status.keyState]}
      </p>
      {status.lastError && (
        <p data-testid="ap-error" className="mb-1 text-sm text-lacquer">
          {t.errors[status.lastError] ?? status.lastError}
        </p>
      )}
      <p className="mb-2 text-xs text-muted">{t.keyHelp}</p>
      <div className="mb-3 flex flex-wrap gap-2">
        <label className="sr-only" htmlFor="ap-key">
          {t.keyLabel}
        </label>
        <input
          id="ap-key"
          data-testid="ap-key"
          type="password"
          autoComplete="off"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder={t.keyPlaceholder}
          className="field w-96 max-w-full"
        />
        <button data-testid="ap-save" disabled={!key.trim() || saving} onClick={() => void save()} className="btn-primary">
          {saving ? t.saving : t.save}
        </button>
        {status.keyState !== 'none' && (
          <button data-testid="ap-clear" onClick={() => setConfirmingClear(true)} className="btn-secondary text-lacquer">
            {t.clear}
          </button>
        )}
      </div>
      {notice && (
        <p data-testid="ap-notice" className="mb-2 text-sm text-lacquer">
          {notice}
        </p>
      )}
      <div className="mb-4">
        <Switch testId="ap-enabled" checked={status.enabled} disabled={!usable} onChange={(on) => void toggle(on)} label={t.enabled} />
      </div>
      <div className="mb-1 flex items-center gap-2 text-sm">
        <label htmlFor="ap-model">{t.model}</label>
        <Select id="ap-model" data-testid="ap-model" value={status.model} onChange={(e) => void setModel(e.target.value)}>
          {MODELS.map((m) => (
            <option key={m} value={m}>
              {t.models[m]}
            </option>
          ))}
        </Select>
      </div>
      {status.model !== 'claude-opus-5-5' && (
        <p data-testid="ap-model-note" className="mb-3 text-xs text-turmeric">
          {t.modelNote}
        </p>
      )}
      <h3 className="mt-3 mb-1 text-sm font-semibold">{t.duty}</h3>
      <table className="mb-3 w-full text-sm">
        <tbody>
          {status.shops.map((s) => (
            <tr key={s.id} className="border-b border-line-soft">
              <td className="py-1">
                <span className="flex items-center gap-2">
                  <PlatformBadge platform={s.platform} size="sm" />
                  {s.name}
                </span>
              </td>
              <td className="py-1 text-right">
                <label className="sr-only" htmlFor={`ap-duty-${s.id}`}>
                  {t.duty}
                </label>
                <Select id={`ap-duty-${s.id}`} data-testid={`ap-duty-${s.id}`} value={s.holder} onChange={(e) => void setDuty(s.id, s.name, e.target.value as DutyHolder)}>
                  {(['mcp', 'autopilot'] as const).map((h) => (
                    <option key={h} value={h}>
                      {t.holders[h]}
                    </option>
                  ))}
                </Select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p data-testid="ap-today" className="text-sm text-muted">
        {t.today(today.runs, today.sent, today.escalated, today.estimatedUsd.toFixed(2))}
      </p>
      <ConfirmDialog
        open={confirmingClear}
        tone="danger"
        title={t.clear}
        body={t.clearConfirm}
        confirmLabel={t.clear}
        cancelLabel={vi.approvals.cancel}
        confirmTestId="ap-clear-confirm"
        onConfirm={clear}
        onClose={() => setConfirmingClear(false)}
      />
    </section>
  );
}

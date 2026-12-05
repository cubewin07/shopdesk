import { useCallback, useEffect, useState } from 'react';
import type { DutyHolder } from '../../core/duty';
import type { AutopilotStatus } from '../../shared/ipc';
import { vi } from '../i18n/vi';

const t = vi.autopilot;
const MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'] as const;

/** Settings → Claude tự động (spec §6.11): API key (write-only), on/off, model, who's on duty per shop. */
export function AutopilotSettings() {
  const [status, setStatus] = useState<AutopilotStatus | null>(null);
  const [key, setKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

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
    setSaving(false);
    await refresh();
  };
  const clear = async () => {
    if (!window.confirm(t.clearConfirm)) return;
    await window.shopdesk.autopilot.clearKey();
    await refresh();
  };
  const toggle = async () => {
    await window.shopdesk.autopilot.setEnabled(!status.enabled);
    await refresh();
  };
  const setModel = async (m: string) => {
    await window.shopdesk.autopilot.setModel(m);
    await refresh();
  };
  const setDuty = async (shopId: string, holder: DutyHolder) => {
    await window.shopdesk.autopilot.setDuty(shopId, holder);
    await refresh();
  };

  const usable = status.keyState === 'ok' || status.keyState === 'unverified';
  const { today } = status;
  return (
    <section className="mt-8 max-w-3xl">
      <h2 className="mb-2 text-base font-semibold">{t.title}</h2>
      <p className="mb-2 text-sm text-gray-600">{t.intro}</p>
      <p data-testid="ap-status" className={`mb-1 text-sm ${status.keyState === 'ok' ? 'text-green-700' : status.keyState === 'invalid' ? 'text-red-700' : 'text-gray-600'}`}>
        {t.keyState[status.keyState]}
      </p>
      {status.lastError && (
        <p data-testid="ap-error" className="mb-1 text-sm text-red-700">
          {t.errors[status.lastError] ?? status.lastError}
        </p>
      )}
      <p className="mb-2 text-xs text-gray-500">{t.keyHelp}</p>
      <div className="mb-3 flex gap-2 text-sm">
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
          className="w-96 rounded border border-gray-300 px-2 py-1"
        />
        <button data-testid="ap-save" disabled={!key.trim() || saving} onClick={() => void save()} className="rounded bg-orange-600 px-3 py-1 font-semibold text-white disabled:opacity-50">
          {saving ? t.saving : t.save}
        </button>
        {status.keyState !== 'none' && (
          <button data-testid="ap-clear" onClick={() => void clear()} className="rounded border border-red-300 px-3 py-1 text-red-700 hover:bg-red-50">
            {t.clear}
          </button>
        )}
      </div>
      {notice && (
        <p data-testid="ap-notice" className="mb-2 text-sm text-red-700">
          {notice}
        </p>
      )}
      <label className="mb-3 flex items-center gap-2 text-sm">
        <input data-testid="ap-enabled" type="checkbox" checked={status.enabled} disabled={!usable} onChange={() => void toggle()} />
        {t.enabled}
      </label>
      <div className="mb-1 flex items-center gap-2 text-sm">
        <label htmlFor="ap-model">{t.model}</label>
        <select id="ap-model" data-testid="ap-model" className="rounded border border-gray-300 px-2 py-1" value={status.model} onChange={(e) => void setModel(e.target.value)}>
          {MODELS.map((m) => (
            <option key={m} value={m}>
              {t.models[m]}
            </option>
          ))}
        </select>
      </div>
      {status.model !== 'claude-opus-5-5' && (
        <p data-testid="ap-model-note" className="mb-3 text-xs text-amber-700">
          {t.modelNote}
        </p>
      )}
      <h3 className="mt-3 mb-1 text-sm font-semibold">{t.duty}</h3>
      <table className="mb-3 w-full text-sm">
        <tbody>
          {status.shops.map((s) => (
            <tr key={s.id} className="border-b border-gray-100">
              <td className="py-1">
                {vi.platformBadge[s.platform]} {s.name}
              </td>
              <td className="py-1 text-right">
                <label className="sr-only" htmlFor={`ap-duty-${s.id}`}>
                  {t.duty}
                </label>
                <select id={`ap-duty-${s.id}`} data-testid={`ap-duty-${s.id}`} className="rounded border border-gray-300 px-2 py-1" value={s.holder} onChange={(e) => void setDuty(s.id, e.target.value as DutyHolder)}>
                  {(['mcp', 'autopilot'] as const).map((h) => (
                    <option key={h} value={h}>
                      {t.holders[h]}
                    </option>
                  ))}
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p data-testid="ap-today" className="text-sm text-gray-600">
        {t.today(today.runs, today.sent, today.escalated, today.estimatedUsd.toFixed(2))}
      </p>
    </section>
  );
}

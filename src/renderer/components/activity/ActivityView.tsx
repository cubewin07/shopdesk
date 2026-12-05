import { useCallback, useEffect, useState } from 'react';
import type { Shop } from '../../../core/domain';
import type { AuditEntry } from '../../../shared/ipc';
import { vi } from '../../i18n/vi';
import { formatDateTime } from '../orders/format';

const t = vi.activity;
const MAX_DETAIL = 80;

/** Short, single-line details; long values (e.g. message text) are cut to 80 characters. */
function shortDetails(details: unknown): string {
  if (details === null || details === undefined) return '';
  const text = typeof details === 'object' ? Object.entries(details as Record<string, unknown>).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join(' · ') : String(details);
  return text.length > MAX_DETAIL ? `${text.slice(0, MAX_DETAIL - 1)}…` : text;
}

/** Nhật ký: the audit log, newest first (spec §6.8). */
export function ActivityView({ shops }: { shops: Shop[] }) {
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const refresh = useCallback(async () => setEntries(await window.shopdesk.audit.recent(200)), []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  const shopName = (id: string | null) => (id ? (shops.find((s) => s.id === id)?.displayName ?? '') : '');

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 px-8 pt-7 pb-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-display text-3xl font-bold tracking-tight">{vi.tabs.activity}</h1>
        <button onClick={() => void refresh()} className="btn-secondary">
          {t.refresh}
        </button>
      </div>
      {entries.length === 0 ? (
        <p className="p-10 text-center font-display text-xl font-bold text-quiet">{t.empty}</p>
      ) : (
        <div className="card min-h-0 overflow-y-auto">
          <table className="w-full text-left text-[14.5px]">
            <thead className="sticky top-0 bg-sheet text-[12.5px] text-muted">
              <tr>
                <th className="border-b border-line px-3.5 py-3 font-bold">{t.columns.time}</th>
                <th className="border-b border-line px-3.5 py-3 font-bold">{t.columns.actor}</th>
                <th className="border-b border-line px-3.5 py-3 font-bold">{t.columns.action}</th>
                <th className="border-b border-line px-3.5 py-3 font-bold">{t.columns.shop}</th>
                <th className="border-b border-line px-3.5 py-3 font-bold">{t.columns.details}</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id} data-testid={`audit-${e.id}`} className="border-t border-line-soft">
                  <td className="px-3.5 py-2.5 font-mono text-[13px] whitespace-nowrap text-muted">{formatDateTime(e.ts)}</td>
                  <td className="px-3.5 py-2.5"><span className="pill bg-line-soft text-ink-soft">{t.actors[e.actor]}</span></td>
                  <td className="px-3.5 py-2.5">{t.actions[e.action] ?? e.action}</td>
                  <td className="px-3.5 py-2.5">{shopName(e.shopId)}</td>
                  <td className="px-3.5 py-2.5 text-muted">{shortDetails(e.details)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

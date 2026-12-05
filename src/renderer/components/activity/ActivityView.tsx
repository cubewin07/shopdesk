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
    <div className="flex h-full min-h-0 flex-col p-4">
      <div className="mb-2 flex justify-end">
        <button onClick={() => void refresh()} className="rounded border border-gray-300 px-3 py-1 text-sm hover:bg-gray-50">
          {t.refresh}
        </button>
      </div>
      {entries.length === 0 ? (
        <p className="p-8 text-center text-sm text-gray-500">{t.empty}</p>
      ) : (
        <div className="min-h-0 overflow-y-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-white text-xs text-gray-500">
              <tr>
                <th className="py-1 pr-3">{t.columns.time}</th>
                <th className="py-1 pr-3">{t.columns.actor}</th>
                <th className="py-1 pr-3">{t.columns.action}</th>
                <th className="py-1 pr-3">{t.columns.shop}</th>
                <th className="py-1">{t.columns.details}</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id} data-testid={`audit-${e.id}`} className="border-t border-gray-100">
                  <td className="py-1.5 pr-3 whitespace-nowrap text-gray-500">{formatDateTime(e.ts)}</td>
                  <td className="py-1.5 pr-3">{t.actors[e.actor]}</td>
                  <td className="py-1.5 pr-3">{t.actions[e.action] ?? e.action}</td>
                  <td className="py-1.5 pr-3">{shopName(e.shopId)}</td>
                  <td className="py-1.5 text-gray-600">{shortDetails(e.details)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

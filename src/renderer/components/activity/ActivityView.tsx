import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Shop } from '../../../core/domain';
import type { AuditEntry } from '../../../shared/ipc';
import { vi } from '../../i18n/vi';
import { dayKey, dayLabel } from '../inbox/time';
import { formatDateTime } from '../orders/format';
import { ACTIVITY_KINDS, activityKind, shortDetails, type ActivityKind } from './activity-kind';
import { EmptyState } from '../ui/EmptyState';

const t = vi.activity;
type Filter = 'all' | ActivityKind;

const KIND_STYLE: Record<ActivityKind, { tone: string; path: string }> = {
  // paper plane, flag, warning triangle, coin, sliders, dot
  sent: { tone: 'bg-jade-tint text-jade-deep', path: 'M3 11.5 21 3l-8.5 18-2-7.5L3 11.5Z' },
  escalated: { tone: 'bg-lacquer-tint text-lacquer', path: 'M5 21V4m0 0h11l-2 4 2 4H5' },
  problem: { tone: 'bg-turmeric-tint text-turmeric', path: 'M12 4 2.5 20h19L12 4Zm0 6v4m0 3v.01' },
  money: { tone: 'bg-cobalt-tint text-cobalt', path: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm3 5.5c-.7-.9-1.7-1.3-3-1.3-1.8 0-3 .9-3 2.3 0 3.2 6 1.6 6 4.9 0 1.4-1.2 2.4-3 2.4-1.4 0-2.5-.5-3.2-1.5M12 5.5v13' },
  settings: { tone: 'bg-line-soft text-ink-soft', path: 'M4 7h10m4 0h2M4 17h4m4 0h8M14 5v4M8 15v4' },
  other: { tone: 'bg-line-soft text-muted', path: 'M12 12h.01' },
};

function KindIcon({ kind }: { kind: ActivityKind }) {
  const { tone, path } = KIND_STYLE[kind];
  return (
    <span aria-hidden="true" className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${tone}`}>
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d={path} />
      </svg>
    </span>
  );
}

const timeOfDay = (iso: string) => new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });

/** Nhật ký: the audit log, newest first, grouped by day and filterable by kind (spec §6.8). */
export function ActivityView({ shops }: { shops: Shop[] }) {
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const refresh = useCallback(async () => setEntries(await window.shopdesk.audit.recent(200)), []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  const shopName = (id: string | null) => (id ? (shops.find((s) => s.id === id)?.displayName ?? '') : '');

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: 0, sent: 0, escalated: 0, problem: 0, money: 0, settings: 0, other: 0 };
    for (const e of entries ?? []) {
      c.all++;
      c[activityKind(e.action)]++;
    }
    return c;
  }, [entries]);

  const days = useMemo(() => {
    const groups: { key: string; label: string; items: AuditEntry[] }[] = [];
    for (const e of entries ?? []) {
      if (filter !== 'all' && activityKind(e.action) !== filter) continue;
      const key = dayKey(e.ts);
      const last = groups.at(-1);
      if (last?.key === key) last.items.push(e);
      else groups.push({ key, label: dayLabel(e.ts), items: [e] });
    }
    return groups;
  }, [entries, filter]);

  const filters: Filter[] = ['all', ...ACTIVITY_KINDS];

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 px-8 pt-7 pb-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="page-title">{vi.tabs.activity}</h1>
          <p className="text-muted">{t.subtitle}</p>
        </div>
        <button onClick={() => void refresh()} className="btn-secondary">
          {t.refresh}
        </button>
      </div>

      <div role="group" aria-label={t.filterLabel} className="flex flex-wrap gap-2">
        {filters.map((f) => (
          <button
            key={f}
            type="button"
            data-testid={`activity-filter-${f}`}
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold transition-colors duration-[var(--dur-fast)] ${
              filter === f ? 'border-cobalt bg-cobalt text-white' : 'border-line bg-sheet text-ink hover:border-control'
            }`}
          >
            {t.filters[f]}
            <span className={`text-[11.5px] ${filter === f ? 'text-paper/70' : 'text-muted'}`}>{counts[f]}</span>
          </button>
        ))}
      </div>

      {entries === null ? (
        <div aria-busy="true" className="card flex flex-col gap-3 p-5">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-10 animate-pulse rounded-lg bg-line-soft motion-reduce:animate-none" />
          ))}
        </div>
      ) : days.length === 0 ? (
        <EmptyState title={t.empty} hint={t.emptyHint} />
      ) : (
        <div className="card min-h-0 overflow-y-auto">
          {days.map((day) => (
            <section key={day.key}>
              <h2 className="sticky top-0 z-10 border-b border-line-soft bg-sheet/95 px-5 py-2 text-[12.5px] font-bold text-muted backdrop-blur-sm">{day.label}</h2>
              <ul>
                {day.items.map((e) => {
                  const kind = activityKind(e.action);
                  const shop = shopName(e.shopId);
                  const details = shortDetails(e.details, shop);
                  return (
                    <li key={e.id} data-testid={`audit-${e.id}`} className="flex items-center gap-3.5 border-b border-line-soft px-5 py-3 last:border-b-0">
                      <KindIcon kind={kind} />
                      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="font-semibold [overflow-wrap:anywhere]">{t.actions[e.action] ?? e.action}</span>
                        <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-[13px] text-muted">
                          <span className="pill bg-line-soft text-ink-soft">{t.actors[e.actor]}</span>
                          <span className="min-w-0 truncate">{[shop, details].filter(Boolean).join(' · ')}</span>
                        </span>
                      </div>
                      <time dateTime={e.ts} title={formatDateTime(e.ts)} className="shrink-0 text-[13px] text-muted tabular-nums">
                        {timeOfDay(e.ts)}
                      </time>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

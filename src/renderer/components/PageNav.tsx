import { useEffect, useRef, useState } from 'react';
import { vi } from '../i18n/vi';
import { Kbd } from './ui/Kbd';

export type TabId = keyof typeof vi.tabs;
/** Every day: what the owner opens many times. */
export const MAIN_TABS: readonly TabId[] = ['overview', 'inbox', 'approvals', 'orders'];
/** Now and then: how Claude did, what it knows, and settings. */
export const MORE_TABS: readonly TabId[] = ['history', 'handbooks', 'activity', 'settings'];
/** In ⌘1–⌘8 order. */
export const TAB_IDS: readonly TabId[] = [...MAIN_TABS, ...MORE_TABS];

const ICONS: Record<TabId, string> = {
  overview: 'M4 20V11M10 20V4M16 20v-6M22 20H2',
  inbox: 'M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-5A8 8 0 1 1 21 12z',
  approvals: 'M9 11.5l2.3 2.3L16 9M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z',
  orders: 'M12 3l8 4.4v9.2L12 21l-8-4.4V7.4L12 3zM4 7.4l8 4.5 8-4.5M12 11.9V21',
  history: 'M12 7.5V12l3 2M3.5 12a8.5 8.5 0 1 0 2.6-6.1M3.5 4v4h4',
  handbooks: 'M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5zM5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3',
  activity: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM9 19.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
};

/** Approvals wait for the owner, so their count is lacquer; other counts are quiet. */
const URGENT: ReadonlySet<TabId> = new Set(['approvals']);

/** A group of pages in the rail. The open page's row runs into the content area, like an open shop's. */
export function PageNav({ label, tabs, active, onSelect, badges = {}, compact = false }: { label: string; tabs: readonly TabId[]; active: TabId | null; onSelect: (t: TabId) => void; badges?: Partial<Record<TabId, number>>; compact?: boolean }) {
  const approvals = badges.approvals ?? 0;
  const before = useRef(approvals);
  const [pulse, setPulse] = useState({ seq: 0, active: false });
  useEffect(() => {
    if (approvals > before.current) setPulse((s) => ({ seq: s.seq + 1, active: true }));
    else if (approvals < before.current) setPulse((s) => ({ ...s, active: false }));
    before.current = approvals;
  }, [approvals]);

  return (
    <nav aria-label={label}>
      <ul className="flex flex-col gap-0.5">
        {tabs.map((id) => {
          const on = active === id;
          const count = badges[id] ?? 0;
          const pulsing = id === 'approvals' && pulse.active;
          return (
            <li key={id}>
              <button
                type="button"
                data-testid={`tab-${id}`}
                onClick={() => onSelect(id)}
                aria-current={on ? 'page' : undefined}
                aria-keyshortcuts={`Meta+${TAB_IDS.indexOf(id) + 1}`}
                className={`group relative flex w-full items-center gap-3 rounded-l-[10px] pr-3.5 pl-3 text-left transition-colors duration-[var(--dur-fast)] ${compact ? 'min-h-9 text-[13.5px]' : 'min-h-10 text-[14.5px]'} ${
                  on ? 'bg-paper font-bold text-ink' : `font-medium hover:bg-ink-soft hover:text-paper ${compact ? 'text-rail-muted' : 'text-rail-text'}`
                }`}
              >
                <svg aria-hidden="true" width={compact ? 16 : 18} height={compact ? 16 : 18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
                  <path d={ICONS[id]} />
                </svg>
                <span className="min-w-0 flex-1 truncate">{vi.tabs[id]}</span>
                {!on && (
                  <span aria-hidden="true" className="hidden group-hover:flex group-focus-visible:flex">
                    <Kbd dark>{`⌘${TAB_IDS.indexOf(id) + 1}`}</Kbd>
                  </span>
                )}
                {count > 0 && (
                  <span
                    key={id === 'approvals' ? pulse.seq : undefined}
                    data-testid={`${id}-badge`}
                    data-pulsing={pulsing ? 'true' : undefined}
                    className={`flex h-[22px] min-w-[22px] items-center justify-center rounded-full px-[7px] text-xs font-bold ${
                      URGENT.has(id) ? 'bg-lacquer text-white' : on ? 'bg-ink text-paper' : 'bg-paper text-ink'
                    } ${pulsing ? 'animate-[badge-pulse_420ms_var(--ease-out)_1]' : ''}`}
                  >
                    {count}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

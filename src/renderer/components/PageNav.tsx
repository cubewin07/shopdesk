import { useEffect, useRef, useState } from 'react';
import { vi } from '../i18n/vi';
import { RAIL_LIST, RAIL_ROW, RailIcon, railRowTone } from './rail-row';
import { Kbd } from './ui/Kbd';

export type TabId = keyof typeof vi.tabs;
/** Every day: what the owner opens many times. */
export const MAIN_TABS: readonly TabId[] = ['overview', 'inbox', 'approvals', 'orders', 'reviews', 'money'];
/** Now and then: folded away under "Mục khác". */
export const MORE_TABS: readonly TabId[] = ['history', 'handbooks', 'activity'];
export const SETTINGS_TABS: readonly TabId[] = ['settings'];
/** In ⌘1–⌘9, ⌘0 order. Đánh giá and Thu chi came later, so they have the last ones: the others keep the keys the owner knows. */
const LATER: readonly TabId[] = ['reviews', 'money'];
export const TAB_IDS: readonly TabId[] = [...[...MAIN_TABS, ...MORE_TABS, ...SETTINGS_TABS].filter((t) => !LATER.includes(t)), ...LATER];
/** The digit that opens a page with ⌘. */
export const tabKey = (id: TabId): string => String((TAB_IDS.indexOf(id) + 1) % 10);

const ICONS: Record<TabId, string> = {
  overview: 'M4 20V11M10 20V4M16 20v-6M22 20H2',
  inbox: 'M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-5A8 8 0 1 1 21 12z',
  approvals: 'M9 11.5l2.3 2.3L16 9M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z',
  orders: 'M12 3l8 4.4v9.2L12 21l-8-4.4V7.4L12 3zM4 7.4l8 4.5 8-4.5M12 11.9V21',
  reviews: 'M12 3.4l2.7 5.4 6 .9-4.3 4.2 1 5.9L12 17l-5.4 2.8 1-5.9L3.3 9.7l6-.9z',
  money: 'M4 7.5A1.5 1.5 0 0 1 5.5 6H18v3M4 7.5V18a1.5 1.5 0 0 0 1.5 1.5H20V9H5.5A1.5 1.5 0 0 1 4 7.5zM16.5 14.2h.01',
  history: 'M12 7.5V12l3 2M3.5 12a8.5 8.5 0 1 0 2.6-6.1M3.5 4v4h4',
  handbooks: 'M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5zM5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3',
  activity: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM9 19.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
};

/** Drafts to approve and unanswered 1–3★ ratings wait for the owner, so their count is lacquer; other counts are quiet. */
const URGENT: ReadonlySet<TabId> = new Set(['approvals', 'reviews']);

/** A group of pages in the rail. The open one gets the tray's own rim. */
export function PageNav({ label, tabs, active, onSelect, badges = {} }: { label: string; tabs: readonly TabId[]; active: TabId | null; onSelect: (t: TabId) => void; badges?: Partial<Record<TabId, number>> }) {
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
      <ul className={RAIL_LIST}>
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
                aria-keyshortcuts={`Meta+${tabKey(id)}`}
                className={`${RAIL_ROW} ${railRowTone(on)}`}
              >
                <RailIcon path={ICONS[id]} />
                <span className="min-w-0 flex-1 truncate">{vi.tabs[id]}</span>
                {!on && (
                  <span aria-hidden="true" className="hidden group-hover:flex group-focus-visible:flex">
                    <Kbd>{`⌘${tabKey(id)}`}</Kbd>
                  </span>
                )}
                {count > 0 && (
                  <span
                    key={id === 'approvals' ? pulse.seq : undefined}
                    data-testid={`${id}-badge`}
                    data-pulsing={pulsing ? 'true' : undefined}
                    className={`flex h-[22px] min-w-[22px] items-center justify-center rounded-full px-[7px] text-xs font-bold ${
                      URGENT.has(id) ? 'bg-lacquer text-white' : on ? 'bg-cobalt text-white' : 'bg-sheet text-cobalt'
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

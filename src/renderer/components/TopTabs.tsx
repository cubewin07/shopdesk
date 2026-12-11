import { useEffect, useRef, useState } from 'react';
import { vi } from '../i18n/vi';
import { PauseToggle } from './PauseToggle';
import { Tooltip } from './ui/Tooltip';

export type TabId = keyof typeof vi.tabs;
export const TAB_IDS: TabId[] = ['inbox', 'orders', 'approvals', 'history', 'handbooks', 'activity', 'settings'];

export function TopTabs({
  active,
  onSelect,
  badges = {},
}: {
  active: TabId | null;
  onSelect: (t: TabId) => void;
  badges?: Partial<Record<TabId, number>>;
}) {
  const approvalsCount = badges.approvals ?? 0;
  const prevApprovalsRef = useRef(approvalsCount);
  const [pulse, setPulse] = useState({ seq: 0, active: false });

  useEffect(() => {
    if (approvalsCount > prevApprovalsRef.current) {
      setPulse((s) => ({ seq: s.seq + 1, active: true }));
    } else if (approvalsCount < prevApprovalsRef.current) {
      setPulse((s) => ({ ...s, active: false }));
    }
    prevApprovalsRef.current = approvalsCount;
  }, [approvalsCount]);

  return (
    <div className="flex min-h-[58px] shrink-0 flex-wrap items-stretch gap-x-5 border-b border-line bg-paper px-5">
      <nav aria-label={vi.tabsLabel} className="flex flex-wrap items-stretch gap-1">
        {TAB_IDS.map((id, idx) => {
          const on = active === id;
          const isPulsing = id === 'approvals' && pulse.active;
          return (
            <Tooltip key={id} side="bottom" className="flex items-stretch" content={vi.tabs[id]} shortcut={`⌘${idx + 1}`}>
              <button
                type="button"
                data-testid={`tab-${id}`}
                onClick={() => onSelect(id)}
                aria-current={on ? 'page' : undefined}
                className={`flex items-center gap-2 px-3 text-[15px] transition-colors duration-[var(--dur-fast)] ${
                  on ? 'font-bold text-ink shadow-[inset_0_-3px_0_var(--color-ink)]' : 'font-medium text-muted hover:text-ink'
                }`}
              >
                {vi.tabs[id]}
                {(badges[id] ?? 0) > 0 && (
                  <span
                    key={id === 'approvals' ? pulse.seq : undefined}
                    data-testid={`${id}-badge`}
                    data-pulsing={isPulsing ? 'true' : undefined}
                    className={`flex h-[22px] min-w-[22px] items-center justify-center rounded-full bg-lacquer px-[7px] text-xs font-bold text-white ${
                      isPulsing ? 'animate-[badge-pulse_420ms_var(--ease-out)_1]' : ''
                    }`}
                  >
                    {badges[id]}
                  </span>
                )}
              </button>
            </Tooltip>
          );
        })}
      </nav>
      <PauseToggle />
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { vi } from '../i18n/vi';
import { PauseToggle } from './PauseToggle';
import { Kbd } from './ui/Kbd';
import { Tooltip } from './ui/Tooltip';

export type TabId = keyof typeof vi.tabs;
export const TAB_IDS: TabId[] = ['inbox', 'orders', 'approvals', 'history', 'handbooks', 'activity', 'settings'];

export function TopTabs({
  active,
  onSelect,
  badges = {},
  onOpenPalette,
}: {
  active: TabId | null;
  onSelect: (t: TabId) => void;
  badges?: Partial<Record<TabId, number>>;
  onOpenPalette?: () => void;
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
    <div className="flex h-[58px] shrink-0 items-stretch gap-x-5 border-b border-line bg-paper px-5 max-xl:gap-x-3 max-xl:px-3">
      <nav aria-label={vi.tabsLabel} className="flex items-stretch gap-1 max-xl:gap-0">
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
                className={`flex items-center gap-2 px-3 text-[15px] whitespace-nowrap transition-colors max-xl:px-2 max-xl:text-sm duration-[var(--dur-fast)] ${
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
      <div className="ml-auto flex items-center gap-2.5">
        {onOpenPalette && (
          <button
            type="button"
            data-testid="open-command-palette"
            onClick={onOpenPalette}
            aria-label={vi.palette.trigger}
            className="inline-flex h-9 min-w-9 items-center justify-center gap-2 rounded-[9px] border border-line bg-sheet px-2.5 text-[13px] font-medium text-muted transition-colors duration-[var(--dur-fast)] hover:border-control hover:text-ink"
          >
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <span className="max-xl:hidden">{vi.palette.trigger}</span>
            <span className="flex max-xl:hidden">
              <Kbd>⌘K</Kbd>
            </span>
          </button>
        )}
        <PauseToggle />
      </div>
    </div>
  );
}

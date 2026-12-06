import { vi } from '../i18n/vi';
import { PauseToggle } from './PauseToggle';

export type TabId = keyof typeof vi.tabs;
export const TAB_IDS: TabId[] = ['inbox', 'orders', 'approvals', 'history', 'handbooks', 'activity', 'settings'];

export function TopTabs({ active, onSelect, badges = {} }: { active: TabId | null; onSelect: (t: TabId) => void; badges?: Partial<Record<TabId, number>> }) {
  return (
    <div className="flex min-h-[58px] shrink-0 flex-wrap items-stretch gap-x-5 border-b border-line bg-paper px-5">
      <nav aria-label={vi.tabsLabel} className="flex flex-wrap items-stretch gap-1">
        {TAB_IDS.map((id) => {
          const on = active === id;
          return (
            <button
              key={id}
              data-testid={`tab-${id}`}
              onClick={() => onSelect(id)}
              aria-current={on ? 'page' : undefined}
              className={`flex items-center gap-2 px-3 text-[15px] transition-colors ${on ? 'font-bold text-ink shadow-[inset_0_-3px_0_var(--color-ink)]' : 'font-medium text-muted hover:text-ink'}`}
            >
              {vi.tabs[id]}
              {(badges[id] ?? 0) > 0 && (
                <span data-testid={`${id}-badge`} className="flex h-[22px] min-w-[22px] items-center justify-center rounded-full bg-lacquer px-[7px] text-xs font-bold text-white">
                  {badges[id]}
                </span>
              )}
            </button>
          );
        })}
      </nav>
      <PauseToggle />
    </div>
  );
}

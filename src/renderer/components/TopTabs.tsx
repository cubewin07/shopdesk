import { vi } from '../i18n/vi';
import { PauseToggle } from './PauseToggle';

export type TabId = keyof typeof vi.tabs;
export const TAB_IDS: TabId[] = ['inbox', 'orders', 'approvals', 'history', 'handbooks', 'activity', 'settings'];

export function TopTabs({ active, onSelect, badges = {} }: { active: TabId | null; onSelect: (t: TabId) => void; badges?: Partial<Record<TabId, number>> }) {
  return (
    <div className="flex h-12 shrink-0 items-end gap-1 border-b border-gray-200 px-3">
      {TAB_IDS.map((id) => (
        <button
          key={id}
          data-testid={`tab-${id}`}
          onClick={() => onSelect(id)}
          className={`rounded-t px-3 py-2 text-sm ${active === id ? 'border border-b-white border-gray-200 bg-white font-semibold' : 'text-gray-600 hover:text-gray-900'}`}
        >
          {vi.tabs[id]}
          {(badges[id] ?? 0) > 0 && (
            <span data-testid={`${id}-badge`} className="ml-1.5 rounded-full bg-red-600 px-1.5 py-0.5 text-xs font-semibold text-white">
              {badges[id]}
            </span>
          )}
        </button>
      ))}
      <PauseToggle />
    </div>
  );
}

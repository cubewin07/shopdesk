import { vi } from '../i18n/vi';

export type TabId = keyof typeof vi.tabs;
export const TAB_IDS: TabId[] = ['inbox', 'orders', 'approvals', 'handbooks', 'activity', 'settings'];

export function TopTabs({ active, onSelect }: { active: TabId | null; onSelect: (t: TabId) => void }) {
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
        </button>
      ))}
    </div>
  );
}

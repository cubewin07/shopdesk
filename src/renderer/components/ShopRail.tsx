import type { Shop } from '../../core/domain';
import { vi } from '../i18n/vi';

interface Props {
  shops: Shop[];
  activeShopId: string | null;
  onSelect: (id: string) => void;
  onAdd: () => void;
}

export function ShopRail({ shops, activeShopId, onSelect, onAdd }: Props) {
  return (
    <nav data-testid="shop-rail" className="flex w-56 shrink-0 flex-col border-r border-gray-200 bg-gray-50">
      <div className="px-4 py-3 text-base font-bold text-orange-600">{vi.appName}</div>
      <ul className="flex-1 overflow-y-auto">
        {shops.map((s) => {
          const warn = s.status === 'needs_login' || s.status === 'degraded';
          return (
            <li key={s.id}>
              <button
                data-testid={`shop-item-${s.displayName}`}
                onClick={() => onSelect(s.id)}
                title={`${vi.platform[s.platform]} · ${vi.status[s.status]}`}
                className={`flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-gray-100 ${activeShopId === s.id ? 'bg-white font-semibold' : ''}`}
              >
                <span className="h-6 w-1 rounded" style={{ background: s.color }} />
                <span>{vi.platformBadge[s.platform]}</span>
                <span className="flex-1 truncate">{s.displayName}</span>
                {warn && <span aria-label={vi.status[s.status]}>⚠</span>}
                <span className="text-[10px] text-gray-500">{vi.mode[s.mode]}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <button data-testid="add-shop" onClick={onAdd} className="m-3 rounded border border-dashed border-gray-400 py-2 text-sm text-gray-700 hover:bg-white">
        {vi.addShop.open}
      </button>
    </nav>
  );
}

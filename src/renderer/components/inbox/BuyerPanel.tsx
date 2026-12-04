import type { Shop } from '../../../core/domain';
import type { InboxItem } from '../../../core/inbox/inbox-store';
import { vi } from '../../i18n/vi';

export function BuyerPanel({ item, shop, onSimulate }: { item: InboxItem; shop: Shop | undefined; onSimulate: () => void }) {
  return (
    <aside className="w-64 shrink-0 space-y-3 border-l border-gray-200 p-4 text-sm">
      <div className="text-base font-semibold">{item.buyerName}</div>
      <div className="text-gray-600">
        {vi.inbox.buyerPanel.shop}: {shop ? `${vi.platformBadge[shop.platform]} ${shop.displayName}` : ''}
      </div>
      <div className="text-xs text-gray-500">{vi.inbox.buyerPanel.ordersLater}</div>
      {shop?.platform === 'fake' && (
        <button data-testid="simulate-buyer" onClick={onSimulate} className="w-full rounded border border-dashed border-gray-400 py-2 text-xs hover:bg-gray-50">
          {vi.inbox.simulate}
        </button>
      )}
    </aside>
  );
}

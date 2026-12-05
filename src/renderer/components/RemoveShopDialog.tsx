import { useState } from 'react';
import type { Shop } from '../../core/domain';
import { vi } from '../i18n/vi';

interface Props {
  shop: Shop;
  onConfirm: (deleteData: boolean) => Promise<void>;
  onClose: () => void;
}

export function RemoveShopDialog({ shop, onConfirm, onClose }: Props) {
  const t = vi.removeShop;
  const [deleteData, setDeleteData] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <div className="fixed inset-0 z-10 flex items-center justify-center bg-black/30" role="dialog" aria-modal="true">
      <div className="w-96 space-y-3 rounded-lg bg-white p-5 shadow-xl">
        <h2 className="text-lg font-semibold">{t.title(shop.displayName)}</h2>
        <p className="text-sm text-gray-600">{t.body}</p>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={deleteData} onChange={(e) => setDeleteData(e.target.checked)} />
          {t.deleteData}
        </label>
        <div className="flex justify-end gap-2">
          <button className="rounded px-3 py-1.5 text-sm hover:bg-gray-100" onClick={onClose}>
            {t.cancel}
          </button>
          <button
            data-testid="confirm-remove"
            disabled={busy}
            className="rounded bg-red-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm(deleteData);
                onClose();
              } finally {
                setBusy(false);
              }
            }}
          >
            {t.confirm}
          </button>
        </div>
      </div>
    </div>
  );
}

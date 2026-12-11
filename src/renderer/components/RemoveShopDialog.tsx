import { useState } from 'react';
import type { Shop } from '../../core/domain';
import { vi } from '../i18n/vi';
import { useRegisterOverlay } from './ui/overlay';

interface Props {
  shop: Shop;
  onConfirm: (deleteData: boolean) => Promise<void>;
  onClose: () => void;
}

export function RemoveShopDialog({ shop, onConfirm, onClose }: Props) {
  useRegisterOverlay(true);
  const t = vi.removeShop;
  const [deleteData, setDeleteData] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <div className="fixed inset-0 z-10 flex items-center justify-center bg-ink/50 p-6" role="dialog" aria-modal="true" aria-label={t.title(shop.displayName)}>
      <div className="flex w-[460px] max-w-full flex-col gap-3.5 rounded-2xl bg-sheet p-6 shadow-[0_24px_60px_rgba(23,37,46,0.3)]">
        <h2 className="font-display text-[22px] font-bold tracking-tight">{t.title(shop.displayName)}</h2>
        <p className="leading-relaxed">{t.body}</p>
        <label className="flex min-h-11 items-center gap-2.5 text-[14.5px]">
          <input type="checkbox" className="h-[18px] w-[18px] accent-lacquer" checked={deleteData} onChange={(e) => setDeleteData(e.target.checked)} />
          {t.deleteData}
        </label>
        <div className="flex justify-end gap-2">
          <button className="btn-secondary min-h-11" onClick={onClose}>
            {t.cancel}
          </button>
          <button
            data-testid="confirm-remove"
            disabled={busy}
            className="btn-danger min-h-11"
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

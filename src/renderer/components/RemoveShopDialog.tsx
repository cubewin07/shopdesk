import { useState } from 'react';
import type { Shop } from '../../core/domain';
import { vi } from '../i18n/vi';
import { ConfirmDialog } from './ui/ConfirmDialog';

interface Props {
  shop: Shop;
  onConfirm: (deleteData: boolean) => Promise<void>;
  onClose: () => void;
}

/** Danger confirmation dialog for removing a shop and optionally wiping its history. */
export function RemoveShopDialog({ shop, onConfirm, onClose }: Props) {
  const t = vi.removeShop;
  const [deleteData, setDeleteData] = useState(false);

  return (
    <ConfirmDialog
      open
      tone="danger"
      title={t.title(shop.displayName)}
      body={
        <div className="flex flex-col gap-3">
          <p className="leading-relaxed">{t.body}</p>
          <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-[14.5px]">
            <input
              type="checkbox"
              className="h-[18px] w-[18px] accent-lacquer"
              checked={deleteData}
              onChange={(e) => setDeleteData(e.target.checked)}
            />
            {t.deleteData}
          </label>
        </div>
      }
      confirmLabel={deleteData ? t.confirmWithData : t.confirm}
      cancelLabel={t.cancel}
      confirmTestId="confirm-remove"
      onConfirm={() => onConfirm(deleteData)}
      onClose={onClose}
    />
  );
}

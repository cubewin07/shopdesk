import type { ReactNode } from 'react';
import { vi } from '../../i18n/vi';
import { formatCount } from '../overview/format';

/** Rows shown at first, and added by "Xem thêm". */
export const PAGE = 60;

export function More({ left, onMore }: { left: number; onMore: () => void }) {
  if (left <= 0) return null;
  return (
    <button type="button" onClick={onMore} className="btn-secondary self-start">
      {vi.stock.more(formatCount(left))}
    </button>
  );
}

/** One figure under its name. */
export function Figure({ label, tone = '', children }: { label: string; tone?: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="label-sm">{label}</dt>
      <dd className={`text-xl font-semibold tabular-nums ${tone}`}>{children}</dd>
    </div>
  );
}

export const th = 'px-3 pb-2 text-note font-semibold text-muted first:pl-0 last:pr-0';
export const td = 'px-3 py-2.5 first:pl-0 last:pr-0';
export const numeric = 'text-right tabular-nums whitespace-nowrap';

/** What a number typed by hand means. Null: not a whole number from 0. */
export const readCount = (text: string): number | null => (/^\d{1,7}$/.test(text.trim()) ? Number(text) : null);

/** What sources call the only variant of a product says nothing. */
export const variantOf = (variant: string): string => (/^(mặc định|default)$/i.test(variant.trim()) ? '' : variant);

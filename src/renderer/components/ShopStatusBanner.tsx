import type { Platform, Shop } from '../../core/domain';
import { vi } from '../i18n/vi';
import { displayStatus, inShadowWeek } from './shop-display';

/**
 * Warning above the open shop's Seller Center when it is logged out or failing. It sits outside
 * the content area because the shop's native view draws over everything in it.
 */
export function ShopStatusBanner({ shop, shopManagerDryRun }: { shop: Shop | undefined; shopManagerDryRun?: readonly Platform[] }) {
  if (shop && shop.status === 'active' && inShadowWeek(shop, shopManagerDryRun)) {
    return (
      <p role="note" data-testid="shop-dry-run-note" className="mx-4 mt-2 shrink-0 rounded-lg border border-dashed border-control bg-sheet px-3 py-1.5 text-[13px] text-muted">
        {vi.shopBanner.dryRun}
      </p>
    );
  }
  if (shop && displayStatus(shop) === 'web_only') {
    return (
      <p role="note" data-testid="shop-web-only-note" className="mx-4 mt-2 shrink-0 rounded-lg border border-line-soft bg-sheet px-3 py-1.5 text-[13px] text-muted">
        {vi.shopBanner.webOnly}
      </p>
    );
  }
  if (!shop || (shop.status !== 'needs_login' && shop.status !== 'degraded')) return null;
  const t = shop.status === 'needs_login' ? vi.shopBanner.needsLogin : vi.shopBanner.degraded;
  return (
    <div role="status" data-testid="shop-status-banner" className="mx-4 mt-3 flex shrink-0 items-start gap-3 rounded-xl border border-turmeric-line bg-turmeric-tint px-4 py-3 text-turmeric">
      <svg aria-hidden="true" className="mt-0.5 shrink-0" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 3 2 21h20L12 3z" />
        <path d="M12 10v5" />
        <path d="M12 18h.01" />
      </svg>
      <div className="flex flex-col gap-0.5">
        <strong className="text-[15px]">{t.title(shop.displayName)}</strong>
        <span className="text-sm">{t.body}</span>
      </div>
    </div>
  );
}

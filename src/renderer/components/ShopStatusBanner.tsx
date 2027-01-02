import { shopProblem, type Platform, type Shop } from '../../core/domain';
import { shopProblemText } from '../../shared/labels.vi';
import { vi } from '../i18n/vi';
import { displayStatus, inShadowWeek } from './shop-display';

/**
 * Warning above the open shop's Seller Center when it needs a login or isn't read completely. It sits outside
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
  const problem = shop && shopProblem(shop);
  if (!problem) return null;
  const { says, body } = shopProblemText(problem, shop.platform, true);
  return (
    <div role="status" data-testid="shop-status-banner" className="mx-4 mt-3 flex shrink-0 items-start gap-3 rounded-xl border border-turmeric-line bg-turmeric-tint px-4 py-3 text-turmeric">
      <svg aria-hidden="true" className="mt-0.5 shrink-0" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 3 2 21h20L12 3z" />
        <path d="M12 10v5" />
        <path d="M12 18h.01" />
      </svg>
      <div className="flex flex-col gap-0.5">
        <strong className="text-[15px]">{vi.shopBanner.problem(shop.displayName, says)}</strong>
        <span className="text-sm">{body}</span>
      </div>
    </div>
  );
}

import type { Platform, Shop } from '../../../core/domain';
import type { OverviewReport } from '../../../core/stats/overview';
import { vi } from '../../i18n/vi';
import { platformName } from '../../../shared/labels.vi';
import { PlatformBadge } from '../PlatformBadge';
import { formatPct, formatVnd } from './format';
import { List, ShareBar } from './List';

/** Revenue per platform. With a single one it would only repeat the headline, so it is left out. */
export function Platforms({ report, shops }: { report: OverviewReport; shops: Shop[] }) {
  const by = new Map<Platform, number>();
  for (const row of report.shops) {
    const shop = shops.find((s) => s.id === row.shopId);
    if (shop && row.revenue !== null) by.set(shop.platform, (by.get(shop.platform) ?? 0) + row.revenue);
  }
  const total = report.totals.revenue;
  if (by.size < 2 || total === 0) return null;
  return (
    <List title={vi.overview.platforms.title} empty={null}>
      {[...by]
        .toSorted((a, b) => b[1] - a[1])
        .map(([platform, revenue]) => (
          <li key={platform} data-testid={`platform-${platform}`} className="flex min-h-11 items-center gap-4 border-b border-line">
            <span className="flex min-w-0 flex-1 items-center gap-3">
              <PlatformBadge platform={platform} />
              <span className="truncate">{platformName[platform]}</span>
            </span>
            <ShareBar share={revenue / total} />
            <span className="w-11 shrink-0 text-right font-bold tabular-nums">{formatPct(revenue / total)}</span>
            <span className="w-[124px] shrink-0 text-right text-[14px] whitespace-nowrap text-muted tabular-nums">{formatVnd(revenue)}</span>
          </li>
        ))}
    </List>
  );
}

import { PLATFORMS, type Platform, type Shop } from '../../../core/domain';
import type { OverviewQuery } from '../../../core/stats/overview';
import { platformName } from '../../../shared/labels.vi';
import { vi } from '../../i18n/vi';
import { PlatformBadge } from '../PlatformBadge';
import type { ShopScope } from '../shop-scope';
import { Select } from '../ui/Select';

const t = vi.overview.scope;

/** Tổng quan leaves test shops out as soon as there is a real one. */
export function countedShops(shops: Shop[]): Shop[] {
  const real = shops.filter((s) => s.platform !== 'fake');
  return real.length > 0 ? real : shops;
}

const shopOf = (scope: ShopScope, shops: Shop[]): Shop | undefined => (scope.startsWith('shop:') ? shops.find((s) => `shop:${s.id}` === scope) : undefined);
/** The platform that is chosen, or that the chosen shop is on. */
export const platformOf = (scope: ShopScope, shops: Shop[]): Platform | undefined =>
  scope.startsWith('platform:') ? (scope.slice('platform:'.length) as Platform) : shopOf(scope, shops)?.platform;

/** The scope that can be shown: a removed shop, or a platform without shops, falls back to everything. */
export function validScope(scope: ShopScope, shops: Shop[]): ShopScope {
  const platform = platformOf(scope, shops);
  return platform && shops.some((s) => s.platform === platform) ? scope : 'all';
}

export function scopeQuery(scope: ShopScope): Pick<OverviewQuery, 'platform' | 'shopId'> {
  if (scope.startsWith('platform:')) return { platform: scope.slice('platform:'.length) as Platform };
  return scope.startsWith('shop:') ? { shopId: scope.slice('shop:'.length) } : {};
}

/** The chosen shops in words. */
export function scopeName(scope: ShopScope, shops: Shop[]): string {
  const platform = platformOf(scope, shops);
  return shopOf(scope, shops)?.displayName ?? (platform ? platformName[platform] : t.all);
}

/** One chip per platform and a shop picker. With one shop there is nothing to choose. */
export function ScopeBar({ shops, scope, onScope }: { shops: Shop[]; scope: ShopScope; onScope: (s: ShopScope) => void }) {
  const platforms = PLATFORMS.filter((p) => shops.some((s) => s.platform === p));
  const chosen = platformOf(scope, shops);
  if (shops.length < 2) return null;
  const chip = (value: ShopScope, on: boolean, label: string, platform?: Platform) => (
    <button
      key={value}
      type="button"
      aria-pressed={on}
      data-testid={`scope-${platform ?? 'all'}`}
      onClick={() => onScope(value)}
      className={`inline-flex min-h-9 items-center gap-2 rounded-full pr-3.5 text-sm font-semibold whitespace-nowrap transition-colors duration-[var(--dur-fast)] ${platform ? 'pl-1.5' : 'pl-3.5'} ${on ? 'bg-cobalt-tint text-cobalt' : 'text-quiet hover:bg-cobalt-tint hover:text-cobalt'}`}
    >
      {platform && <PlatformBadge platform={platform} size="sm" />}
      {label}
    </button>
  );
  return (
    <div role="group" aria-label={t.label} className={`flex flex-wrap items-center gap-1 ${platforms.length > 1 ? '' : '-ml-3.5'}`}>
      {platforms.length > 1 && chip('all', scope === 'all', t.all)}
      {platforms.length > 1 && platforms.map((p) => chip(`platform:${p}`, chosen === p, platformName[p], p))}
      <Select
        data-testid="scope-shop"
        aria-label={t.shop}
        value={scope.startsWith('shop:') ? scope : 'any'}
        onChange={(e) => onScope(e.target.value === 'any' ? (chosen && platforms.length > 1 ? `platform:${chosen}` : 'all') : (e.target.value as ShopScope))}
        className="min-h-9 max-w-[240px] cursor-pointer truncate border border-transparent bg-transparent py-0 pl-3.5 text-sm font-semibold text-quiet hover:border-transparent hover:bg-cobalt-tint [field-sizing:content]"
      >
        <option value="any">{chosen && platforms.length > 1 ? t.anyShopOf(platformName[chosen]) : t.anyShop}</option>
        {platforms.map((p) => (
          <optgroup key={p} label={platformName[p]}>
            {shops
              .filter((s) => s.platform === p)
              .map((s) => (
                <option key={s.id} value={`shop:${s.id}`}>
                  {s.displayName}
                </option>
              ))}
          </optgroup>
        ))}
      </Select>
    </div>
  );
}

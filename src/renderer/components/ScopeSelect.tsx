import { PLATFORMS, type Shop } from '../../core/domain';
import { vi } from '../i18n/vi';
import type { ShopScope } from './shop-scope';
import { Select } from './ui/Select';

/** Picks all shops, one platform or one shop. */
export function ScopeSelect({ shops, scope, onScope, testId, allLabel, className, wrapperClassName }: { shops: Shop[]; scope: ShopScope; onScope: (s: ShopScope) => void; testId: string; allLabel?: string; className?: string; wrapperClassName?: string }) {
  const t = vi.shopScope;
  return (
    <Select data-testid={testId} aria-label={t.pick} value={scope} onChange={(e) => onScope(e.target.value as ShopScope)} className={className} wrapperClassName={wrapperClassName}>
      <option value="all">{allLabel ?? t.all}</option>
      {PLATFORMS.map((p) => {
        const mine = shops.filter((s) => s.platform === p);
        return (
          mine.length > 0 && (
            <optgroup key={p} label={vi.platform[p]}>
              {mine.length > 1 && <option value={`platform:${p}`}>{t.wholePlatform(vi.platform[p], mine.length)}</option>}
              {mine.map((s) => (
                <option key={s.id} value={`shop:${s.id}`}>
                  {s.displayName}
                </option>
              ))}
            </optgroup>
          )
        );
      })}
    </Select>
  );
}

import { PLATFORMS, shopStage, type Platform, type Shop } from '../../core/domain';
import { vi } from '../i18n/vi';
import { PlatformBadge } from './PlatformBadge';
import { RAIL_LIST, RAIL_ROW, railRowTone } from './rail-row';
import { displayStatus, type DisplayStatus } from './shop-display';
import { Tooltip } from './ui/Tooltip';

interface Props {
  shops: Shop[];
  activeShopId: string | null;
  onSelect: (id: string) => void;
  /** Unread buyer messages per shop id. */
  unread?: Record<string, number>;
}

function WarnIcon() {
  return (
    <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
      <path d="M12 3 2 21h20L12 3z" />
      <path d="M12 10v5" />
      <path d="M12 18h.01" />
    </svg>
  );
}

function statusDotClass(status: DisplayStatus): string {
  if (status === 'active') return 'bg-jade';
  if (status === 'needs_login') return 'bg-turmeric-bright';
  if (status === 'degraded') return 'bg-lacquer';
  return 'bg-control';
}

/** What a platform's shops need, said once: "3 cần đăng nhập", or null when all is well. */
function platformProblem(shops: Shop[]): string | null {
  const shown = shops.map(displayStatus);
  const login = shown.filter((s) => s === 'needs_login').length;
  const broken = shown.filter((s) => s === 'degraded').length;
  if (login && broken) return vi.rail.needCheck(login + broken);
  if (login) return vi.rail.needLogin(login);
  return broken ? vi.rail.broken(broken) : null;
}

/** Rail is 232px with 12px inset: tooltips stay inside it, since a shop's native view covers the rest. */
const RAIL_TOOLTIP_MAX = 200;

/** The shops by platform, one line each with its dish. The open one gets the tray's own rim, like an open page. */
export function ShopList({ shops, activeShopId, onSelect, unread = {} }: Props) {
  const groups = PLATFORMS.map((platform) => ({ platform, shops: shops.filter((s) => s.platform === platform) })).filter((g) => g.shops.length > 0);
  return (
    <div role="group" aria-label={vi.rail.label} className="flex flex-col gap-4 [@media(max-height:760px)]:gap-2">
      {groups.map((g) => (
        <PlatformGroup key={g.platform} platform={g.platform} shops={g.shops} activeShopId={activeShopId} onSelect={onSelect} unread={unread} />
      ))}
    </div>
  );
}

function PlatformGroup({ platform, shops, activeShopId, onSelect, unread }: Required<Props> & { platform: Platform }) {
  const problem = platformProblem(shops);
  return (
    <div>
      {/* The problem goes to a line of its own when it does not fit, so it is never cut. */}
      <div className="flex min-h-6 flex-wrap items-center justify-between gap-x-1.5 pr-2.5 pl-3 text-[12.5px]">
        <h3 className="shrink-0 font-semibold text-quiet">{vi.platform[platform]}</h3>
        {problem && (
          <span className="flex items-center gap-1 text-[12px] font-semibold whitespace-nowrap text-turmeric">
            <WarnIcon />
            <span data-testid={`platform-problem-${platform}`}>{problem}</span>
          </span>
        )}
      </div>
      <ul aria-label={vi.platform[platform]} className={RAIL_LIST}>
        {shops.map((s) => {
          const on = activeShopId === s.id;
          const shown = displayStatus(s);
          const count = unread[s.id] ?? 0;
          const stage = vi.stage[shopStage(s)];
          const sub = shown === 'active' ? stage : vi.status[shown];
          return (
            <li key={s.id}>
              <Tooltip side="bottom-start" className="block w-full" maxWidth={RAIL_TOOLTIP_MAX} content={`${vi.platform[platform]} · ${stage} · ${vi.status[shown]}`}>
                <button
                  type="button"
                  data-testid={`shop-item-${s.displayName}`}
                  onClick={() => onSelect(s.id)}
                  aria-current={on ? 'page' : undefined}
                  className={`${RAIL_ROW} ${railRowTone(on)}`}
                >
                  <span className="relative -ml-0.5 shrink-0">
                    <PlatformBadge platform={platform} size="sm" />
                    <span
                      data-testid={`shop-status-dot-${s.displayName}`}
                      data-status={shown}
                      aria-hidden="true"
                      className={`absolute -right-1 -bottom-0.5 h-2.5 w-2.5 rounded-full ring-2 ${on ? 'ring-sheet' : 'ring-table'} ${statusDotClass(shown)}`}
                    />
                  </span>
                  <span className="min-w-0 flex-1 truncate">{s.displayName}</span>
                  <span data-testid={`shop-sub-${s.displayName}`} className="sr-only">{`${vi.platform[platform]}, ${sub}`}</span>
                  {count > 0 && (
                    <span
                      data-testid={`shop-unread-${s.displayName}`}
                      aria-label={vi.rail.unread(count)}
                      className={`flex h-[22px] min-w-[22px] items-center justify-center rounded-full px-1.5 text-xs font-bold ${on ? 'bg-cobalt text-white' : 'bg-sheet text-cobalt'}`}
                    >
                      {count}
                    </span>
                  )}
                </button>
              </Tooltip>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

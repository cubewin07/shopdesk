import { ONLINE_PLATFORMS, shopProblem, shopStage, type Platform, type Shop } from '../../core/domain';
import { vi } from '../i18n/vi';
import { PlatformBadge } from './PlatformBadge';
import { RAIL_LIST, RAIL_ROW, railRowTone } from './rail-row';
import { displayStatus, statusText, type DisplayStatus } from './shop-display';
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
  if (status === 'needs_login') return 'bg-turmeric-bright';
  if (status === 'degraded') return 'bg-lacquer';
  return 'hidden';
}

/** What a platform's shops need, said once per thing to do: "1 cần đăng nhập", "1 chưa đọc đủ". Empty when all is well. */
function platformProblems(shops: Shop[]): string[] {
  const found = shops.map(shopProblem).filter((p) => p !== null);
  const login = found.filter((p) => p === 'logged_out').length;
  const verify = found.filter((p) => p === 'verification_required').length;
  const incomplete = found.length - login - verify;
  return [login > 0 && vi.rail.needLogin(login), verify > 0 && vi.rail.needVerify(verify), incomplete > 0 && vi.rail.incomplete(incomplete)].filter((s) => s !== false);
}

/** Rail is 232px with 12px inset: tooltips stay inside it, since a shop's native view covers the rest. */
const RAIL_TOOLTIP_MAX = 200;

/** The shops by platform, one line each with its platform's mark. What is fine says nothing: a dot or a heading means something is needed. */
export function ShopList({ shops, activeShopId, onSelect, unread = {} }: Props) {
  const groups = ONLINE_PLATFORMS.map((platform) => ({ platform, shops: shops.filter((s) => s.platform === platform) })).filter((g) => g.shops.length > 0);
  return (
    <div role="group" aria-label={vi.rail.label} className="flex flex-col gap-1 [@media(max-height:760px)]:gap-0.5">
      {groups.map((g) => (
        <PlatformGroup key={g.platform} platform={g.platform} shops={g.shops} activeShopId={activeShopId} onSelect={onSelect} unread={unread} />
      ))}
    </div>
  );
}

function PlatformGroup({ platform, shops, activeShopId, onSelect, unread }: Required<Props> & { platform: Platform }) {
  const problems = platformProblems(shops);
  const problem = problems.length > 0;
  return (
    <div className="relative">
      {/* The problem goes to a line of its own when it does not fit, so it is never cut. */}
      <div className={problem ? 'flex min-h-7 flex-wrap items-center justify-between gap-x-1.5 px-3 pt-1 text-note' : 'contents'}>
        <h3 className={problem ? 'shrink-0 font-semibold text-muted' : 'sr-only'}>{vi.platform[platform]}</h3>
        {problem && (
          <span className="flex items-start gap-1 font-semibold text-turmeric">
            <span className="flex h-[1lh] items-center">
              <WarnIcon />
            </span>
            <span data-testid={`platform-problem-${platform}`}>
              {problems.map((text, i) => (
                <span key={text} className="block whitespace-nowrap">
                  {i > 0 && <span className="sr-only"> · </span>}
                  {text}
                </span>
              ))}
            </span>
          </span>
        )}
      </div>
      <ul aria-label={vi.platform[platform]} className={RAIL_LIST}>
        {shops.map((s) => {
          const on = activeShopId === s.id;
          const shown = displayStatus(s);
          const count = unread[s.id] ?? 0;
          const stage = vi.stage[shopStage(s)];
          const sub = shown === 'active' ? stage : statusText(s);
          return (
            <li key={s.id}>
              <Tooltip side="bottom-start" className="block w-full" maxWidth={RAIL_TOOLTIP_MAX} content={[vi.platform[platform], stage, statusText(s), ...(count > 0 ? [vi.rail.unread(count)] : [])].join(' · ')}>
                <button
                  type="button"
                  data-testid={`shop-item-${s.displayName}`}
                  onClick={() => onSelect(s.id)}
                  aria-current={on ? 'page' : undefined}
                  className={`${RAIL_ROW} ${railRowTone(on)}`}
                >
                  <span className="relative flex shrink-0">
                    <PlatformBadge platform={platform} size="xs" />
                    <span
                      data-testid={`shop-status-dot-${s.displayName}`}
                      data-status={shown}
                      aria-hidden="true"
                      className={`absolute -right-1 -bottom-1 h-2 w-2 rounded-full ring-2 ${on ? 'ring-sheet' : 'ring-table'} ${statusDotClass(shown)}`}
                    />
                  </span>
                  <span className="min-w-0 flex-1 truncate">{s.displayName}</span>
                  <span data-testid={`shop-sub-${s.displayName}`} className="sr-only">{`${vi.platform[platform]}, ${sub}`}</span>
                  {count > 0 && (
                    <span data-testid={`shop-unread-${s.displayName}`} className="sr-only">
                      , {vi.rail.unread(count)}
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

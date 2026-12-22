import { shopStage, type Shop } from '../../core/domain';
import { vi } from '../i18n/vi';
import { PlatformBadge } from './PlatformBadge';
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
    <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3 2 21h20L12 3z" />
      <path d="M12 10v5" />
      <path d="M12 18h.01" />
    </svg>
  );
}

function statusDotClass(status: DisplayStatus, active: boolean): string {
  if (status === 'active') return 'bg-jade';
  if (status === 'needs_login') return active ? 'bg-turmeric' : 'bg-turmeric-bright';
  if (status === 'degraded') return 'bg-lacquer';
  return 'bg-rail-muted';
}

/** Rail is 232px with 12px inset: tooltips stay inside it, since a shop's native view covers the rest. */
const RAIL_TOOLTIP_MAX = 200;

/**
 * The shops, on ink. The open shop's row is drawn in the page colour and runs into the
 * content area, like an index tab pulled out of a ledger.
 */
export function ShopList({ shops, activeShopId, onSelect, unread = {} }: Props) {
  return (
    <ul aria-label={vi.rail.label} className="flex flex-col gap-1">
        {shops.map((s) => {
          const on = activeShopId === s.id;
          const shown = displayStatus(s);
          const warn = shown === 'needs_login' || shown === 'degraded';
          const count = unread[s.id] ?? 0;
          const stage = vi.stage[shopStage(s)];
          const sub = warn || shown === 'web_only' ? vi.status[shown] : stage;
          const subColor = warn ? (on ? 'text-turmeric' : 'text-turmeric-bright') : on ? 'text-muted' : 'text-rail-muted';
          const tooltipText = `${vi.platform[s.platform]} · ${stage} · ${vi.status[shown]}`;
          return (
            <li key={s.id}>
              <Tooltip side="bottom-start" className="block w-full" maxWidth={RAIL_TOOLTIP_MAX} content={tooltipText}>
                <button
                  type="button"
                  data-testid={`shop-item-${s.displayName}`}
                  onClick={() => onSelect(s.id)}
                  aria-current={on ? 'page' : undefined}
                  className={`relative flex min-h-11 w-full items-center gap-2.5 rounded-l-[10px] py-2 pr-3.5 pl-2.5 text-left transition-colors duration-[var(--dur-fast)] ${
                    on ? 'bg-paper' : 'hover:bg-ink-soft active:bg-ink-soft/80'
                  }`}
                >
                  {on && (
                    <span
                      data-testid="shop-active-bar"
                      aria-hidden="true"
                      className="absolute top-2 bottom-2 left-0 w-[3px] rounded-r-full bg-jade"
                    />
                  )}
                  <span className="relative shrink-0">
                    <PlatformBadge platform={s.platform} />
                    <span
                      data-testid={`shop-status-dot-${s.displayName}`}
                      data-status={shown}
                      aria-hidden="true"
                      className={`absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full ring-2 ${
                        on ? 'ring-paper' : 'ring-ink'
                      } ${statusDotClass(shown, on)}`}
                    />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className={`truncate text-[14.5px] font-semibold ${on ? 'text-ink' : 'text-rail-text'}`}>{s.displayName}</span>
                    <span className={`flex min-w-0 items-center gap-1 text-[12.5px] ${subColor}`}>
                      {warn && <WarnIcon />}
                      <span className="sr-only">{vi.platform[s.platform]},</span>
                      <span data-testid={`shop-sub-${s.displayName}`} className="min-w-0 truncate">
                        {sub}
                      </span>
                    </span>
                  </span>
                  {count > 0 && (
                    <span
                      data-testid={`shop-unread-${s.displayName}`}
                      aria-label={vi.rail.unread(count)}
                      className={`flex h-[22px] min-w-[22px] items-center justify-center rounded-full px-1.5 text-xs font-bold ${on ? 'bg-ink text-paper' : 'bg-paper text-ink'}`}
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
  );
}

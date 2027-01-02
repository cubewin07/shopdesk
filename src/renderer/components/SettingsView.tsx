import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { canSend, SHOP_STAGES, shopStage, type Shop, type ShopStage } from '../../core/domain';
import { vi } from '../i18n/vi';
import { ApprovalSettings } from './ApprovalSettings';
import { AutopilotSettings } from './AutopilotSettings';
import { BackupSettings } from './BackupSettings';
import { McpSettings } from './McpSettings';
import { SapoSettings } from './SapoSettings';
import { ServiceSettings } from './ServiceSettings';
import { ShopManagerSettings } from './ShopManagerSettings';
import { PlatformBadge } from './PlatformBadge';
import { displayStatus, statusText } from './shop-display';
import { UnusualSettings } from './orders/UnusualSettings';
import { TelegramSettings } from './TelegramSettings';
import { SegmentedControl } from './ui/SegmentedControl';
import { UpdateSettings } from './UpdateSettings';
import { useToast } from './ui/Toast';

interface Props {
  shops: Shop[];
  onSetStage: (id: string, stage: ShopStage) => void | Promise<unknown>;
  onRemove: (shop: Shop) => void;
}

interface ViewProps extends Props {
  /** Open at this section; a new `seq` asks again. */
  startAt?: { section: string; seq: number } | null;
}

const SECTIONS = [
  { id: 'settings-shops', label: vi.settings.nav.shops },
  { id: 'settings-approvals', label: vi.settings.nav.approvals },
  { id: 'settings-unusual', label: vi.settings.nav.unusual },
  { id: 'settings-service', label: vi.settings.nav.care },
  { id: 'settings-autopilot', label: vi.settings.nav.autopilot },
  { id: 'settings-telegram', label: vi.settings.nav.telegram },
  { id: 'settings-mcp', label: vi.settings.nav.mcp },
  { id: 'settings-shopmanager', label: vi.settings.nav.shopManager },
  { id: 'settings-backup', label: vi.settings.nav.backup },
  { id: 'settings-update', label: vi.settings.nav.update },
];

export function ShopsSection({ shops, onSetStage, onRemove }: Props) {
  const t = vi.settings;
  const toast = useToast();
  // Shops ShopDesk can't send for (web-only, or read-only): only Chạy thử and Tắt. Tự động is never one step from Chạy thử, nor by way of Tắt.
  const stageOptions = (noSend: boolean, dryRun: boolean) =>
    SHOP_STAGES.map((st) => ({
      value: st,
      label: vi.stage[st],
      hint: t.stageHints[st],
      disabled: (noSend && (st === 'approve_all' || st === 'auto')) || (st === 'auto' && dryRun),
    }));
  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="page-title">{t.shopsTitle}</h2>
        <p className="text-muted">{t.shopsIntro}</p>
      </div>
      {shops.length === 0 ? (
        <p className="card p-6 text-muted">{vi.noShops}</p>
      ) : (
        <ul className="card overflow-hidden">
          {shops.map((s) => {
            const shown = displayStatus(s);
            const webOnly = shown === 'web_only';
            const readOnly = !webOnly && !canSend(s);
            const current = shopStage(s);
            return (
            <li key={s.id} className="flex flex-col gap-3 border-b border-line-soft px-[18px] py-4 last:border-b-0">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <div className="flex min-w-[220px] flex-1 items-center gap-3">
                  <PlatformBadge platform={s.platform} size="lg" />
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-[15.5px] font-bold">{s.displayName}</span>
                    <span className="text-[13px] text-muted">{vi.platform[s.platform]}</span>
                  </span>
                </div>
                <span
                  data-testid={`shop-status-${s.id}`}
                  className={`text-[13.5px] font-semibold ${shown === 'active' ? 'text-jade-deep' : shown === 'paused' || webOnly ? 'text-muted' : 'text-turmeric'}`}
                >
                  {statusText(s)}
                </span>
                <button data-testid={`remove-${s.displayName}`} className="btn-quiet-danger" onClick={() => onRemove(s)}>
                  {vi.removeShop.button}
                </button>
              </div>
              <SegmentedControl
                testId={`mode-${s.id}`}
                ariaLabel={t.mode}
                value={current}
                options={stageOptions(webOnly || readOnly, s.dryRun)}
                onChange={(stage: ShopStage) => {
                  if (stage === current) return;
                  void Promise.resolve(onSetStage(s.id, stage)).then(
                    () => toast.show({ tone: 'success', title: t.modeChanged(s.displayName, vi.stage[stage]) }),
                    () => toast.show({ tone: 'error', title: t.modeFailed(s.displayName) }),
                  );
                }}
              />
              {webOnly && <p className="-mt-1 text-[13px] leading-relaxed text-muted">{t.webOnlyHint}</p>}
              {readOnly && <p className="-mt-1 text-[13px] leading-relaxed text-muted">{t.readOnlyHint}</p>}
              {!webOnly && !readOnly && s.dryRun && <p className="-mt-1 text-[13px] leading-relaxed text-muted">{t.stageSkipHint}</p>}
            </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Share of the window height where the owner's eye is; the section whose heading has passed it is "current". */
const READING_LINE = 0.35;

/**
 * The section the owner is reading: the last one whose top has scrolled above the reading line.
 * When the page can't scroll further, the last section counts as reached, so its menu entry can light up.
 */
function useSectionInView(ids: readonly string[]): [string, (id: string) => void] {
  const [current, setCurrent] = useState(ids[0] ?? '');
  // A section picked from the menu stays lit while the page scrolls to it, until the owner scrolls by hand.
  const picked = useRef(false);
  const pick = useCallback((id: string) => {
    picked.current = true;
    setCurrent(id);
  }, []);
  useEffect(() => {
    const byHand = () => {
      picked.current = false;
    };
    const update = (e?: Event) => {
      if (picked.current) return;
      const line = window.innerHeight * READING_LINE;
      let found = ids[0] ?? '';
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= line) found = id;
      }
      const scroller = e?.target instanceof HTMLElement ? e.target : null;
      if (scroller && scroller.scrollHeight > scroller.clientHeight && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2) found = ids.at(-1) ?? found;
      setCurrent(found);
    };
    // Capture: the scrolling element is an ancestor owned by the app shell.
    document.addEventListener('scroll', update, true);
    for (const t of ['wheel', 'touchmove', 'keydown'] as const) document.addEventListener(t, byHand, true);
    return () => {
      document.removeEventListener('scroll', update, true);
      for (const t of ['wheel', 'touchmove', 'keydown'] as const) document.removeEventListener(t, byHand, true);
    };
  }, [ids]);
  return [current, pick];
}

const SECTION_IDS = SECTIONS.map((s) => s.id);

const SETTLE_MS = 2000;

/** Scrolls to a section and keeps it there while the sections above still load, unless the owner scrolls. */
function useStartAt(startAt: ViewProps['startAt'], content: RefObject<HTMLElement | null>, pick: (id: string) => void) {
  useEffect(() => {
    if (!startAt || !content.current) return;
    const go = () => document.getElementById(startAt.section)?.scrollIntoView?.({ block: 'start' });
    pick(startAt.section);
    go();
    const grown = new ResizeObserver(go);
    grown.observe(content.current);
    const stop = () => {
      grown.disconnect();
      clearTimeout(timer);
      for (const t of ['wheel', 'keydown', 'pointerdown'] as const) document.removeEventListener(t, stop, true);
    };
    const timer = setTimeout(stop, SETTLE_MS);
    for (const t of ['wheel', 'keydown', 'pointerdown'] as const) document.addEventListener(t, stop, true);
    return stop;
  }, [startAt, content, pick]);
}

export function SettingsView({ startAt = null, ...props }: ViewProps) {
  const [current, pick] = useSectionInView(SECTION_IDS);
  const content = useRef<HTMLDivElement>(null);
  useStartAt(startAt, content, pick);
  return (
    <div className="flex min-h-full flex-wrap">
      <nav aria-label={vi.settings.navLabel} className="sticky top-0 flex w-[220px] shrink-0 flex-col gap-0.5 self-start py-6 pr-3 pl-5">
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            aria-current={current === s.id ? 'true' : undefined}
            onClick={() => {
              pick(s.id);
              document.getElementById(s.id)?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
            }}
            className={`relative flex min-h-[42px] items-center rounded-[9px] px-3 text-left text-[14.5px] font-semibold transition-colors duration-[var(--dur-fast)] ${
              current === s.id ? 'bg-cobalt-tint text-cobalt' : 'text-quiet hover:bg-paper hover:text-ink'
            }`}
          >
            {s.label}
          </button>
        ))}
      </nav>
      <div ref={content} className="flex max-w-[1040px] min-w-0 flex-[999_1_560px] flex-col gap-6 border-l border-line px-8 pt-7 pb-10">
        <div id="settings-shops" className="scroll-mt-6">
          <ShopsSection {...props} />
        </div>
        <div id="settings-approvals" className="scroll-mt-6">
          <ApprovalSettings />
        </div>
        <div id="settings-unusual" className="scroll-mt-6">
          <UnusualSettings />
        </div>
        <div id="settings-service" className="scroll-mt-6">
          <ServiceSettings />
        </div>
        <div id="settings-autopilot" className="scroll-mt-6">
          <AutopilotSettings />
        </div>
        <div id="settings-telegram" className="scroll-mt-6">
          <TelegramSettings />
        </div>
        <div id="settings-mcp" className="scroll-mt-6">
          <McpSettings />
        </div>
        <div id="settings-shopmanager" className="scroll-mt-6">
          <ShopManagerSettings />
        </div>
        <div id="settings-sapo" className="scroll-mt-6">
          <SapoSettings />
        </div>
        <div id="settings-backup" className="scroll-mt-6">
          <BackupSettings />
        </div>
        <div id="settings-update" className="scroll-mt-6">
          <UpdateSettings />
        </div>
      </div>
    </div>
  );
}

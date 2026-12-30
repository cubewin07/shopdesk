import { useMemo, useState } from 'react';
import type { Shop } from '../../../core/domain';
import type { UnlinkedListing } from '../../../core/stock/listings';
import type { StockRow } from '../../../core/stock/stock-page';
import type { Suggester } from '../../../core/stock/suggest';
import { vi } from '../../i18n/vi';
import { formatCount } from '../overview/format';
import { Dialog } from '../ui/Dialog';
import { useToast } from '../ui/Toast';
import { More, PAGE, variantOf } from './parts';

const t = vi.stock.match;
/** Long enough to notice a mistake in the list behind the dialog. */
const UNDO_MS = 60_000;

/**
 * Listings that fit one of the goods by words, size and the very stock number, to be linked together.
 * The least certain come first, so a look at the top is worth most. Nothing is linked until the owner says so.
 */
export function MatchDialog({ unlinked, suggest, shops, onClose }: { unlinked: readonly UnlinkedListing[]; suggest: Suggester<StockRow>; shops: Shop[]; onClose: () => void }) {
  // As it was when opened: the list must not change under the owner's eyes.
  const [found] = useState(() =>
    unlinked
      .flatMap((l) => {
        const sure = suggest.sure(l);
        return sure ? [{ l, ...sure, id: `${l.shopId}|${l.name}|${l.variant}` }] : [];
      })
      .toSorted((a, b) => a.certainty - b.certainty),
  );
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [shown, setShown] = useState(PAGE);
  const [state, setState] = useState<'ready' | 'busy' | 'failed'>('ready');
  const toast = useToast();
  const names = useMemo(() => new Map(shops.map((s) => [s.id, s.displayName])), [shops]);
  const chosen = found.filter((f) => !left.has(f.id));
  const toggle = (id: string) => setLeft((now) => (now.has(id) ? new Set([...now].filter((x) => x !== id)) : new Set([...now, id])));
  async function run() {
    setState('busy');
    const links = chosen.map(({ l, goods }) => ({ shopId: l.shopId, name: l.name, variant: l.variant, goodsId: goods.id }));
    try {
      await window.shopdesk.stock.linkMany(links);
      const undo = () => void window.shopdesk.stock.unlinkMany(links.map(({ shopId, name, variant }) => ({ shopId, name, variant }))).catch(() => toast.show({ tone: 'error', title: vi.stock.failed }));
      toast.show({ tone: 'success', title: t.done(formatCount(links.length)), durationMs: UNDO_MS, action: { label: t.undo, onClick: undo, testId: 'match-undo' } });
      onClose();
    } catch {
      setState('failed');
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      dismissible={state !== 'busy'}
      title={t.title(formatCount(found.length))}
      description={found.length > 0 ? t.why : t.none}
      testId="match-dialog"
      footer={
        <>
          {state === 'failed' && (
            <p role="alert" className="mr-auto font-semibold text-lacquer">
              {vi.stock.failed}
            </p>
          )}
          <button type="button" className="btn-secondary min-h-11" disabled={state === 'busy'} onClick={onClose}>
            {vi.stock.cancel}
          </button>
          {found.length > 0 && (
            <button type="button" data-testid="match-run" className="btn-primary min-h-11" disabled={state === 'busy' || chosen.length === 0} onClick={() => void run()}>
              {t.run(formatCount(chosen.length))}
            </button>
          )}
        </>
      }
    >
      <ul className="flex flex-col pb-1">
        {found.slice(0, shown).map(({ id, l, goods }) => (
          <li key={id} data-testid="match-row" className="border-t border-line">
            <label className="grid cursor-pointer grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)] items-start gap-3 py-2.5">
              <input type="checkbox" className="mt-1" checked={!left.has(id)} onChange={() => toggle(id)} />
              <span className="min-w-0">
                <span className="line-clamp-2" title={l.name}>
                  {l.name}
                </span>
                <span className="text-note text-muted">{[variantOf(l.variant), names.get(l.shopId), t.listed(formatCount(l.listed))].filter(Boolean).join(' · ')}</span>
              </span>
              <span className="min-w-0">
                <span className="line-clamp-2 font-semibold" title={goods.name}>
                  {goods.name}
                </span>
                <span className="text-note text-muted">{[goods.sku, t.stock(formatCount(goods.sellable))].join(' · ')}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <More left={found.length - shown} onMore={() => setShown((n) => n + PAGE)} />
    </Dialog>
  );
}

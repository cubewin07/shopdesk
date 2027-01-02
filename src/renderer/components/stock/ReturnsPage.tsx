import { useState, type FormEvent } from 'react';
import type { Shop } from '../../../core/domain';
import type { ReceivedLine, ReturnToReceive } from '../../../core/stock/returns';
import type { StockPage } from '../../../core/stock/stock-page';
import { vi } from '../../i18n/vi';
import { useLive } from '../../state/useStock';
import { formatCount, vnDate } from '../overview/format';
import { List } from '../overview/List';
import { PlatformBadge } from '../PlatformBadge';
import { Dialog } from '../ui/Dialog';
import { Figure, More, PAGE, readCount } from './parts';

const t = vi.stock.returns;
const readReturns = () => window.shopdesk.trade.returns();
type Due = Pick<ReturnToReceive, 'shopId' | 'platformOrderId' | 'lines' | 'counted'>;

/** Kho → Hàng hoàn: goods are stock again only once somebody holds them. */
export function ReturnsPage({ page, shops }: { page: StockPage; shops: Shop[] }) {
  const { data, failed, refresh } = useLive(readReturns);
  const [query, setQuery] = useState('');
  const [said, setSaid] = useState<string | null>(null);
  const [opened, setOpened] = useState<Due | null>(null);
  const [shown, setShown] = useState(PAGE);
  if (!data) return failed ? <p role="alert" className="font-semibold text-lacquer">{vi.stock.unread}</p> : null;
  const shopOf = (id: string) => shops.find((s) => s.id === id);
  const nameOf = (id: string) => page.rows.find((r) => r.id === id)?.name ?? '';
  const whatOf = (d: Due) => d.lines.map((l) => `${formatCount(l.quantity)} × ${nameOf(l.goodsId)}`).join(', ');
  const receive = async (d: Due, lines: ReceivedLine[], note = '') => {
    await window.shopdesk.trade.receiveReturn(d.shopId, d.platformOrderId, lines, note);
    await refresh();
  };
  const all = (d: Due) => receive(d, d.lines.map((l) => ({ goodsId: l.goodsId, sellable: l.quantity, damaged: 0, missing: 0 })));

  async function find(e: FormEvent) {
    e.preventDefault();
    if (!query.trim()) return;
    const found = await window.shopdesk.trade.findReturn(query.trim()).catch(() => null);
    if (!found) return setSaid(t.notFound(query.trim()));
    if (found.received) return setSaid(t.already(found.platformOrderId));
    setSaid(null);
    setQuery('');
    setOpened(found);
  }
  return (
    <div data-testid="stock-returns" className="flex flex-col gap-8">
      <dl data-testid="return-figures" className="grid grid-cols-4 gap-x-8 gap-y-4 max-lg:grid-cols-2">
        {(['away', 'saidBack', 'received', 'lost'] as const).map((k) => (
          <Figure key={k} label={t.figures[k]} tone={data.figures[k] > 0 && (k === 'saidBack' || k === 'lost') ? 'text-lacquer' : ''}>
            {formatCount(data.figures[k])}
          </Figure>
        ))}
      </dl>
      <div className="flex flex-col gap-4">
        <p className="max-w-[76ch]">{t.intro}</p>
        <form onSubmit={(e) => void find(e)} className="flex flex-wrap items-end gap-3">
          <label className="flex w-[300px] max-w-full flex-col gap-1.5">
            <span className="label-sm">{t.find}</span>
            <input type="text" value={query} onChange={(e) => (setQuery(e.target.value), setSaid(null))} placeholder={t.findHint} autoComplete="off" spellCheck={false} className="field" />
          </label>
          <button type="submit" className="btn-secondary">
            {t.open}
          </button>
          {said && (
            <p role="alert" className="pb-2 font-semibold text-lacquer">
              {said}
            </p>
          )}
        </form>
      </div>
      <div className="flex flex-col gap-3">
        <List title={t.waiting(formatCount(data.waiting.length))} empty={data.waiting.length === 0 ? t.none : null}>
          {data.waiting.slice(0, shown).map((r) => {
            const shop = shopOf(r.shopId);
            return (
              <li key={`${r.shopId}|${r.platformOrderId}`} data-testid="return-waiting" className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line py-3">
                {shop && <PlatformBadge platform={shop.platform} />}
                <span className="flex min-w-[260px] flex-1 flex-col">
                  <span className="font-semibold">
                    #{r.platformOrderId} <span className="font-normal text-muted">{t.why[r.status]}</span>
                  </span>
                  <span className="text-note text-muted">{[shop?.displayName, r.updatedAt && vnDate(r.updatedAt), whatOf(r)].filter(Boolean).join(' · ')}</span>
                  {r.backAt && <span className="text-note font-semibold text-lacquer">{t.backAt(vnDate(r.backAt))}</span>}
                  {r.counted && <span className="text-note text-muted">{t.counted}</span>}
                </span>
                <button type="button" className="btn-secondary min-h-9 px-4 text-sm" onClick={() => void all(r).catch(() => setSaid(vi.stock.failed))}>
                  {t.allGood}
                </button>
                <button type="button" className="btn-secondary min-h-9 px-4 text-sm" onClick={() => setOpened(r)}>
                  {t.some}
                </button>
              </li>
            );
          })}
        </List>
        <More left={data.waiting.length - shown} onMore={() => setShown((n) => n + PAGE)} />
      </div>
      {data.received.length > 0 && (
        <List title={t.received} empty={null}>
          {data.received.map((r) => {
            const sum = (of: 'sellable' | 'damaged' | 'missing') => r.lines.reduce((n, l) => n + l[of], 0);
            return (
              <li key={`${r.shopId}|${r.platformOrderId}`} className="flex min-h-11 items-center gap-4 border-b border-line py-2">
                <span className="min-w-0 flex-1 truncate">
                  #{r.platformOrderId} <span className="text-note text-muted">{[shopOf(r.shopId)?.displayName, vnDate(r.receivedAt), r.note].filter(Boolean).join(' · ')}</span>
                </span>
                <span className="shrink-0 text-note text-muted">{t.outcome(formatCount(sum('sellable')), formatCount(sum('damaged')), formatCount(sum('missing')))}</span>
              </li>
            );
          })}
        </List>
      )}
      {opened && <ReceiveDialog due={opened} nameOf={nameOf} onReceive={(lines, note) => receive(opened, lines, note)} onClose={() => setOpened(null)} />}
    </div>
  );
}

function ReceiveDialog({ due, nameOf, onReceive, onClose }: { due: Due; nameOf: (id: string) => string; onReceive: (lines: ReceivedLine[], note: string) => Promise<void>; onClose: () => void }) {
  const [text, setText] = useState(() => due.lines.map(() => ({ damaged: '0', missing: '0' })));
  const [note, setNote] = useState('');
  const [state, setState] = useState<'ready' | 'busy' | 'failed'>('ready');
  // What isn't damaged or missing is sellable: two numbers to type, and none left over.
  const lines = due.lines.map((l, i) => {
    const damaged = readCount(text[i]!.damaged) ?? NaN;
    const missing = readCount(text[i]!.missing) ?? NaN;
    return { goodsId: l.goodsId, damaged, missing, sellable: l.quantity - damaged - missing };
  });
  const bad = lines.some((l) => !(l.sellable >= 0));
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (bad || state === 'busy') return;
    setState('busy');
    try {
      await onReceive(lines, note);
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
      title={t.dialog(due.platformOrderId)}
      testId="return-dialog"
      footer={
        <>
          {state === 'failed' && (
            <p role="alert" className="mr-auto font-semibold text-lacquer">
              {vi.stock.failed}
            </p>
          )}
          <button type="button" className="btn-secondary min-h-11" onClick={onClose}>
            {vi.stock.cancel}
          </button>
          <button type="submit" form="return-form" className="btn-primary min-h-11" disabled={bad || state === 'busy'}>
            {t.save}
          </button>
        </>
      }
    >
      <form id="return-form" onSubmit={(e) => void submit(e)} className="flex flex-col gap-4 pb-1">
        {due.counted && <p>{t.counted}</p>}
        <div className="grid grid-cols-[minmax(0,1fr)_84px_84px_84px] items-center gap-x-3 gap-y-2">
          <span className="label-sm">{vi.stock.goods.columns.goods}</span>
          <span className="label-sm text-right">{t.sellable}</span>
          <span className="label-sm text-right">{t.damaged}</span>
          <span className="label-sm text-right">{t.missing}</span>
          {due.lines.map((l, i) => {
            const name = nameOf(l.goodsId);
            return (
              <div key={l.goodsId} className="contents">
                <span className="min-w-0 truncate" title={name}>
                  {formatCount(l.quantity)} × {name}
                </span>
                <span className={`text-right font-semibold tabular-nums ${lines[i]!.sellable >= 0 ? '' : 'text-lacquer'}`}>{Number.isNaN(lines[i]!.sellable) ? '' : formatCount(lines[i]!.sellable)}</span>
                {(['damaged', 'missing'] as const).map((k) => (
                  <input key={k} type="text" inputMode="numeric" aria-label={`${t[k]}: ${name}`} value={text[i]![k]} onFocus={(e) => e.target.select()} onChange={(e) => setText((all) => all.map((x, n) => (n === i ? { ...x, [k]: e.target.value } : x)))} className="field px-3 text-right tabular-nums" />
                ))}
              </div>
            );
          })}
        </div>
        <label className="flex flex-col gap-1.5">
          <span className="label-sm">{t.note}</span>
          <input type="text" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className="field" />
        </label>
      </form>
    </Dialog>
  );
}

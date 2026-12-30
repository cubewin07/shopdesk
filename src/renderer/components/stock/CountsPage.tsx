import { useState, type FormEvent } from 'react';
import type { CountLine, StockCount } from '../../../core/stock/counts';
import type { StockPage, StockRow } from '../../../core/stock/stock-page';
import { vi } from '../../i18n/vi';
import { useLive } from '../../state/useStock';
import { formatCount, vnDate, vnTime } from '../overview/format';
import { List } from '../overview/List';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Dialog } from '../ui/Dialog';
import { GoodsFinder } from './GoodsFinder';
import { numeric, readCount, td, th } from './parts';

const t = vi.stock.counts;
const readCounts = () => window.shopdesk.trade.counts();
const signed = (n: number) => (n === 0 ? '0' : `${n > 0 ? '+' : '−'}${formatCount(Math.abs(n))}`);

/** Rows copied from a sheet: a code, then how many. */
export function readPasted(text: string, rows: readonly StockRow[]): { found: { goodsId: string; counted: number }[]; missed: string[] } {
  const byCode = new Map(rows.filter((r) => r.parts.length === 0).flatMap((r) => [r.sku, r.barcode].filter(Boolean).map((c) => [c!.trim().toLocaleLowerCase(), r.id] as const)));
  const found: { goodsId: string; counted: number }[] = [];
  const missed: string[] = [];
  for (const line of text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const [, code = '', n = ''] = /^(.*?)[\t;,\s]+(\S+)$/.exec(line) ?? [];
    const goodsId = byCode.get(code.trim().toLocaleLowerCase());
    const counted = readCount(n);
    if (goodsId && counted !== null) found.push({ goodsId, counted });
    else missed.push(line);
  }
  return { found, missed };
}

/** Kho → Kiểm kho: what lies on the shelf against what should. Every number is kept as it is typed. */
export function CountsPage({ page }: { page: StockPage }) {
  const { data, failed, refresh } = useLive<StockCount[]>(readCounts);
  const [wrong, setWrong] = useState(false);
  if (!data) return failed ? <p role="alert" className="font-semibold text-lacquer">{vi.stock.unread}</p> : null;
  const open = data.find((c) => !c.doneAt);
  const done = data.filter((c) => c.doneAt);
  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      setWrong(false);
      await refresh();
    } catch {
      setWrong(true);
    }
  };
  return (
    <div data-testid="stock-counts" className="flex flex-col gap-9">
      {wrong && (
        <p role="alert" className="font-semibold text-lacquer">
          {vi.stock.failed}
        </p>
      )}
      {open ? (
        <OpenCount count={open} page={page} act={act} />
      ) : (
        <div className="flex max-w-[76ch] flex-col items-start gap-3">
          <p>{t.intro}</p>
          <button type="button" data-testid="count-start" className="btn-primary" onClick={() => void act(() => window.shopdesk.trade.startCount())}>
            {t.start}
          </button>
        </div>
      )}
      <List title={t.done} empty={done.length === 0 ? t.noneDone : null}>
        {done.map((c) => {
          const off = c.lines.filter((l) => l.counted !== l.expected);
          return (
            <li key={c.id} className="border-b border-line">
              <details>
                <summary className="flex min-h-11 cursor-pointer items-center gap-4 py-1.5">
                  <span className="w-[72px] shrink-0 font-semibold">{c.id}</span>
                  <span className="min-w-0 flex-1 truncate text-muted">{[`${vnDate(c.doneAt!)} ${vnTime(c.doneAt!)}`, c.note].filter(Boolean).join(' · ')}</span>
                  <span className="shrink-0 text-note text-muted">{t.summary(formatCount(c.lines.length), formatCount(off.length))}</span>
                </summary>
                <ul className="pb-3 pl-[88px]">
                  {off.map((l) => (
                    <li key={l.goodsId} className="flex justify-between gap-4 py-1">
                      <span className="min-w-0 truncate">{page.rows.find((r) => r.id === l.goodsId)?.name}</span>
                      <span className={`shrink-0 font-semibold tabular-nums ${l.counted < l.expected ? 'text-lacquer' : 'text-jade'}`}>{signed(l.counted - l.expected)}</span>
                    </li>
                  ))}
                </ul>
              </details>
            </li>
          );
        })}
      </List>
    </div>
  );
}

function OpenCount({ count, page, act }: { count: StockCount; page: StockPage; act: (fn: () => Promise<unknown>) => Promise<void> }) {
  const [asking, setAsking] = useState<'finish' | 'drop' | null>(null);
  const [pasting, setPasting] = useState(false);
  const [note, setNote] = useState('');
  const [fresh, setFresh] = useState<string | null>(null);
  const plain = page.rows.filter((r) => r.parts.length === 0);
  const off = count.lines.filter((l) => l.counted !== l.expected);
  const put = (goodsId: string, n: number | null) => act(() => window.shopdesk.trade.putCount(count.id, goodsId, n));
  const pick = (g: StockRow) => {
    const known = count.lines.find((l) => l.goodsId === g.id);
    setFresh(g.id);
    // Scanned piece after piece: each scan is one more.
    void put(g.id, (known?.counted ?? 0) + 1);
  };
  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-4">
        <div className="w-[380px] max-w-full">
          <GoodsFinder rows={plain} label={t.add} onPick={pick} />
        </div>
        <button type="button" className="btn-secondary" onClick={() => setPasting(true)}>
          {t.paste}
        </button>
        <span className="ml-auto flex gap-2.5">
          <button type="button" className="btn-quiet-danger" onClick={() => setAsking('drop')}>
            {t.drop}
          </button>
          <button type="button" data-testid="count-finish" className="btn-primary" disabled={count.lines.length === 0} onClick={() => setAsking('finish')}>
            {t.finish}
          </button>
        </span>
      </div>
      <p className="text-note text-muted">{t.scanHint}</p>
      {count.lines.length > 0 && (
        <table className="w-full table-fixed border-collapse">
          <thead>
            <tr className="border-b border-line text-left">
              <th className={th}>{vi.stock.goods.columns.goods}</th>
              <th className={`${th} w-[120px] ${numeric}`}>{t.expected}</th>
              <th className={`${th} w-[136px] ${numeric}`}>{t.counted}</th>
              <th className={`${th} w-[104px] ${numeric}`}>{t.off}</th>
              <th className={`${th} w-[72px]`}>
                <span className="sr-only">{t.remove}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {count.lines.map((l) => (
              <CountRow key={l.goodsId} line={l} fresh={fresh === l.goodsId} goods={page.rows.find((r) => r.id === l.goodsId)} onPut={(n) => put(l.goodsId, n)} />
            ))}
          </tbody>
        </table>
      )}
      <Dialog
        open={asking === 'finish'}
        onClose={() => setAsking(null)}
        title={t.finishTitle(count.id)}
        testId="count-finish-dialog"
        footer={
          <>
            <button type="button" className="btn-secondary min-h-11" onClick={() => setAsking(null)}>
              {vi.stock.cancel}
            </button>
            <button type="button" className="btn-primary min-h-11" onClick={() => void act(() => window.shopdesk.trade.finishCount(count.id, note)).then(() => setAsking(null))}>
              {t.finish}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-4 pb-1">
          <p>{t.finishBody(formatCount(count.lines.length), formatCount(off.length))}</p>
          <label className="flex flex-col gap-1.5">
            <span className="label-sm">{t.note}</span>
            <input type="text" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className="field" />
          </label>
        </div>
      </Dialog>
      <ConfirmDialog open={asking === 'drop'} tone="danger" title={t.dropTitle(count.id)} body={t.dropBody} confirmLabel={t.drop} cancelLabel={vi.stock.cancel} onConfirm={() => act(() => window.shopdesk.trade.dropCount(count.id))} onClose={() => setAsking(null)} />
      {pasting && <PasteDialog page={page} onClose={() => setPasting(false)} onPut={(found) => act(async () => {
        for (const f of found) await window.shopdesk.trade.putCount(count.id, f.goodsId, f.counted);
      })} />}
    </section>
  );
}

function CountRow({ line, goods, fresh, onPut }: { line: CountLine; goods: StockRow | undefined; fresh: boolean; onPut: (n: number | null) => Promise<void> }) {
  const [text, setText] = useState(String(line.counted));
  const [bad, setBad] = useState(false);
  const [seen, setSeen] = useState(line.counted);
  if (seen !== line.counted) {
    setSeen(line.counted);
    setText(String(line.counted));
  }
  const save = () => {
    const n = readCount(text);
    setBad(n === null);
    if (n !== null && n !== line.counted) void onPut(n);
  };
  const by = line.counted - line.expected;
  return (
    <tr data-testid="count-row" className={`border-b border-line ${fresh ? 'bg-cobalt-tint' : ''}`}>
      <td className={td}>
        <span className="block truncate font-semibold">{goods?.name}</span>
        <span className="text-note text-muted">{goods?.sku}</span>
      </td>
      <td className={`${td} ${numeric} text-muted`}>{formatCount(line.expected)}</td>
      <td className={td}>
        <input
          type="text"
          inputMode="numeric"
          aria-label={t.countOf(goods?.name ?? '')}
          aria-invalid={bad}
          value={text}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setText(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => e.key === 'Enter' && save()}
          className={`field w-full text-right font-semibold tabular-nums ${bad ? 'border-lacquer' : ''}`}
        />
      </td>
      <td className={`${td} ${numeric} font-semibold ${by < 0 ? 'text-lacquer' : by > 0 ? 'text-jade' : 'text-muted'}`}>{signed(by)}</td>
      <td className={`${td} text-right`}>
        <button type="button" aria-label={t.removeOf(goods?.name ?? '')} onClick={() => void onPut(null)} className="min-h-9 text-note font-semibold text-muted hover:text-lacquer">
          {t.remove}
        </button>
      </td>
    </tr>
  );
}

function PasteDialog({ page, onPut, onClose }: { page: StockPage; onPut: (found: { goodsId: string; counted: number }[]) => Promise<void>; onClose: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const { found, missed } = readPasted(text, page.rows);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (found.length === 0 || busy) return;
    setBusy(true);
    await onPut(found);
    onClose();
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={t.pasteTitle}
      testId="count-paste"
      footer={
        <>
          <button type="button" className="btn-secondary min-h-11" onClick={onClose}>
            {vi.stock.cancel}
          </button>
          <button type="submit" form="count-paste-form" className="btn-primary min-h-11" disabled={busy || found.length === 0}>
            {t.pasteAdd(formatCount(found.length))}
          </button>
        </>
      }
    >
      <form id="count-paste-form" onSubmit={(e) => void submit(e)} className="flex flex-col gap-3 pb-1">
        <label className="flex flex-col gap-1.5">
          <span className="label-sm">{t.pasteLabel}</span>
          <textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder={t.pasteExample} className="field py-2 font-mono text-sm" />
        </label>
        {missed.length > 0 && <p className="text-note font-semibold text-lacquer [overflow-wrap:anywhere]">{t.pasteMissed(formatCount(missed.length), missed.slice(0, 3).join('; '))}</p>}
      </form>
    </Dialog>
  );
}

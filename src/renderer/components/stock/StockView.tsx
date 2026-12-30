import { useState } from 'react';
import type { Shop } from '../../../core/domain';
import type { TransferSummary } from '../../../core/stock/transfer-file';
import { vi } from '../../i18n/vi';
import { useStock } from '../../state/useStock';
import { formatCount } from '../overview/format';
import { SegmentedControl } from '../ui/SegmentedControl';
import { CountsPage } from './CountsPage';
import { GoodsPage } from './GoodsPage';
import { LinksPage } from './LinksPage';
import { ListingsPage } from './ListingsPage';
import { ReturnsPage } from './ReturnsPage';
import { TransferDialog } from './TransferDialog';

const t = vi.stock;
export const STOCK_SECTIONS = ['goods', 'listings', 'counts', 'returns', 'links'] as const;
export type StockSection = (typeof STOCK_SECTIONS)[number];

/** Kho: one stock for every shop. */
export function StockView({ shops, startAt = 'goods', onOpenShop }: { shops: Shop[]; startAt?: StockSection; onOpenShop: (id: string) => void }) {
  const [section, setSection] = useState(startAt);
  const { data: page, failed, refresh } = useStock();
  const [chosen, setChosen] = useState<{ file: string; summary: TransferSummary } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function choose() {
    setProblem(null);
    try {
      const c = await window.shopdesk.stock.chooseTransfer();
      if (c && 'problem' in c) setProblem(t.transfer.unreadable(c.file));
      else setChosen(c);
    } catch {
      setProblem(t.failed);
    }
  }
  const counts = { goods: 0, counts: 0, returns: 0, listings: page?.toChange.length ?? 0, links: (page?.unknown.length ?? 0) + (page?.toCheck.length ?? 0) };
  const options = STOCK_SECTIONS.map((value) => ({ value, label: counts[value] > 0 ? `${t.sections[value]} ${formatCount(counts[value])}` : t.sections[value] }));
  return (
    <div data-testid="stock" className="mx-auto flex w-full max-w-[1320px] flex-col gap-6 px-10 pt-7 pb-12 max-xl:px-7">
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <h1 className="page-title">{vi.business.parts.stock}</h1>
        {page?.openedAt && <SegmentedControl testId="stock-section" ariaLabel={t.sectionLabel} value={section} options={options} onChange={setSection} />}
      </header>
      {problem && (
        <p role="alert" className="font-semibold text-lacquer">
          {problem}
        </p>
      )}
      {!page ? (
        failed ? (
          <p role="alert" className="font-semibold text-lacquer">
            {t.unread}{' '}
            <button type="button" className="underline underline-offset-4" onClick={() => void refresh()}>
              {t.retry}
            </button>
          </p>
        ) : (
          <div aria-busy="true" className="h-60 animate-pulse rounded-[20px] bg-line-soft motion-reduce:animate-none" />
        )
      ) : !page.openedAt ? (
        <section data-testid="stock-closed" className="flex max-w-[68ch] flex-col items-start gap-4 border-t border-line pt-5">
          <h2 className="section-title">{t.closed.title}</h2>
          <p>{t.closed.body}</p>
          <button type="button" data-testid="transfer-choose" className="btn-primary" onClick={() => void choose()}>
            {t.closed.choose}
          </button>
        </section>
      ) : (
        <>
          {section === 'goods' && <GoodsPage page={page} shops={shops} />}
          {section === 'listings' && <ListingsPage page={page} shops={shops} onOpenShop={onOpenShop} onLink={() => setSection('links')} />}
          {section === 'counts' && <CountsPage page={page} />}
          {section === 'returns' && <ReturnsPage page={page} shops={shops} />}
          {section === 'links' && <LinksPage page={page} shops={shops} />}
          {section === 'goods' && (
            <button type="button" className="self-start text-note font-semibold text-muted underline decoration-control underline-offset-4 hover:text-cobalt" onClick={() => void choose()}>
              {t.closed.again}
            </button>
          )}
        </>
      )}
      {chosen && <TransferDialog {...chosen} onClose={() => setChosen(null)} />}
    </div>
  );
}

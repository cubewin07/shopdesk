import { useCallback, useEffect, useState } from 'react';
import type { PriceList } from '../../../core/stock/types';
import type { Party, PartyEntry, PartyKind } from '../../../core/trade/types';
import { vi } from '../../i18n/vi';
import { useLive } from '../../state/useStock';
import { normalizeVi } from '../../text/normalize';
import { formatCount, formatVnd, vnDate, vnTime } from '../overview/format';
import { PartAction } from '../overview/PartPage';
import { More, numeric, PAGE, td, th } from '../stock/parts';
import { Drawer } from '../ui/Drawer';
import { DebtDialog, PartyDialog, PayDialog } from './PartyDialogs';
import { Fact, Loading, Unread } from './parts';

const t = vi.trade.party;

/** Suppliers or customers, those with a debt first. */
export function PartiesPage({ kind, priceLists }: { kind: PartyKind; priceLists: PriceList[] }) {
  const read = useCallback(() => window.shopdesk.trade.parties(kind), [kind]);
  const { data, failed } = useLive<Party[]>(read);
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [opened, setOpened] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  if (!data) return failed ? <Unread /> : <Loading />;
  const words = normalizeVi(query.trim()).split(/\s+/).filter(Boolean);
  const rows = data
    .filter((p) => (p.active || p.debt !== 0 || words.length > 0) && words.every((w) => normalizeVi(`${p.name} ${p.code} ${p.phone}`).includes(w)))
    .toSorted((a, b) => Math.abs(b.debt) - Math.abs(a.debt));
  const owed = data.reduce((n, p) => n + Math.max(0, p.debt), 0);
  const party = data.find((p) => p.id === opened);
  return (
    <div data-testid={`parties-${kind}`} className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <input type="search" aria-label={t.search[kind]} placeholder={t.search[kind]} value={query} onChange={(e) => (setQuery(e.target.value), setShown(PAGE))} className="field w-[320px] max-w-full" />
        <p data-testid="debt-total">
          <span className="text-muted">{t.total[kind]}</span> <strong className="font-semibold tabular-nums">{formatVnd(owed)}</strong>
        </p>
        <PartAction>
          <button type="button" className="btn-secondary" onClick={() => setAdding(true)}>
            {t.add[kind]}
          </button>
        </PartAction>
      </div>
      {rows.length === 0 ? (
        <p className="border-t border-line pt-3 text-muted">{words.length > 0 ? t.notFound(query.trim()) : t.none[kind]}</p>
      ) : (
        <table className="w-full table-fixed border-collapse">
          <thead>
            <tr className="border-b border-line text-left">
              <th className={th}>{t.name}</th>
              <th className={`${th} w-[160px]`}>{t.phone}</th>
              <th className={`${th} w-[130px]`}>{t.last}</th>
              <th className={`${th} w-[170px] ${numeric}`}>{t.debt[kind]}</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, shown).map((p) => (
              <tr key={p.id} data-testid="party-row" className="border-b border-line transition-colors hover:bg-paper">
                <td className={td}>
                  <button type="button" onClick={() => setOpened(p.id)} className="block w-full min-w-0 text-left hover:text-cobalt">
                    <span className="block truncate font-semibold">{p.name}</span>
                    <span className="block text-note text-muted">{[p.code, !p.active && t.inactive].filter(Boolean).join(' · ')}</span>
                  </button>
                </td>
                <td className={`${td} truncate tabular-nums`}>{p.phone}</td>
                <td className={`${td} text-muted tabular-nums`}>{p.lastAt && vnDate(p.lastAt)}</td>
                <td className={`${td} ${numeric} ${p.debt === 0 ? 'text-muted' : 'font-semibold'}`}>{formatVnd(p.debt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <More left={rows.length - shown} onMore={() => setShown((n) => n + PAGE)} />
      {party && <PartyDrawer key={party.id} party={party} priceLists={priceLists} onClose={() => setOpened(null)} />}
      {adding && <PartyDialog kind={kind} priceLists={priceLists} onSaved={setOpened} onClose={() => setAdding(false)} />}
    </div>
  );
}

/** One supplier or customer: what is owed and every line that made it so. */
function PartyDrawer({ party, priceLists, onClose }: { party: Party; priceLists: PriceList[]; onClose: () => void }) {
  const [entries, setEntries] = useState<PartyEntry[] | null>(null);
  const [asking, setAsking] = useState<'pay' | 'debt' | 'edit' | null>(null);
  const done = () => setAsking(null);
  // Read again whenever the list brings new figures.
  useEffect(() => void window.shopdesk.trade.entries(party.id).then(setEntries, () => setEntries([])), [party]);
  const list = priceLists.find((l) => l.id === party.priceListId);
  return (
    <Drawer
      open
      onClose={onClose}
      title={party.name}
      description={[party.code, party.phone].filter(Boolean).join(' · ')}
      width={520}
      testId="party-drawer"
      footer={
        <>
          <button type="button" className="btn-primary min-h-11 flex-1" onClick={() => setAsking('pay')}>
            {t.pay[party.kind]}
          </button>
          <button type="button" className="btn-secondary min-h-11" onClick={() => setAsking('edit')}>
            {t.change}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-7 pb-4">
        <div className="flex items-end justify-between gap-4">
          <p className="flex flex-col gap-1">
            <span className="label-sm">{party.debt < 0 ? t.ahead[party.kind] : t.debt[party.kind]}</span>
            <span data-testid="party-debt" className="font-display text-[30px] leading-none font-bold text-cobalt tabular-nums">
              {formatVnd(Math.abs(party.debt))}
            </span>
          </p>
          <button type="button" className="min-h-9 text-note font-semibold text-muted underline decoration-control underline-offset-4 hover:text-cobalt" onClick={() => setAsking('debt')}>
            {t.fixDebt}
          </button>
        </div>
        {(party.address || party.note || list) && (
          <ul className="border-t border-line">
            {party.address && <Fact label={t.address}>{party.address}</Fact>}
            {list && <Fact label={t.priceList}>{list.name}</Fact>}
            {party.note && <Fact label={t.note}>{party.note}</Fact>}
          </ul>
        )}
        <section className="flex flex-col gap-2">
          <h3 className="section-title text-xl">{t.history}</h3>
          {entries?.length === 0 && <p className="text-muted">{t.noHistory}</p>}
          {entries && entries.length > 0 && (
            <ul data-testid="party-entries" className="border-t border-line">
              {entries.map((e) => (
                <li key={e.id} className="grid grid-cols-[92px_1fr_auto_104px] items-baseline gap-3 border-b border-line py-2">
                  <span className="text-note text-muted tabular-nums">{`${vnDate(e.at)} ${vnTime(e.at)}`}</span>
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    {t.kinds[e.kind]} <span className="text-note text-muted">{[e.ref, e.note].filter(Boolean).join(' · ')}</span>
                  </span>
                  <span className={`text-right font-semibold tabular-nums ${e.amount < 0 ? 'text-jade' : ''}`}>{`${e.amount > 0 ? '+' : '−'}${formatCount(Math.abs(e.amount))}`}</span>
                  <span className="text-right text-muted tabular-nums">{formatCount(e.after)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      {asking === 'pay' && <PayDialog party={party} onClose={done} />}
      {asking === 'debt' && <DebtDialog party={party} onClose={done} />}
      {asking === 'edit' && <PartyDialog kind={party.kind} party={party} priceLists={priceLists} onClose={done} />}
    </Drawer>
  );
}

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { Shop } from '../../../core/domain';
import type { AppEvent } from '../../../core/events';
import { problemKey, type CaseState } from '../../../core/tracking/cases';
import type { ReceiptOutcome } from '../../../core/tracking/receipts';
import { RETURN_PAGE, type OrderSheetData } from '../../../shared/track';
import { vi } from '../../i18n/vi';
import { useLive } from '../../state/useStock';
import { SumLine } from '../money/reconcile/Rows';
import { shortDate } from '../money/reconcile/text';
import { formatCount, formatVnd } from '../overview/format';
import { shopLabel } from '../shop-display';
import { Drawer } from '../ui/Drawer';
import { chargeName, claimText, leftUntil, moment, problemText, undecidedText } from './text';

const t = vi.track;
const s = t.sheet;
const LOOK_AGAIN: ReadonlySet<AppEvent['type']> = new Set(['returns.changed', 'orders.synced']);

interface DrawerProps {
  opened: { shopId: string; platformOrderId: string } | null;
  shops: Shop[];
  onClose: () => void;
  onChanged: () => Promise<void>;
  onOpenShop: (shopId: string) => void;
}

/** Everything known about one order, each fact with whose word it is (order-tracking design §2). */
export function OrderDrawer({ opened, shops, onClose, onChanged, onOpenShop }: DrawerProps) {
  const [shopId, id] = [opened?.shopId ?? '', opened?.platformOrderId ?? ''];
  const read = useCallback(async () => (id ? window.shopdesk.track.order(shopId, id) : null), [shopId, id]);
  const { data, refresh } = useLive<OrderSheetData | null>(read, LOOK_AGAIN);
  const order = data?.platformOrderId === id && data.shopId === shopId ? data : null;
  const shop = shops.find((x) => x.id === shopId);
  const again = async () => void (await Promise.all([refresh(), onChanged()]));
  const about = [shop && shopLabel(shop, shops), order?.placedAt && s.placed(shortDate(order.placedAt)), order?.what].filter(Boolean).join(', ');
  return (
    <Drawer open={opened !== null} onClose={onClose} title={s.title(id)} description={about} width={720} testId="track-order-sheet" footer={order && <Actions key={id} order={order} onDone={again} />}>
      {order && (
        <div className="flex flex-col gap-7 pb-2">
          <Wrong order={order} />
          <Says order={order} onOpen={shop?.platform === 'shopee' ? () => (onClose(), onOpenShop(shopId), void window.shopdesk.browser.navigate(shopId, { kind: 'go', url: RETURN_PAGE }).catch(() => undefined)) : null} />
          <Money order={order} />
          <Goods key={id} order={order} onDone={again} />
          <Part title={s.cash}>
            <p className="max-w-[64ch] text-quiet">{s.cashUnknown}</p>
          </Part>
        </div>
      )}
    </Drawer>
  );
}

function Part({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="font-display text-[18px] font-bold text-cobalt">{title}</h3>
      {note && <p className="text-note text-muted">{note}</p>}
      {children}
    </section>
  );
}

function Wrong({ order: o }: { order: OrderSheetData }) {
  const list = (title: string, problems: OrderSheetData['problems'], bad: boolean) =>
    problems.length > 0 && (
      <Part title={title}>
        <ul className="border-t border-line">
          {problems.map((p) => (
            <li key={problemKey(p)} className="flex items-baseline justify-between gap-4 border-b border-line py-2.5">
              <span className={bad ? 'font-semibold' : 'text-quiet'}>
                {problemText(p)}
                {p.by && <span className="block text-note font-normal text-muted">{`${s.by(moment(p.by))}, ${leftUntil(p.by, Date.now())}`}</span>}
              </span>
              {p.amount !== null && p.amount !== 0 && <span className={`font-bold whitespace-nowrap tabular-nums ${bad ? 'text-lacquer' : ''}`}>{formatVnd(Math.abs(p.amount))}</span>}
            </li>
          ))}
        </ul>
      </Part>
    );
  return (
    <>
      {list(s.wrong, o.problems, true)}
      {list(s.settledTitle, o.settled, false)}
      {o.problems.length + o.settled.length === 0 && <p className="font-semibold">{t.stages[o.stage]}</p>}
      {o.case && o.case.recovered > 0 && <p className="font-semibold text-jade">{t.recovered(formatVnd(o.case.recovered))}</p>}
      {o.case?.note && <p className="text-quiet">{o.case.note}</p>}
      {o.undecided.length > 0 && (
        <ul className="text-note font-semibold text-turmeric">
          {o.undecided.map((u) => (
            <li key={u}>{t.unclear(undecidedText(u))}</li>
          ))}
        </ul>
      )}
    </>
  );
}

function Says({ order: o, onOpen }: { order: OrderSheetData; onOpen: (() => void) | null }) {
  return (
    <Part title={s.says} note={s.saysNote}>
      <dl className="border-t border-line">
        <SumLine label={s.status} value={o.status ? vi.orderStatus[o.status] : s.noStatus} />
        {o.returns.length === 0 && <SumLine label={s.return} value={s.noReturn} tone="muted" />}
      </dl>
      {o.returns.map((r) => (
        <div key={r.key} className="border-t border-line pt-1.5">
          <dl>
            <SumLine label={[s[r.kind], r.code].filter(Boolean).join(' ')} value={r.stage === 'unknown' && r.hint ? r.hint : s.platformStages[r.stage]} />
            {r.reason && <SumLine label={s.reason} value={r.reason} />}
            {r.refund !== null && <SumLine label={s.refund} value={formatVnd(r.refund)} />}
            {r.compensation ? <SumLine label={s.compensation} value={formatVnd(r.compensation)} /> : null}
          </dl>
          {r.history.length > 1 && <p className="text-note text-muted">{r.history.map((h) => s.history(shortDate(h.seenAt), s.platformStages[h.stage])).join('; ')}</p>}
        </div>
      ))}
      {onOpen && o.returns.length > 0 && (
        <button type="button" className="btn-secondary mt-1 self-start" onClick={onOpen}>
          {s.open}
        </button>
      )}
    </Part>
  );
}

function Money({ order: o }: { order: OrderSheetData }) {
  const days = [...Map.groupBy(o.charges, (c) => c.settlementKey).entries()].map(([key, charges]) => ({ key, at: charges[0]!.settledAt, charges, net: charges.reduce((n, c) => n + c.amount, 0) }));
  return (
    <Part title={s.money} note={o.moneyAskedAt ? s.readAt(moment(o.moneyAskedAt)) : undefined}>
      {o.paid === null && <p className="border-t border-line pt-2.5 text-quiet">{s.noMoney}</p>}
      {o.paid !== null && days.length === 0 && <p className="text-note text-muted">{s.onlySum}</p>}
      {days.map((d) => (
        <dl key={d.key} className="border-t border-line pt-1.5">
          <dt className="text-note text-muted">{shortDate(d.at)}</dt>
          {d.charges.map((c, i) => (
            <SumLine key={i} label={chargeName(c)} value={formatVnd(c.amount)} />
          ))}
          {days.length > 1 && <SumLine strong label={vi.money.reconcile.sheet.linePaid} value={formatVnd(d.net)} />}
        </dl>
      ))}
      {o.paid !== null && (
        <dl className="border-t-2 border-line">
          <SumLine label={days.length > 1 ? s.totalNow : s.total} value={formatVnd(o.paid)} strong />
          {o.allowed > 0 && o.returned && <SumLine label={s.allowed} value={formatVnd(-o.allowed)} tone="muted" />}
        </dl>
      )}
    </Part>
  );
}

function Goods({ order: o, onDone }: { order: OrderSheetData; onDone: () => Promise<void> }) {
  const [note, setNote] = useState('');
  const [state, setState] = useState<'ready' | 'busy' | 'failed'>('ready');
  if (!o.returned) {
    return (
      <Part title={s.goods}>
        <p className="border-t border-line pt-2.5 text-quiet">{o.undecided.includes('return_unknown') ? s.goodsUnknown : s.goodsNone}</p>
      </Part>
    );
  }
  const run = async (act: () => Promise<unknown>) => {
    setState('busy');
    try {
      await act();
      await onDone();
      setState('ready');
    } catch {
      setState('failed');
    }
  };
  const mark = (outcome: ReceiptOutcome) => void run(() => window.shopdesk.track.receive(o.shopId, o.platformOrderId, outcome, note));
  const backAt = o.returns.flatMap((r) => r.goodsBackAt ?? []).toSorted()[0];
  const busy = state === 'busy';
  // Back before ShopDesk followed the shop: nobody has to say so, but they can.
  const canSay = o.awaitsGoods || o.undecided.includes('back_before');
  return (
    <Part title={s.goods}>
      <dl className="border-t border-line">
        <SumLine label={s.carrier} value={backAt ? shortDate(backAt) : s.carrierNo} />
        <SumLine label={s.shopSays} value={o.receipt ? `${s.outcomes[o.receipt.outcome]}, ${shortDate(o.receipt.at)}` : s.notSaid} tone={o.receipt ? 'plain' : 'muted'} />
      </dl>
      {o.receipt?.note && <p className="text-quiet">{o.receipt.note}</p>}
      {canSay && (
        <div className="flex flex-col gap-3 border-t border-line pt-3">
          <input type="text" maxLength={500} aria-label={s.note} placeholder={s.note} value={note} onChange={(e) => setNote(e.target.value)} className="field" />
          <div className="flex flex-wrap gap-2.5">
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => mark('good')}>
              {t.allGood}
            </button>
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => mark('damaged')}>
              {s.damaged}
            </button>
            {o.receipt?.outcome !== 'missing' && (
              <button type="button" className="btn-secondary" disabled={busy} onClick={() => mark('missing')}>
                {s.missing}
              </button>
            )}
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-2.5 pt-1">
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => void run(() => window.shopdesk.track.addPhotos(o.shopId, o.platformOrderId))}>
          {s.addPhotos}
        </button>
        {o.photos > 0 && (
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => void run(() => window.shopdesk.track.openPhotos(o.shopId, o.platformOrderId))}>
            {s.openPhotos(formatCount(o.photos))}
          </button>
        )}
      </div>
      {state === 'failed' && (
        <p role="alert" className="font-semibold text-lacquer">
          {t.failed}
        </p>
      )}
    </Part>
  );
}

/** The owner asks the platform. ShopDesk gives the words, and remembers that it was done. */
function Actions({ order: o, onDone }: { order: OrderSheetData; onDone: () => Promise<void> }) {
  const [copied, setCopied] = useState(false);
  const [state, setState] = useState<'ready' | 'busy' | 'failed'>('ready');
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1_500);
    return () => clearTimeout(timer);
  }, [copied]);
  const settle = async (to: CaseState | null) => {
    setState('busy');
    try {
      await window.shopdesk.track.settle(o.shopId, o.platformOrderId, to, '');
      await onDone();
      setState('ready');
    } catch {
      setState('failed');
    }
  };
  if (o.problems.length + o.settled.length === 0 && !o.case) return null;
  const busy = state === 'busy';
  return (
    <>
      {state === 'failed' && (
        <p role="alert" className="font-semibold text-lacquer">
          {t.failed}
        </p>
      )}
      {o.problems.length + o.settled.length > 0 && (
        <button type="button" className="btn-secondary mr-auto" onClick={() => void navigator.clipboard.writeText(claimText(o)).then(() => setCopied(true))}>
          {copied ? s.copied : s.copy}
        </button>
      )}
      {o.problems.length > 0 && (
        <>
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => void settle('accepted')}>
            {s.accept}
          </button>
          {o.problems.some((p) => p.kind !== 'reply_due') && (
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void settle('claimed')}>
              {s.claim}
            </button>
          )}
        </>
      )}
      {o.problems.length === 0 && o.case && (
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => void settle(null)}>
          {s.undo}
        </button>
      )}
    </>
  );
}

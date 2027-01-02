import { useCallback, useState } from 'react';
import type { Shop } from '../../../core/domain';
import type { AppEvent } from '../../../core/events';
import { vnDate } from '../../../core/stats/period';
import { TRACK_TABS, type TrackedOrder, type TrackPage, type TrackTab } from '../../../core/tracking/tracking';
import { vi } from '../../i18n/vi';
import { useLive } from '../../state/useStock';
import { formatCount, formatVnd } from '../overview/format';
import { List } from '../overview/List';
import { PartAction, PartPage } from '../overview/PartPage';
import { shopLabel } from '../shop-display';
import { More, PAGE } from '../stock/parts';
import { Select } from '../ui/Select';
import { OrderDrawer } from './OrderDrawer';
import { OrderRow } from './OrderRow';
import { groupOf, GROUPS, moment } from './text';

const t = vi.track;
const LOOK_AGAIN: ReadonlySet<AppEvent['type']> = new Set(['returns.changed', 'stock.changed', 'orders.synced', 'import.done', 'shop.added', 'shop.removed', 'shop.updated']);
/** Returns are read every half hour. After this long without a read the page says so. */
const LATE_MS = 2 * 3_600_000;
const MONTHS = 6;

export interface OpenedOrder {
  shopId: string;
  platformOrderId: string;
}

/** This month and the ones before it, `YYYY-MM`. */
function months(now: number): string[] {
  const [y, m] = vnDate(now).split('-').map(Number) as [number, number];
  return Array.from({ length: MONTHS }, (_, i) => new Date(Date.UTC(y, m - 1 - i, 1)).toISOString().slice(0, 7));
}
export const monthName = (month: string): string => t.monthOf(String(Number(month.slice(5))), month.slice(0, 4));

/** Tổng quan → Theo dõi đơn: which orders went wrong between shipping and money in hand (order-tracking design §6). */
export function TrackView({ shops, onOpenShop, startAt = null }: { shops: Shop[]; onOpenShop: (shopId: string) => void; /** The order a notification was about. */ startAt?: OpenedOrder | null }) {
  const [tab, setTab] = useState<TrackTab>('todo');
  const [shopId, setShopId] = useState('');
  const [month, setMonth] = useState('');
  const [opened, setOpened] = useState<OpenedOrder | null>(startAt);
  const [shown, setShown] = useState(PAGE);
  const read = useCallback(() => window.shopdesk.track.page({ ...(shopId && { shopId }), ...(month && { month }) }), [shopId, month]);
  const { data, failed, refresh } = useLive<TrackPage>(read, LOOK_AGAIN);
  // Every shop's name also when one is picked, for the filter.
  const [followed, setFollowed] = useState<string[]>([]);
  if (data && !shopId && data.shops.length !== followed.length) setFollowed(data.shops.map((s) => s.shopId));
  const nameOf = (id: string) => {
    const shop = shops.find((s) => s.id === id);
    return shop ? shopLabel(shop, shops) : '';
  };
  const choose = (next: TrackTab) => {
    setTab(next);
    setShown(PAGE);
  };
  const options = TRACK_TABS.map((value) => ({ value, label: data ? t.tab(t.tabs[value], formatCount(data.counts[value])) : t.tabs[value] }));
  return (
    <PartPage testId="track" title={vi.business.parts.track} sections={{ testId: 'track-tab', label: t.tabsLabel, value: tab, options, onChange: choose }}>
      <PartAction>
        {followed.length > 1 && (
          <Select aria-label={t.shop} data-testid="track-shop" value={shopId} onChange={(e) => setShopId(e.target.value)}>
            <option value="">{t.everyShop}</option>
            {followed.map((id) => (
              <option key={id} value={id}>
                {nameOf(id)}
              </option>
            ))}
          </Select>
        )}
        {tab !== 'todo' && (
          <Select aria-label={t.month} data-testid="track-month" value={month} onChange={(e) => setMonth(e.target.value)}>
            <option value="">{t.everyMonth}</option>
            {months(Date.now()).map((m) => (
              <option key={m} value={m}>
                {monthName(m)}
              </option>
            ))}
          </Select>
        )}
      </PartAction>
      {failed && (
        <p role="alert" className="font-semibold text-lacquer">
          {t.unread}
        </p>
      )}
      {data && <Freshness page={data} nameOf={nameOf} />}
      {data && <Orders tab={tab} page={data} shops={shops} shown={shown} onMore={() => setShown((n) => n + PAGE)} onOpen={setOpened} />}
      {data && tab === 'done' && data.lost.length > 0 && <Lost page={data} nameOf={nameOf} />}
      <OrderDrawer opened={opened} shops={shops} onClose={() => setOpened(null)} onChanged={refresh} onOpenShop={onOpenShop} />
    </PartPage>
  );
}

/** Whatever wasn't read is said first: an empty list means nothing without it. */
function Freshness({ page, nameOf }: { page: TrackPage; nameOf: (id: string) => string }) {
  const never = page.shops.filter((s) => !s.readAt).map((s) => nameOf(s.shopId));
  const late = page.shops.filter((s) => s.readAt && Date.now() - Date.parse(s.readAt) > LATE_MS);
  if (never.length + late.length + page.unchecked.length === 0) return null;
  return (
    <div data-testid="track-freshness" className="flex max-w-[84ch] flex-col gap-1 text-note">
      {never.length > 0 && <p className="font-semibold text-turmeric">{t.neverRead(never.join(', '))}</p>}
      {late.map((s) => (
        <p key={s.shopId} className="font-semibold text-turmeric">
          {t.readLate(nameOf(s.shopId), moment(s.readAt!))}
        </p>
      ))}
      {page.unchecked.length > 0 && <p className="text-muted">{t.unchecked(page.unchecked.map(nameOf).join(', '))}</p>}
    </div>
  );
}

interface OrdersProps {
  tab: TrackTab;
  page: TrackPage;
  shops: Shop[];
  shown: number;
  onMore: () => void;
  onOpen: (o: TrackedOrder) => void;
}

function Orders({ tab, page, shops, shown, onMore, onOpen }: OrdersProps) {
  const orders = page.orders[tab];
  const rows = (list: readonly TrackedOrder[]) => list.map((o) => <OrderRow key={`${o.shopId}|${o.platformOrderId}`} order={o} shops={shops} onOpen={() => onOpen(o)} />);
  if (orders.length === 0) return <p className="border-t border-line pt-4 text-muted">{t.empty[tab]}</p>;
  if (tab === 'todo') {
    return (
      <div className="flex flex-col gap-8">
        {GROUPS.map((g) => {
          const mine = orders.filter((o) => groupOf(o) === g);
          return mine.length > 0 && (
            <List key={g} title={t.tab(t.groups[g], `(${formatCount(mine.length)})`)} empty={null}>
              {rows(mine)}
            </List>
          );
        })}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <p className="max-w-[84ch] text-muted">
        {t.about[tab]}
        {tab === 'awaiting' && page.moneyUnread > 0 && ` ${t.moneyUnread(formatCount(page.moneyUnread))}`}
      </p>
      <ul className="border-t border-line">{rows(orders.slice(0, shown))}</ul>
      <More left={orders.length - shown} onMore={onMore} />
    </div>
  );
}

/** What was let go, so that a charge that keeps coming back stands out. */
function Lost({ page, nameOf }: { page: TrackPage; nameOf: (id: string) => string }) {
  return (
    <List title={t.lost.title} note={t.lost.note} empty={null}>
      {page.lost.map((l) => (
        <li key={`${l.shopId}|${l.month}|${l.kind}|${l.label}`} data-testid="track-lost" className="flex items-baseline gap-4 border-b border-line py-2.5">
          <span className="min-w-0 flex-1">
            <span className="font-semibold">{l.label ? t.named(t.problems[l.kind], l.label) : t.problems[l.kind]}</span>
            <span className="block text-note text-muted">{`${nameOf(l.shopId)}, ${monthName(l.month).toLowerCase()}, ${t.lost.orders(formatCount(l.orders))}`}</span>
          </span>
          <span className="font-bold whitespace-nowrap tabular-nums">{formatVnd(l.amount)}</span>
        </li>
      ))}
    </List>
  );
}

import type { Shop } from '../../../core/domain';
import type { TrackedOrder } from '../../../core/tracking/tracking';
import { vi } from '../../i18n/vi';
import { shortDate } from '../money/reconcile/text';
import { MoneyRow } from '../money/reconcile/Rows';
import { formatCount, formatVnd } from '../overview/format';
import { shopLabel } from '../shop-display';
import { firstOf, leftUntil, problemText, undecidedText } from './text';

const t = vi.track;
/** A deadline this near is said in red. */
const NEAR_MS = 24 * 3_600_000;

/** One order in one line: whose it is, what is the matter, and how much or how long. */
export function OrderRow({ order: o, shops, onOpen }: { order: TrackedOrder; shops: Shop[]; onOpen: () => void }) {
  const shop = shops.find((s) => s.id === o.shopId);
  const now = Date.now();
  const beside = [shop && shopLabel(shop, shops), o.placedAt && t.sheet.placed(shortDate(o.placedAt))].filter(Boolean).join(', ');
  const common = { shop, title: `#${o.platformOrderId}`, beside, onOpen, testId: 'track-order' };
  if (o.tab === 'todo') {
    const p = firstOf(o);
    const more = o.problems.length - 1;
    const says = (
      <>
        {problemText(p)}
        {more > 0 && ` ${t.more(formatCount(more))}`}
        <span className="block text-muted">{o.what}</span>
      </>
    );
    const money = p.amount ? formatVnd(Math.abs(p.amount)) : null;
    if (p.kind === 'reply_due') return <MoneyRow {...common} says={says} amount={leftUntil(p.by!, now)} under={money} tone={Date.parse(p.by!) - now < NEAR_MS ? 'bad' : 'plain'} />;
    return <MoneyRow {...common} says={says} amount={money ?? ''} under={null} />;
  }
  return <MoneyRow {...common} says={<Quiet order={o} />} amount={o.paid === null ? '–' : formatVnd(o.paid)} under={o.sales === null ? null : `${vi.money.reconcile.sheet.sales} ${formatVnd(o.sales)}`} />;
}

function Quiet({ order: o }: { order: TrackedOrder }) {
  const unclear = (o.tab === 'done' || o.undecided.includes('not_read')) && o.case?.state !== 'accepted' && o.undecided.length > 0;
  const said =
    o.case?.state === 'accepted' && o.settled.length > 0
      ? `${t.accepted}: ${o.settled.map(problemText).join(', ')}`
      : o.case?.state === 'claimed' && o.settled.length > 0
        ? t.claimed(shortDate(o.case.at))
        : o.case && o.case.recovered > 0
          ? t.recovered(formatVnd(o.case.recovered))
          : unclear
            ? t.unclear(undecidedText(o.undecided[0]!))
            : t.stages[o.stage];
  return (
    <>
      <span className={unclear ? 'text-turmeric' : ''}>{said}</span>
      <span className="block text-muted">{o.what}</span>
    </>
  );
}

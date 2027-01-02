import { useCallback, type ReactNode } from 'react';
import type { AppEvent } from '../../../core/events';
import type { OrderStory as Story } from '../../../core/orders/order-story';
import type { OrderRef } from '../../../core/orders/prep-store';
import { vi } from '../../i18n/vi';
import { useLive } from '../../state/useStock';
import { formatCount, formatVnd, vnDate, vnTime } from '../overview/format';

const t = vi.orders.story;
const LOOK_AGAIN: ReadonlySet<AppEvent['type']> = new Set(['order.updated', 'orders.synced', 'returns.changed', 'stock.changed', 'import.done']);

export interface StoryLinks {
  onOpenLinks: () => void;
  onOpenReturns: () => void;
  onOpenTracking: (order: OrderRef) => void;
}

/** How far an order is, and where its goods and money are (order-work design). What isn't known is said as such. */
export function OrderStory({ order, links }: { order: OrderRef; links?: StoryLinks }) {
  const { shopId, platformOrderId } = order;
  const read = useCallback(async () => ({ of: platformOrderId, story: await window.shopdesk.orderWork.story(shopId, platformOrderId) }), [shopId, platformOrderId]);
  const { data } = useLive(read, LOOK_AGAIN);
  const story = data?.of === platformOrderId ? data.story : null;
  if (!story) return null;
  const track = story.tracked && links ? { label: t.openTracking, onClick: () => links.onOpenTracking({ shopId, platformOrderId }) } : null;
  const toReceive = story.stock.state === 'taken' && ['unknown', 'coming', 'said_back'].includes(story.back.state);
  return (
    <section data-testid="order-story" className="space-y-3">
      <h3 className="label-sm">{t.title}</h3>
      <ol className="flex">
        {story.steps.map((s) => (
          <li key={s.kind} data-testid={`step-${s.kind}`} className={`min-w-0 flex-1 border-t-[3px] pt-2 pr-2 text-sm ${s.done ? 'border-cobalt font-semibold text-ink' : 'border-line text-muted'}`}>
            {t.steps[s.kind]}
            <span className="sr-only">{`, ${s.done ? t.done : t.notYet}`}</span>
            {s.at && <span className="block text-xs font-normal text-muted tabular-nums">{s.kind === 'placed' ? `${vnTime(s.at)}, ${vnDate(s.at)}` : vnDate(s.at)}</span>}
          </li>
        ))}
      </ol>
      <dl className="border-t border-line text-sm">
        <Line label={t.stock} action={story.stock.unlinked && links ? { label: t.openLinks, onClick: links.onOpenLinks } : null}>
          {stockText(story.stock)}
        </Line>
        <Line label={t.money} action={story.money.state === 'later' ? null : track}>
          {moneyText(story.money)}
        </Line>
        <Line label={t.back} action={story.back.state === 'none' || story.back.state === 'unread' ? null : (track ?? (toReceive && links ? { label: t.openReturns, onClick: links.onOpenReturns } : null))}>
          {backText(story.back)}
        </Line>
      </dl>
    </section>
  );
}

function Line({ label, action, children }: { label: string; action: { label: string; onClick: () => void } | null; children: ReactNode }) {
  return (
    <div className="flex items-baseline gap-3 border-b border-line py-2.5">
      <dt className="w-[72px] shrink-0 text-muted">{label}</dt>
      <dd className="min-w-0 flex-1 text-ink [overflow-wrap:anywhere]">{children}</dd>
      {action && (
        <dd className="shrink-0">
          <button type="button" onClick={action.onClick} className="font-semibold text-cobalt hover:underline">
            {action.label}
          </button>
        </dd>
      )}
    </div>
  );
}

function stockText({ state, lines, unlinked }: Story['stock']): string {
  const what = lines.map((l) => `${formatCount(l.quantity)} × ${l.name}`).join(', ');
  const says = (state === 'held' || state === 'taken') && what ? t.stockSays[state](what) : unlinked ? null : state === 'held' || state === 'taken' ? t.stockSays.none : t.stockSays[state];
  return [says, unlinked && t.stockSays.unlinked].filter(Boolean).join('. ');
}

function moneyText({ state, paid, at, dueAt }: Story['money']): string {
  if (state === 'paid') return paid! < 0 ? t.moneySays.charged(formatVnd(-paid!)) : t.moneySays.paid(formatVnd(paid!));
  const says = state === 'waiting' ? t.moneySays.waiting(vnDate(at!)) : t.moneySays[state];
  return dueAt ? `${says}, ${t.moneySays.due(vnDate(dueAt))}` : says;
}

function backText({ state, at, outcome }: Story['back']): string {
  if (state === 'received') return t.backSays.received[outcome!](vnDate(at!));
  return state === 'said_back' ? t.backSays.said_back(vnDate(at!)) : t.backSays[state];
}

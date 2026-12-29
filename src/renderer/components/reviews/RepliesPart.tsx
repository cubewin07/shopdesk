import { useEffect, useState } from 'react';
import type { Shop } from '../../../core/domain';
import type { AskedChat, QuestionCounts } from '../../../core/stats/questions';
import type { ReplyFigures } from '../../../core/stats/sources';
import type { QuestionTopic } from '../../../core/stats/topic-names';
import type { RepliesView, ServiceQuery } from '../../../shared/ipc';
import { vi } from '../../i18n/vi';
import { useQuestions, useReplies, useServiceSettings, useWaiting } from '../../state/useService';
import { formatWhen } from '../orders/format';
import { formatCount, formatPct } from '../overview/format';
import { List, ShareBar } from '../overview/List';
import { PlatformBadge } from '../PlatformBadge';
import { shopLabel } from '../shop-display';
import { Drawer } from '../ui/Drawer';
import { AskedChart } from './AskedChart';
import { formatWait } from '../overview/format';
import { specOf } from './period';
import type { CarePartProps } from './part';

const t = vi.care;
/** As many as the app sends at once. */
const ASKED_CHATS_SHOWN = 100;
const wait = (ms: number | null) => (ms === null ? '–' : formatWait(ms));

/** How fast buyers are answered, who still waits, when they ask and what about (overview-money design §4). */
export function RepliesPart({ shops, allShops, period, onOpenConversation }: CarePartProps) {
  const q: ServiceQuery = { period: specOf(period), shopIds: shops.map((s) => s.id) };
  const report = useReplies(q);
  if (!report) return null;
  return (
    <>
      <Summary report={report} shops={shops} during={t.during[period.kind]} />
      <Waiting shops={shops} onOpenConversation={onOpenConversation} />
      {report.total && report.total.figures.asked > 0 && <AskedChart report={report} />}
      {shops.length > 1 && report.total && <ByShop report={report} shops={shops} />}
      {report.total && <Questions q={q} allShops={allShops} onOpenConversation={onOpenConversation} />}
    </>
  );
}

function Summary({ report, shops, during }: { report: RepliesView; shops: Shop[]; during: string }) {
  const { total } = report;
  if (!total) return <p data-testid="replies-unread" className="border-t border-line pt-3 text-muted">{t.unread}</p>;
  const f = total.figures;
  const names = shops.filter((s) => f.unread?.includes(s.id)).map((s) => shopLabel(s, shops));
  const by = (who: { answered: number; medianMs: number | null }) => ({ value: formatCount(who.answered), note: who.medianMs === null ? null : t.usually(formatWait(who.medianMs)) });
  const figures: { id: keyof typeof t.figures; value: string; note: string | null }[] = [
    { id: 'received', value: formatCount(total.received), note: null },
    { id: 'usual', value: wait(f.medianMs), note: null },
    { id: 'average', value: wait(f.averageMs), note: null },
    { id: 'claude', ...by(f.claude) },
    { id: 'people', ...by(f.people) },
  ];
  return (
    <section className="flex flex-col gap-4">
      <p data-testid="replies-headline" className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        {f.asked === 0 ? (
          <span className="text-muted">{t.noneAsked}</span>
        ) : (
          <>
            <strong className="font-display text-[40px] leading-none font-bold text-cobalt tabular-nums">{t.headline(formatPct(f.answered / f.asked))}</strong>
            <span className="text-muted">{`${t.ofAsked(formatCount(f.asked))} ${during}`}</span>
          </>
        )}
      </p>
      <dl className="flex flex-wrap gap-x-10 gap-y-4 border-y border-line py-3.5">
        {figures.map((x) => (
          <div key={x.id} data-testid={`replies-${x.id}`} className="flex flex-col gap-0.5">
            <dt className="text-[13.5px] text-muted">{t.figures[x.id]}</dt>
            <dd className="text-[18px] font-bold tabular-nums">
              {x.value}
              {x.note && <span className="ml-2 text-[13.5px] font-normal text-muted">{x.note}</span>}
            </dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-col gap-1 text-[13.5px] text-muted">
        {f.completeFrom && <p className="font-semibold text-turmeric">{t.since(formatWhen(f.completeFrom))}</p>}
        {names.length > 0 && <p className="font-semibold text-turmeric">{t.unreadShops(names.join(', '))}</p>}
        <p className="max-w-[90ch]">{t.rule}</p>
      </div>
    </section>
  );
}

/** A clock for "chờ 45 phút", which must not stand still while nothing else happens. */
function useMinute(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return Math.max(now, Date.now());
}

/** Whatever period the page shows, this is about now. */
function Waiting({ shops, onOpenConversation }: { shops: Shop[]; onOpenConversation?: (id: string) => void }) {
  const waiting = useWaiting();
  const minutes = useServiceSettings()?.waitMinutes;
  const now = useMinute();
  if (!waiting || !minutes) return null;
  const here = waiting.flatMap((w) => {
    const shop = shops.find((s) => s.id === w.shopId);
    return shop ? [{ ...w, shop }] : [];
  });
  return (
    <div data-testid="replies-waiting" className="flex flex-col gap-2">
      <List title={t.waiting.title(t.settings.waits[minutes])} empty={here.length === 0 ? t.waiting.none : null}>
        {here.map((w) => (
          <li key={w.conversationId} className="border-b border-line">
            <button type="button" data-testid={`waiting-${w.conversationId}`} onClick={() => onOpenConversation?.(w.conversationId)} className="flex min-h-11 w-full items-center gap-3 py-1.5 text-left hover:text-cobalt">
              <PlatformBadge platform={w.shop.platform} />
              <span className="min-w-0 flex-1 truncate font-semibold">{w.buyerName || t.waiting.noName}</span>
              <span className="min-w-0 truncate text-[13.5px] text-muted">{w.shop.displayName}</span>
              <span className="shrink-0 font-semibold text-lacquer tabular-nums">{t.waiting.for(formatWait(now - Date.parse(w.since)))}</span>
            </button>
          </li>
        ))}
      </List>
      <p className="text-[13.5px] text-muted">{t.waiting.change}</p>
    </div>
  );
}

function ByShop({ report, shops }: { report: RepliesView; shops: Shop[] }) {
  const c = t.byShop;
  const th = 'pb-2 pl-5 text-right text-[13px] font-semibold whitespace-nowrap text-muted';
  const td = 'border-t border-line py-2.5 pl-5 text-right whitespace-nowrap tabular-nums';
  const cells = (received: number, f: ReplyFigures) => [formatCount(received), formatCount(f.asked), f.asked ? formatPct(f.answered / f.asked) : '–', wait(f.medianMs), wait(f.averageMs), formatCount(f.claude.answered), formatCount(f.people.answered)];
  return (
    <section className="flex flex-col gap-2">
      <h2 className="section-title">{c.title}</h2>
      <table data-testid="replies-shops" className="w-full border-collapse text-[15px]">
        <thead>
          <tr>
            <th scope="col" className="pb-2 text-left text-[13px] font-semibold text-muted">
              {c.shop}
            </th>
            {[c.received, c.asked, c.replied, c.usual, c.average, c.claude, c.people].map((label) => (
              <th key={label} scope="col" className={th}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {report.shops.map(({ shopId, count }) => {
            const shop = shops.find((s) => s.id === shopId);
            if (!shop) return null;
            return (
              <tr key={shopId} data-testid={`replies-shop-${shop.displayName}`}>
                <th scope="row" className="w-full max-w-0 border-t border-line py-2.5 text-left font-semibold">
                  <span className="flex items-center gap-2.5">
                    <PlatformBadge platform={shop.platform} />
                    <span className="truncate">{shop.displayName}</span>
                  </span>
                </th>
                {count ? (
                  cells(count.received, count.figures).map((text, i) => (
                    <td key={i} className={td}>
                      {text}
                    </td>
                  ))
                ) : (
                  <td colSpan={7} className={`${td} text-muted`}>
                    {c.unread}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

function Questions({ q, allShops, onOpenConversation }: { q: ServiceQuery; allShops: Shop[]; onOpenConversation?: (id: string) => void }) {
  const counts: QuestionCounts | null | undefined = useQuestions(q);
  const [open, setOpen] = useState<QuestionTopic | null>(null);
  if (!counts) return null;
  const most = counts.topics[0]?.chats ?? 1;
  return (
    <div data-testid="questions" className="flex flex-col gap-2">
      <List title={t.questions.title} empty={counts.topics.length === 0 ? t.questions.none : null}>
        {counts.topics.map(({ topic, chats }) => (
          <li key={topic} className="border-b border-line">
            <button type="button" data-testid={`question-${topic}`} onClick={() => setOpen(topic)} className="flex min-h-11 w-full items-center gap-4 py-1.5 text-left hover:text-cobalt">
              <span className="min-w-0 flex-1">{t.questions.topics[topic]}</span>
              <ShareBar share={chats / most} />
              <span className="w-24 text-right font-bold tabular-nums">{t.questions.chats(formatCount(chats))}</span>
            </button>
          </li>
        ))}
      </List>
      {counts.topics.length > 0 && <p className="text-[13.5px] text-muted">{t.questions.note}</p>}
      {open && <AskedDrawer q={q} topic={open} allShops={allShops} onClose={() => setOpen(null)} onOpenConversation={onOpenConversation} />}
    </div>
  );
}

/** The chats behind one count. What buyers wrote is only shown, as text. */
function AskedDrawer({ q, topic, allShops, onClose, onOpenConversation }: { q: ServiceQuery; topic: QuestionTopic; allShops: Shop[]; onClose: () => void; onOpenConversation?: (id: string) => void }) {
  const [chats, setChats] = useState<AskedChat[] | null>(null);
  const key = JSON.stringify(q);
  useEffect(() => {
    let gone = false;
    void window.shopdesk.service.askedChats(JSON.parse(key) as ServiceQuery, topic).then((c) => !gone && setChats(c));
    return () => {
      gone = true;
    };
  }, [key, topic]);
  return (
    <Drawer open onClose={onClose} title={t.questions.topics[topic]} description={chats && chats.length >= ASKED_CHATS_SHOWN ? t.questions.newest(ASKED_CHATS_SHOWN) : undefined} testId="asked-chats">
      <ul className="divide-y divide-line">
        {chats?.map((c) => {
          const shop = allShops.find((s) => s.id === c.shopId);
          return (
            <li key={c.conversationId}>
              <button type="button" data-testid={`asked-${c.conversationId}`} onClick={() => onOpenConversation?.(c.conversationId)} className="flex w-full flex-col gap-1 py-3 text-left hover:text-cobalt">
                <span className="flex w-full items-center gap-2">
                  {shop && <PlatformBadge platform={shop.platform} size="xs" />}
                  <span className="min-w-0 flex-1 truncate font-semibold">{c.buyerName}</span>
                  <time dateTime={c.at} className="text-xs text-muted tabular-nums">
                    {formatWhen(c.at)}
                  </time>
                </span>
                <span className="line-clamp-3 text-[14.5px] [overflow-wrap:anywhere]">{c.text}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </Drawer>
  );
}

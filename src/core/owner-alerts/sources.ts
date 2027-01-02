import { shopProblem, type Shop } from '../domain';
import type { EscalationsStore } from '../escalations/escalations-store';
import type { EventBus } from '../events';
import type { InboxStore } from '../inbox/inbox-store';
import type { UnusualReason } from '../orders/unusual';
import type { BadProduct } from '../reviews/bad-ratings';
import type { Watched } from '../stats/service-watch';
import { DAY_MS, HOUR_MS } from '../stats/vn-time';
import type { Database } from '../store/db';
import type { StockPage } from '../stock/stock-page';
import type { TrackDetail } from '../tracking/tracking';
import type { Found, Problem, Source } from './types';

const MINUTE = 60_000;
/** A reply that failed longer ago than this is past saving. */
const FAILED_FOR_MS = 7 * DAY_MS;

export interface SourceDeps {
  db: Database;
  bus: EventBus;
  inbox: Pick<InboxStore, 'get'>;
  escalations: Pick<EscalationsStore, 'pending' | 'pendingFor'>;
  holds: { active(conversationId: string): boolean };
  shops: { list(): readonly Shop[] };
  /** Buyers over the limit. Asked once a minute, which is what it measures by. */
  waiting: () => Watched[];
  badlyRated: () => readonly BadProduct[];
  /** Theo dõi đơn: what needs somebody. */
  toFollow: () => readonly TrackDetail[];
  stock: () => Pick<StockPage, 'openedAt' | 'rows' | 'toChange'>;
  /** The Mac has no network. */
  offline?: () => boolean;
  /** Somebody used the Mac a moment ago. */
  attended?: () => boolean;
  now?: () => number;
}

/** Everything that can need the owner, except Claude itself (`claudeSource`). */
export function alertSources(d: SourceDeps): Source[] {
  const now = d.now ?? Date.now;
  const buyer = (conversationId: string) => d.inbox.get(conversationId)?.buyerName || 'Khách';
  return [
    {
      name: 'drafts',
      on: ['escalation.changed'],
      every: MINUTE,
      read: () => d.escalations.pending().map((e) => ({ key: `draft:${e.id}`, problem: { kind: 'draft', shopId: e.shopId, conversationId: e.conversationId, buyer: buyer(e.conversationId) } })),
    },
    {
      name: 'failed',
      on: ['outbox.failed', 'outbox.dismissed', 'outbox.sent', 'inbox.updated'],
      every: MINUTE,
      read: () => failedReplies(d.db, now() - FAILED_FOR_MS).map((f) => ({ key: `failed:${f.id}`, problem: { kind: 'failed', shopId: f.shop_id, conversationId: f.conversation_id, buyer: buyer(f.conversation_id), cause: f.error ?? '' } })),
    },
    {
      name: 'waiting',
      on: [],
      every: MINUTE,
      read: () =>
        d.waiting().flatMap(({ wait, sure }): Found[] => {
          // With a draft the owner hears about the draft.
          if (d.escalations.pendingFor(wait.conversationId)) return [];
          return [
            {
              key: `waiting:${wait.conversationId}:${wait.from}`,
              problem: { kind: 'waiting', shopId: wait.shopId, conversationId: wait.conversationId, buyer: buyer(wait.conversationId) },
              unsure: !sure || d.holds.active(wait.conversationId),
            },
          ];
        }),
    },
    { name: 'returns', on: ['returns.changed'], every: 5 * MINUTE, read: () => returnsToAnswer(d.toFollow(), now()) },
    { name: 'orders', on: ['orders.unusual_changed'], every: HOUR_MS, read: () => unusualOrders(d.db) },
    { name: 'stock', on: ['stock.changed'], every: HOUR_MS, firstIsOld: true, read: () => goodsRunningOut(d.stock()) },
    {
      name: 'ratings',
      on: ['reviews.synced', 'service.settings_changed'],
      every: HOUR_MS,
      read: () => d.badlyRated().map((p) => ({ key: `rated:${p.key}`, problem: { kind: 'rated', name: p.name, low: p.low, total: p.total } })),
    },
    shopsSource(d),
  ];
}

interface FailedRow {
  id: string;
  shop_id: string;
  conversation_id: string;
  error: string | null;
}

/**
 * Replies that failed and still need somebody. Not any more when the chat was marked done, when the shop wrote
 * again afterwards (another line of the same failed reply doesn't count), or when its copy did turn up in the chat.
 */
function failedReplies(db: Database, since: number): FailedRow[] {
  return db
    .prepare(
      `SELECT o.id, c.shop_id, o.conversation_id, o.error FROM outbox o
       JOIN conversations c ON c.id = o.conversation_id JOIN shops s ON s.id = c.shop_id AND s.deleted_at IS NULL
       WHERE o.status = 'failed' AND o.dismissed_at IS NULL AND COALESCE(o.error, '') <> 'dry_run' AND o.failed_at >= ? AND c.state <> 'handled'
         AND NOT EXISTS (SELECT 1 FROM outbox later WHERE later.conversation_id = o.conversation_id AND later.status = 'sent' AND later.created_at > o.failed_at)
         AND NOT EXISTS (
           SELECT 1 FROM messages m WHERE m.conversation_id = o.conversation_id AND m.sender IN ('seller_human', 'seller_ai') AND (
             (trim(m.text) = trim(o.text) AND m.sent_at >= o.created_at)
             OR (m.sent_at > o.failed_at AND NOT EXISTS (
               SELECT 1 FROM outbox line WHERE line.conversation_id = o.conversation_id AND line.created_at <= o.failed_at
                 AND (line.platform_message_id = m.platform_message_id OR trim(line.text) = trim(m.text))))))
       ORDER BY o.failed_at, o.rowid`,
    )
    .all(new Date(since).toISOString()) as FailedRow[];
}

/** One per deadline: more time from the platform is a deadline of its own. What has passed is on the page, not news. */
function returnsToAnswer(orders: readonly TrackDetail[], now: number): Found[] {
  return orders.flatMap((o) => {
    const open = new Set(o.problems.flatMap((p) => (p.kind === 'reply_due' && p.by ? [p.by] : [])));
    return o.returns.flatMap((r): Found[] => {
      if (!r.replyBy || !open.has(r.replyBy) || Date.parse(r.replyBy) <= now) return [];
      return [{ key: `return:${o.shopId}:${r.key}:${r.replyBy}`, problem: { kind: 'return', shopId: o.shopId, orderId: o.platformOrderId, replyBy: r.replyBy } }];
    });
  });
}

function unusualOrders(db: Database): Found[] {
  const rows = db
    .prepare(
      `SELECT f.shop_id, f.platform_order_id AS id, f.reason, f.detail, f.news FROM order_flags f JOIN shops s ON s.id = f.shop_id AND s.deleted_at IS NULL
       WHERE f.active = 1 AND f.dismissed_at IS NULL ORDER BY f.first_seen_at, f.rowid`,
    )
    .all() as { shop_id: string; id: string; reason: UnusualReason; detail: string; news: number }[];
  return rows.map((f) => ({ key: `order:${f.shop_id}:${f.id}:${f.reason}`, problem: { kind: 'order', shopId: f.shop_id, orderId: f.id, reason: f.reason, detail: f.detail }, old: f.news === 0 }));
}

function goodsRunningOut(page: Pick<StockPage, 'openedAt' | 'rows' | 'toChange'>): Found[] | null {
  if (!page.openedAt) return null;
  const listed = new Map<string, number>();
  for (const l of page.toChange) if (l.why === 'oversell' && l.sellable === 0) listed.set(l.goodsId, (listed.get(l.goodsId) ?? 0) + 1);
  const found = (state: 'sold_out' | 'low', id: string, name: string, listings: number): Found => ({ key: `${state}:${id}`, problem: { kind: 'stock', state, name, listings } });
  return page.rows.flatMap((r) => {
    const n = listed.get(r.id);
    if (n !== undefined) return [found('sold_out', r.id, r.name, n)];
    return r.low ? [found('low', r.id, r.name, r.listings)] : [];
  });
}

/** Shop Manager is often started a little after ShopDesk, and answers late when it is busy. */
const SHOP_MANAGER_AFTER = 5 * MINUTE;
const OFFLINE_AFTER = 10 * MINUTE;
/** Three tries of a part that could not be read. */
const UNREAD_AFTER = 15 * MINUTE;

function shopsSource(d: Pick<SourceDeps, 'shops' | 'offline' | 'attended'>): Source {
  return {
    name: 'shops',
    on: ['session.changed', 'connector.error', 'shop.updated'],
    every: MINUTE,
    read: () => {
      const offline = d.offline?.() ?? false;
      // At night the Mac wakes for minutes without a network. Nobody is there to do anything about it.
      const unsure = d.attended?.() === false;
      const own: Found[] = [];
      const shared = new Map<string, { found: Omit<Found, 'problem' | 'key'>; problem: Extract<Problem, { kind: 'shops' }> }>();
      if (offline) shared.set('offline', { found: { after: OFFLINE_AFTER, unsure }, problem: { kind: 'shops', state: 'offline', shopIds: [] } });
      for (const s of d.shops.list()) {
        const state = shopProblem(s);
        switch (state) {
          case null:
            break;
          case 'logged_out':
          case 'verification_required':
            own.push({ key: `shop:${s.id}:login`, problem: { kind: 'shop', shopId: s.id, state } });
            break;
          case 'messages':
          case 'orders':
          case 'products':
            // Without a network this says nothing about the shop, and with one it is soon read again.
            if (!offline) own.push({ key: `shop:${s.id}:unread`, problem: { kind: 'shop', shopId: s.id, state }, after: UNREAD_AFTER });
            break;
          default: {
            if (offline && state === 'unreachable') break;
            const key = state === 'changed' ? `changed:${s.platform}` : state;
            const group = shared.get(key) ?? {
              found: state === 'changed' ? {} : state === 'unreachable' ? { after: UNREAD_AFTER, unsure } : { after: SHOP_MANAGER_AFTER },
              problem: { kind: 'shops', state, shopIds: [], ...(state === 'changed' ? { platform: s.platform } : {}) },
            };
            group.problem.shopIds.push(s.id);
            shared.set(key, group);
          }
        }
      }
      return [...own, ...[...shared].map(([key, { found, problem }]) => ({ key: `shops:${key}`, problem, ...found }))];
    },
  };
}

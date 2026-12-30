import { z } from 'zod';
import type { NavCommand } from '../core/browser';
import { NewShopInputSchema, ONLINE_PLATFORMS, SHOP_STAGES } from '../core/domain';
import { loadPolicy } from '../core/policy/config';
import { normalizeAddress } from './browser/address';
import type { DownloadRegistry } from './browser/downloads';
import type { EventBus } from '../core/events';
import type { InboxStore } from '../core/inbox/inbox-store';
import type { OrdersStore } from '../core/orders/orders-store';
import { OverviewQuerySchema, type Overview } from '../core/stats/overview';
import type { ReviewsStore } from '../core/reviews/reviews-store';
import { COMPLAINT_TOPICS } from '../core/stats/topic-names';
import type { ShopSyncStore } from '../core/stats/shop-sync-store';
import type { ProductsStore } from '../core/orders/products-store';
import type { ChatHolds } from '../core/replies/chat-holds';
import type { AnswerResult, ReplyService } from '../core/replies/reply-service';
import { FakeConnector } from '../connectors/fake/fake-connector';
import type { ConnectorHost } from './connectors/connector-host';
import { DuplicateShopNameError } from '../core/store/shops-repo';
import { CHANNELS, type AddShopResult, type ContentBounds } from '../shared/ipc';
import { photoSize } from './photos/photo-server';
import type { ShopManager } from './shops/shop-manager';

export interface IpcMainLike {
  handle(channel: string, fn: (event: unknown, ...args: unknown[]) => unknown): void;
  on(channel: string, fn: (event: unknown, ...args: unknown[]) => void): void;
}

export interface RendererBridge {
  send(channel: string, payload: unknown): void;
  setContentBounds(bounds: ContentBounds): void;
}

const ERR_DUPLICATE = 'Tên shop đã tồn tại trên sàn này';
const ERR_INVALID = 'Thông tin shop không hợp lệ';

const Id = z.string().min(1);
const PlatformSchema = z.enum(ONLINE_PLATFORMS);
const Bounds = z.object({ x: z.number().int(), y: z.number().int(), width: z.number().int().min(0), height: z.number().int().min(0) });
const Mode = z.enum(['auto', 'draft_only', 'off']);
const Stage = z.enum(SHOP_STAGES);
const Filter = z.object({ view: z.enum(['all', 'unread', 'needs_reply', 'waiting_owner']), shopId: Id.optional(), limit: z.number().int().min(1).max(500).optional() });
// `origin` is deliberately not accepted: everything from the renderer is a human reply.
const SendReq = z.object({ conversationId: Id, text: z.string().max(5000), basedOnMessageId: Id.nullable() });

const NavCmd = z.discriminatedUnion('kind', [
  z.object({ kind: z.enum(['back', 'forward', 'reload', 'stop', 'home']) }),
  z.object({ kind: z.literal('go'), url: z.string().max(4000) }),
]);

function parseNav(raw: unknown): NavCommand {
  const cmd = NavCmd.parse(raw);
  if (cmd.kind !== 'go') return cmd;
  const url = normalizeAddress(cmd.url);
  if (!url) throw new Error('invalid address');
  return { kind: 'go', url };
}

export const OrderStatusSchema = z.enum(['unpaid', 'to_confirm', 'to_ship', 'shipping', 'delivered', 'completed', 'cancelled', 'cancel_requested', 'return_refund', 'other']);
export const DateBound = z.string().regex(/^\d{4}-\d{2}-\d{2}/).refine((v) => !Number.isNaN(Date.parse(v)));
const OrderFilterSchema = z.object({
  shopId: Id.optional(),
  status: OrderStatusSchema.optional(),
  buyerId: Id.optional(),
  from: DateBound.optional(),
  to: DateBound.optional(),
  limit: z.number().int().min(1).max(500).optional(),
});
export const ReviewFilterSchema = z.object({
  shopIds: z.array(Id).max(200).optional(),
  ratings: z.array(z.number().int().min(1).max(5)).max(5).optional(),
  replied: z.boolean().optional(),
  from: z.iso.datetime().optional(),
  to: z.iso.datetime().optional(),
  product: z.string().min(1).max(500).optional(),
  complaint: z.enum([...COMPLAINT_TOPICS, 'other']).optional(),
  limit: z.number().int().min(1).max(500).optional(),
});
const ReviewTimeSchema = ReviewFilterSchema.pick({ from: true, to: true });
const ProductQuery = z.object({ shopId: Id.optional(), query: z.string().max(100) });

export interface InboxIpcDeps {
  inbox: InboxStore;
  host: ConnectorHost;
  replies: Pick<ReplyService, 'answer'>;
  holds: Pick<ChatHolds, 'hold' | 'release'>;
  downloads: DownloadRegistry;
  showItemInFolder: (filePath: string) => void;
  /** Says what went wrong; empty when it opened. */
  openPath: (filePath: string) => Promise<string>;
  orders: OrdersStore;
  products: ProductsStore;
  overview: Overview;
  sync: ShopSyncStore;
  reviews: ReviewsStore;
}

export function registerIpc(ipc: IpcMainLike, manager: ShopManager, bus: EventBus, renderer: RendererBridge, { inbox, host, replies, holds, downloads, showItemInFolder, openPath, orders, products, overview, sync, reviews }: InboxIpcDeps): () => void {
  ipc.handle(CHANNELS.shopsList, () => manager.list());

  ipc.handle(CHANNELS.shopsAdd, async (_e, raw): Promise<AddShopResult> => {
    const parsed = NewShopInputSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, error: ERR_INVALID };
    try {
      return { ok: true, shop: await manager.add(parsed.data) };
    } catch (e) {
      if (e instanceof DuplicateShopNameError) return { ok: false, error: ERR_DUPLICATE };
      throw e;
    }
  });

  ipc.handle(CHANNELS.shopsRemove, (_e, id, deleteData) => manager.remove(Id.parse(id), { deleteData: z.boolean().parse(deleteData) }));
  ipc.handle(CHANNELS.shopsShow, (_e, id) => manager.show(id === null ? null : Id.parse(id)));
  ipc.handle(CHANNELS.shopsSetMode, (_e, id, mode) => manager.setMode(Id.parse(id), Mode.parse(mode)));
  ipc.handle(CHANNELS.shopsSetStage, (_e, id, stage) => manager.setStage(Id.parse(id), Stage.parse(stage)));

  ipc.handle(CHANNELS.inboxList, (_e, raw) => inbox.list(Filter.parse(raw)));
  ipc.handle(CHANNELS.inboxCounts, (_e, shopId) => inbox.counts(Id.optional().parse(shopId)));
  ipc.handle(CHANNELS.inboxCountsByShop, () => inbox.countsByShop());
  ipc.handle(CHANNELS.inboxMessages, (_e, id) =>
    inbox.messages(Id.parse(id)).map((m) => {
      const media = m.kind === 'image' ? inbox.messageMedia(m.id) : null;
      const photo = media && photoSize(media.platform, media.kind, media.payload);
      return photo ? { ...m, photo } : m;
    }),
  );
  const readChanged = (id: string, changed: boolean) => {
    const shopId = changed && inbox.shopOf(id)?.shopId;
    if (shopId) bus.emit({ type: 'inbox.read', shopId, conversationId: id });
  };
  ipc.handle(CHANNELS.inboxMarkRead, (_e, raw) => {
    const id = Id.parse(raw);
    readChanged(id, inbox.markRead(id));
  });
  ipc.handle(CHANNELS.inboxMarkUnread, (_e, raw) => {
    const id = Id.parse(raw);
    readChanged(id, inbox.markUnread(id));
  });
  ipc.handle(CHANNELS.inboxSend, (_e, raw): AnswerResult => {
    const req = SendReq.safeParse(raw);
    if (!req.success) return { status: 'invalid', error: 'bad_request' };
    return replies.answer(req.data);
  });
  ipc.handle(CHANNELS.inboxUnsent, (_e, id) => host.unsent(Id.parse(id)));
  ipc.handle(CHANNELS.inboxDismiss, (_e, id) => host.dismiss(Id.parse(id)));
  ipc.handle(CHANNELS.inboxTyping, (_e, rawId, rawActive) => {
    const id = Id.parse(rawId);
    if (z.boolean().parse(rawActive)) holds.hold(id);
    else holds.release(id);
  });
  ipc.handle(CHANNELS.devSimulateBuyer, async (_e, shopId, text, conversationId) => {
    const connector = host.connectorOf(Id.parse(shopId));
    if (!(connector instanceof FakeConnector)) throw new Error('simulateBuyer only works for fake shops');
    await connector.simulateBuyerMessage(z.string().min(1).max(2000).parse(text), conversationId === undefined ? undefined : Id.parse(conversationId));
  });

  ipc.handle(CHANNELS.browserNavigate, (_e, id, raw) => manager.navigate(Id.parse(id), parseNav(raw)));
  ipc.handle(CHANNELS.browserState, (_e, id) => manager.navState(Id.parse(id)));
  ipc.handle(CHANNELS.browserShowInFolder, (_e, id) => {
    const filePath = downloads.pathOf(Id.parse(id));
    if (!filePath) throw new Error('unknown download');
    showItemInFolder(filePath);
  });
  ipc.handle(CHANNELS.browserOpenPdf, async (_e, id) => {
    const filePath = downloads.pathOf(Id.parse(id));
    // Only what a viewer shows: anything else a page sent could run.
    if (!filePath?.toLowerCase().endsWith('.pdf')) throw new Error('not a PDF');
    const problem = await openPath(filePath);
    if (problem) throw new Error(problem);
  });

  ipc.handle(CHANNELS.ordersList, (_e, raw) => orders.list(OrderFilterSchema.parse(raw)));
  ipc.handle(CHANNELS.overviewGet, (_e, query) => overview.report(OverviewQuerySchema.parse(query)));
  ipc.handle(CHANNELS.ordersForConversation, (_e, id) => orders.forConversation(Id.parse(id)));
  ipc.handle(CHANNELS.ordersReads, () => sync.orderReads());
  ipc.handle(CHANNELS.reviewsList, (_e, raw) => reviews.list(ReviewFilterSchema.parse(raw)));
  ipc.handle(CHANNELS.reviewsSummary, (_e, during) => reviews.summary(ReviewTimeSchema.optional().parse(during)));
  ipc.handle(CHANNELS.productsSearch, (_e, raw) => products.search(ProductQuery.parse(raw)));
  ipc.handle(CHANNELS.policyLimits, (_e, platform) => ({ maxLength: loadPolicy().platforms[PlatformSchema.parse(platform)].maxLength }));
  ipc.handle(CHANNELS.devSimulateOrderUpdate, async (_e, shopId, orderId, status) => {
    const connector = host.connectorOf(Id.parse(shopId));
    if (!(connector instanceof FakeConnector)) throw new Error('simulateOrderUpdate only works for fake shops');
    await connector.simulateOrderUpdate(Id.parse(orderId), OrderStatusSchema.parse(status));
  });

  ipc.on(CHANNELS.layoutBounds, (_e, raw) => {
    const b = Bounds.safeParse(raw);
    if (b.success) renderer.setContentBounds(b.data);
  });

  return bus.onAny((e) => renderer.send(CHANNELS.events, e));
}

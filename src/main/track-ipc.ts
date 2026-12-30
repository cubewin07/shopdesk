import { z } from 'zod';
import type { AuditLog } from '../core/audit';
import type { EventBus } from '../core/events';
import type { Database } from '../core/store/db';
import { CASE_STATES } from '../core/tracking/cases';
import { RECEIPT_OUTCOMES, type Receipts } from '../core/tracking/receipts';
import type { Tracking } from '../core/tracking/tracking';
import type { AreaHandlers } from '../shared/areas';
import { handleArea } from './area-ipc';
import type { IpcMainLike } from './ipc';
import type { ReturnPhotos } from './return-photos';

const Id = z.string().min(1).max(200);
const Note = z.string().trim().max(500);
const Query = z.object({ shopId: Id.optional(), month: z.string().regex(/^\d{4}-\d{2}$/).optional() }).optional();

export interface TrackIpcDeps {
  db: Database;
  tracking: Tracking;
  receipts: Receipts;
  photos: ReturnPhotos;
  audit: AuditLog;
  bus: EventBus;
  choosePhotos: () => Promise<string[]>;
  openFolder: (folder: string) => Promise<void>;
}

/** Tổng quan → Theo dõi đơn for the app's own window. */
export function registerTrackIpc(ipc: IpcMainLike, d: TrackIpcDeps): void {
  const known = (shopId: unknown, id: unknown) => {
    const order = d.tracking.order(Id.parse(shopId), Id.parse(id));
    if (!order) throw new Error('unknown order');
    return order;
  };
  /** The change and its line in Nhật ký, or neither. */
  const change = (shopId: string, action: string, details: unknown, fn: () => void) => {
    d.db.transaction(() => {
      fn();
      d.audit.record({ actor: 'operator', action, shopId, details });
    })();
    d.bus.emit({ type: 'returns.changed', shopId });
  };
  const api: AreaHandlers<'track'> = {
    page: (query) => d.tracking.page(Query.parse(query)),
    order: async (shopId, id) => {
      const order = d.tracking.order(Id.parse(shopId), Id.parse(id));
      return order && { ...order, photos: await d.photos.count(order.shopId, order.platformOrderId).catch(() => 0) };
    },
    receive: (shop, id, raw, text) => {
      const { shopId, platformOrderId } = known(shop, id);
      const [outcome, note] = [z.enum(RECEIPT_OUTCOMES).parse(raw), Note.parse(text)];
      change(shopId, 'track.received', { platformOrderId, outcome, note }, () => d.receipts.mark(shopId, platformOrderId, outcome, note));
      d.bus.emit({ type: 'stock.changed' });
    },
    settle: (shop, id, raw, text) => {
      const { shopId, platformOrderId } = known(shop, id);
      const [state, note] = [z.enum(CASE_STATES).nullable().parse(raw), Note.parse(text)];
      change(shopId, `track.${state ?? 'reopened'}`, { platformOrderId, note }, () => d.tracking.settle(shopId, platformOrderId, state, note));
    },
    addPhotos: async (shop, id) => {
      const { shopId, platformOrderId } = known(shop, id);
      const files = await d.choosePhotos();
      return files.length === 0 ? d.photos.count(shopId, platformOrderId) : d.photos.add(shopId, platformOrderId, files);
    },
    openPhotos: async (shop, id) => {
      const { shopId, platformOrderId } = known(shop, id);
      await d.openFolder(d.photos.folder(shopId, platformOrderId));
    },
  };
  handleArea(ipc, 'track', api);
}

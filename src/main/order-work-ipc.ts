import { z } from 'zod';
import type { AuditLog } from '../core/audit';
import type { Shop } from '../core/domain';
import type { EventBus } from '../core/events';
import { orderStory, type StoryDeps } from '../core/orders/order-story';
import { pickList } from '../core/orders/pick-list';
import type { PrepStore } from '../core/orders/prep-store';
import { vnDate } from '../core/stats/period';
import { vi } from '../renderer/i18n/vi';
import type { AreaHandlers } from '../shared/areas';
import { handleArea } from './area-ipc';
import { pickHtml } from './export/pick-html';
import type { IpcMainLike } from './ipc';

const Id = z.string().min(1).max(200);
/** As many as Đơn hàng lists at once. */
const Refs = z.array(z.strictObject({ shopId: Id, platformOrderId: Id })).min(1).max(500);

export interface OrderWorkIpcDeps extends StoryDeps {
  prep: PrepStore;
  audit: AuditLog;
  bus: EventBus;
  shops: () => Shop[];
  openPdf: (name: string, page: string) => Promise<void>;
}

/** Đơn hàng's picking list, the mark "Đã soạn" and an order's steps, for the app's own window. */
export function registerOrderWorkIpc(ipc: IpcMainLike, d: OrderWorkIpcDeps): void {
  const now = d.now ?? (() => new Date());
  const api: AreaHandlers<'orderWork'> = {
    picks: (raw) => pickList(d, Refs.parse(raw)),
    print: async (raw) => {
      const list = pickList(d, Refs.parse(raw));
      if (list.lines.length === 0 && list.unnamed.length === 0) throw new Error('nothing to pick');
      await d.openPdf(`${vi.orders.picks.file}-${vnDate(now().getTime())}.pdf`, pickHtml(list, d.shops(), now()));
    },
    prepared: (raw, mark) => {
      const [refs, prepared] = [Refs.parse(raw), z.boolean().parse(mark)];
      const changed = d.db.transaction(() => {
        const n = d.prep.mark(refs, prepared);
        if (n > 0) d.audit.record({ actor: 'operator', action: prepared ? 'orders.prepared' : 'orders.unprepared', details: { orders: n } });
        return n;
      })();
      if (changed > 0) d.bus.emit({ type: 'orders.prepared_changed' });
      return changed;
    },
    story: (shopId, id) => orderStory(d, Id.parse(shopId), Id.parse(id)),
  };
  handleArea(ipc, 'orderWork', api);
}

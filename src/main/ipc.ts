import { z } from 'zod';
import { NewShopInputSchema } from '../core/domain';
import type { EventBus } from '../core/events';
import { DuplicateShopNameError } from '../core/store/shops-repo';
import { CHANNELS, type AddShopResult, type ContentBounds } from '../shared/ipc';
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
const Bounds = z.object({ x: z.number().int(), y: z.number().int(), width: z.number().int().min(0), height: z.number().int().min(0) });
const Mode = z.enum(['auto', 'draft_only', 'off']);

export function registerIpc(ipc: IpcMainLike, manager: ShopManager, bus: EventBus, renderer: RendererBridge): () => void {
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

  ipc.on(CHANNELS.layoutBounds, (_e, raw) => {
    const b = Bounds.safeParse(raw);
    if (b.success) renderer.setContentBounds(b.data);
  });

  return bus.onAny((e) => renderer.send(CHANNELS.events, e));
}

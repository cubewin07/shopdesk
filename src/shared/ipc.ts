import type { NewShopInput, Shop, ShopMode } from '../core/domain';
import type { AppEvent } from '../core/events';

export const CHANNELS = {
  shopsList: 'shops:list',
  shopsAdd: 'shops:add',
  shopsRemove: 'shops:remove',
  shopsShow: 'shops:show',
  shopsSetMode: 'shops:setMode',
  layoutBounds: 'layout:content-bounds',
  events: 'events',
} as const;

export interface ContentBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type AddShopResult = { ok: true; shop: Shop } | { ok: false; error: string };

/** Exposed to the app's renderer as `window.shopdesk` (never to shop views). */
export interface ShopDeskApi {
  shops: {
    list(): Promise<Shop[]>;
    add(input: NewShopInput): Promise<AddShopResult>;
    remove(id: string, deleteData: boolean): Promise<void>;
    show(id: string | null): Promise<void>;
    setMode(id: string, mode: ShopMode): Promise<Shop>;
  };
  layout: { setContentBounds(bounds: ContentBounds): void };
  onEvent(fn: (e: AppEvent) => void): () => void;
}

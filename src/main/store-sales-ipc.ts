import { z } from 'zod';
import type { StoreSales } from '../core/store-sales/store-sales';
import { SaleInputSchema, StockInputSchema } from '../core/store-sales/types';
import { CHANNELS } from '../shared/ipc';
import type { IpcMainLike } from './ipc';

const SaleId = z.string().regex(/^CH\d{4,}$/);
const Query = z.string().max(500);

/** Sales over the counter for the app's renderer. */
export function registerStoreSalesIpc(ipc: IpcMainLike, store: StoreSales): void {
  ipc.handle(CHANNELS.storeRecord, (_e, sale) => store.record(SaleInputSchema.parse(sale)));
  ipc.handle(CHANNELS.storeChange, (_e, id, sale) => store.change(SaleId.parse(id), SaleInputSchema.parse(sale)));
  ipc.handle(CHANNELS.storeCancel, (_e, id) => store.cancel(SaleId.parse(id)));
  ipc.handle(CHANNELS.storeSale, (_e, id) => store.get(SaleId.parse(id)));
  ipc.handle(CHANNELS.storeGoods, (_e, query) => store.goods(Query.parse(query)));
  ipc.handle(CHANNELS.storeStock, () => store.stock());
  ipc.handle(CHANNELS.storeCount, (_e, goods) => store.count(StockInputSchema.parse(goods)));
}

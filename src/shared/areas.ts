import type { OrderWorkApi } from './order-work';
import type { StockApi } from './stock';
import type { TrackApi } from './track';
import type { CashApi, TradeApi } from './trade';

/** Parts of the app whose calls all go the same way: one channel per method, `stock:page`. */
export interface Areas {
  stock: StockApi;
  trade: TradeApi;
  cash: CashApi;
  track: TrackApi;
  orderWork: OrderWorkApi;
}
export type AreaName = keyof Areas;
type Methods = { [A in AreaName]: Record<keyof Areas[A], true> };

const METHODS: Methods = {
  stock: { page: true, openedAt: true, history: true, save: true, count: true, link: true, unlink: true, linkMany: true, unlinkMany: true, links: true, checked: true, decide: true, chooseTransfer: true, runTransfer: true, addPriceList: true },
  trade: {
    parties: true, entries: true, saveParty: true, pay: true, setDebt: true,
    purchases: true, savePurchase: true, receive: true, giveBack: true, cancelPurchase: true,
    sales: true, slip: true, counts: true, startCount: true, putCount: true, finishCount: true, dropCount: true,
    returns: true, findReturn: true, receiveReturn: true,
  },
  cash: { page: true, add: true, move: true, count: true, undo: true },
  track: { page: true, order: true, receive: true, settle: true, addPhotos: true, openPhotos: true },
  orderWork: { picks: true, print: true, prepared: true, story: true },
};
export const areaMethods = <A extends AreaName>(area: A): (keyof Areas[A] & string)[] => Object.keys(METHODS[area]) as (keyof Areas[A] & string)[];
export const areaChannel = (area: AreaName, method: string): string => `${area}:${method}`;
/** What the main process answers with: every method, its arguments not yet trusted. */
export type AreaHandlers<A extends AreaName> = { [K in keyof Areas[A]]: (...args: unknown[]) => unknown };

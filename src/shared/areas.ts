import type { StockApi } from './stock';

/** Parts of the app whose calls all go the same way: one channel per method, `stock:page`. */
export interface Areas {
  stock: StockApi;
}
export type AreaName = keyof Areas;
type Methods = { [A in AreaName]: Record<keyof Areas[A], true> };

const METHODS: Methods = {
  stock: { page: true, openedAt: true, history: true, save: true, count: true, link: true, unlink: true, links: true, checked: true, decide: true, chooseTransfer: true, runTransfer: true },
};
export const areaMethods = <A extends AreaName>(area: A): (keyof Areas[A] & string)[] => Object.keys(METHODS[area]) as (keyof Areas[A] & string)[];
export const areaChannel = (area: AreaName, method: string): string => `${area}:${method}`;
/** What the main process answers with: every method, its arguments not yet trusted. */
export type AreaHandlers<A extends AreaName> = { [K in keyof Areas[A]]: (...args: unknown[]) => unknown };

import { NO_ALERTS, type OpenAlerts } from '../owner-alerts/open-alerts';
import type { FeePart } from '../finance/types';

/**
 * What Tổng quan needs from the parts that know more than orders: money, buyers' service and warnings
 * (overview-money design §2, §4, §6). Null always means "not known", never 0.
 */
export interface FigureScope {
  /** Epoch ms. */
  from: number;
  /** Exclusive. */
  to: number;
  shopIds: readonly string[];
  /** Every shop is meant, so costs that belong to no shop or platform count too. */
  everything: boolean;
}

/** Something profit needs and doesn't have. */
export const FINANCE_GAPS = ['goods', 'fees', 'ads', 'operating'] as const;
export type FinanceGap = (typeof FINANCE_GAPS)[number];

export interface FinanceFigures {
  /** Sales of the period, as on the rest of the page. */
  sales: number;
  /** Of those, the sales profit is worked out from: their cost and fees are known or estimated. */
  coveredSales: number;
  /** Cost of goods, fees and gross profit are of the covered orders only. */
  goods: number | null;
  fees: number | null;
  /** Of `fees`, the part estimated from the shop's own recent orders, and for how many orders. */
  feesEstimated: number;
  ordersEstimated: number;
  feeParts: Partial<Record<FeePart, number>>;
  ads: number | null;
  /** Rent, wages, packaging, shipping and other costs. */
  operating: number | null;
  /** Costs left out because they belong to no shop or platform and not everything is shown. */
  sharedLeftOut: number;
  gross: number | null;
  /** Null when the covered orders are too small a part of sales (design §4). */
  net: number | null;
  /** Orders left out of profit, and why. An order can miss both. */
  ordersWithoutCost: number;
  salesWithoutCost: number;
  ordersWithoutFees: number;
  salesWithoutFees: number;
  gaps: FinanceGap[];
  /** What the platforms have paid out for these orders so far. */
  received: number | null;
  /** Kept by the platforms for orders of the period that were cancelled or returned. Not in `fees`, which are of sold orders; taken off `net`. */
  returnedFees: number;
  /** Given back to buyers on covered orders. They still count as sold, so it isn't taken off `sales`, but off `net`. */
  refunds: number;
}

/** Profit of one product: only of its lines whose cost is known. */
export interface ProductProfit {
  /** `productKey` of its name. */
  key: string;
  name: string;
  units: number;
  /** Sales − cost of goods − its share of the orders' fees. */
  profit: number;
  /** Units sold besides `units`, whose cost or fees aren't known. */
  unitsLeftOut?: number;
}

export interface FinanceSource {
  figures(scope: FigureScope): FinanceFigures;
  /** Most profitable first. `unknown`: products sold without a known cost. */
  products(scope: FigureScope, limit: number): { top: ProductProfit[]; unknown: number };
}

export interface ReplyFigures {
  /** Times a buyer was waiting for an answer. */
  asked: number;
  answered: number;
  medianMs: number | null;
  averageMs: number | null;
  /** The same for answers by Claude and by people. */
  claude: { answered: number; medianMs: number | null };
  people: { answered: number; medianMs: number | null };
  /** Set when chats before this moment may be missing from the period. */
  completeFrom?: string | null;
  /** Shops in scope whose chats ShopDesk doesn't read: they are not in these figures. */
  unread?: string[];
}

export interface RatingFigures {
  count: number;
  average: number | null;
  /** How many gave 1, 2, 3, 4 and 5 stars. */
  stars: [number, number, number, number, number];
  /** Set when ratings before this moment are missing from the period. */
  completeFrom: string | null;
  /** Shops in scope whose ratings were never read: they are not in these figures. */
  unread?: string[];
}

export interface ServiceSource {
  /** Null when no shop in scope has readable chats. */
  replies(scope: FigureScope): ReplyFigures | null;
  /** Null when no shop in scope has readable ratings. */
  ratings(scope: FigureScope): RatingFigures | null;
}

/** Warnings that need a person, now and over every shop. */
export interface AttentionCounts {
  unusualOrders: number;
  waitingTooLong: number;
  badlyRatedProducts: number;
  business: BusinessTodo;
  alerts: OpenAlerts;
}

/** Work that waits in Kho, Nhập hàng and Bán sỉ. */
export interface BusinessTodo {
  listingsToChange: number;
  /** Sold products and orders that take nothing from stock until the owner says what they are. */
  notFromStock: number;
  /** Parcels cancelled or returned after they left. */
  returnsToReceive: number;
  /** Returns the shop has to answer before a deadline. */
  returnsToAnswer: number;
  /** Orders whose money or goods aren't as they should be. */
  ordersToCheck: number;
}
export const NO_BUSINESS_TODO: BusinessTodo = { listingsToChange: 0, notFromStock: 0, returnsToReceive: 0, returnsToAnswer: 0, ordersToCheck: 0 };

export interface OverviewSources {
  finance: FinanceSource;
  service: ServiceSource;
  unusualOrders: () => number;
  waitingTooLong: () => number;
  badlyRatedProducts: () => number;
  business: () => BusinessTodo;
  /** From the list the owner's notifications come from. */
  alerts: () => OpenAlerts;
}

/** Nothing is known: what each part says until it is wired in. */
export const UNKNOWN_SOURCES: OverviewSources = {
  finance: {
    figures: () => ({
      sales: 0,
      coveredSales: 0,
      goods: null,
      fees: null,
      feesEstimated: 0,
      ordersEstimated: 0,
      feeParts: {},
      ads: null,
      operating: null,
      sharedLeftOut: 0,
      gross: null,
      net: null,
      ordersWithoutCost: 0,
      salesWithoutCost: 0,
      ordersWithoutFees: 0,
      salesWithoutFees: 0,
      gaps: ['goods', 'fees', 'ads', 'operating'],
      received: null,
      returnedFees: 0,
      refunds: 0,
    }),
    products: () => ({ top: [], unknown: 0 }),
  },
  service: { replies: () => null, ratings: () => null },
  unusualOrders: () => 0,
  waitingTooLong: () => 0,
  badlyRatedProducts: () => 0,
  business: () => NO_BUSINESS_TODO,
  alerts: () => NO_ALERTS,
};

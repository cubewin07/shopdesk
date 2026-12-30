import type { StockPage } from '../core/stock/stock-page';
import type { TransferSummary } from '../core/stock/transfer-file';
import type { GoodsInput, Move, OrderOutcome, Part } from '../core/stock/types';

export interface ListingRef {
  shopId: string;
  name: string;
  variant: string;
}
export interface GoodsForm extends GoodsInput {
  /** Set when goods are being changed. */
  id?: string;
  parts: Part[];
  /** By price list; null takes the goods off it. */
  prices: Record<string, number | null>;
}
/** Tổng quan → Kho. */
export interface StockApi {
  page(): Promise<StockPage>;
  /** When the count started. Null: not yet. */
  openedAt(): Promise<string | null>;
  history(goodsId: string): Promise<Move[]>;
  save(goods: GoodsForm): Promise<string>;
  /** Returns the list's id; the same name is the same list. */
  addPriceList(name: string): Promise<string>;
  /** What lies on the shelf now. Returns the difference written. */
  count(goodsId: string, counted: number, note: string): Promise<number>;
  /** `goodsId` null: the owner doesn't keep it in stock. */
  link(listing: ListingRef, goodsId: string | null): Promise<void>;
  unlink(listing: ListingRef): Promise<void>;
  /** Links found by ShopDesk and confirmed together. One the owner made by hand stands. */
  linkMany(links: (ListingRef & { goodsId: string })[]): Promise<void>;
  unlinkMany(listings: ListingRef[]): Promise<void>;
  links(goodsId: string): Promise<ListingRef[]>;
  /** The owner has set the listing on the platform: what can be sold now is what it shows. */
  checked(listing: ListingRef, onSale: boolean): Promise<void>;
  decide(shopId: string, platformOrderId: string, outcome: OrderOutcome): Promise<void>;
  /** Asks for a file in the system's dialog and says what it would do. Null: the dialog was closed. */
  chooseTransfer(): Promise<{ file: string; summary: TransferSummary } | { file: string; problem: string } | null>;
  /** Does what the last `chooseTransfer` said. */
  runTransfer(): Promise<TransferSummary>;
}

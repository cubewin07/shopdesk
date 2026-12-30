import type { CaseState } from '../core/tracking/cases';
import type { ReceiptOutcome } from '../core/tracking/receipts';
import type { TrackDetail, TrackPage, TrackQuery } from '../core/tracking/tracking';

/** Where a platform lists returns and failed deliveries: a page the owner uses in ShopDesk. */
export const RETURN_PAGE = 'https://banhang.shopee.vn/portal/sale/returnrefundcancel';

export interface OrderSheetData extends TrackDetail {
  /** Photos of the goods, kept on this Mac. */
  photos: number;
}

/** Tổng quan → Theo dõi đơn. */
export interface TrackApi {
  page(query?: TrackQuery): Promise<TrackPage>;
  order(shopId: string, platformOrderId: string): Promise<OrderSheetData | null>;
  /** What came back, as somebody at the shop saw it. */
  receive(shopId: string, platformOrderId: string, outcome: ReceiptOutcome, note: string): Promise<void>;
  /** The owner took it up with the platform, let it go, or (null) changed their mind. */
  settle(shopId: string, platformOrderId: string, state: CaseState | null, note: string): Promise<void>;
  /** Lets the owner pick photos and keeps copies. Returns how many there are now. */
  addPhotos(shopId: string, platformOrderId: string): Promise<number>;
  openPhotos(shopId: string, platformOrderId: string): Promise<void>;
}

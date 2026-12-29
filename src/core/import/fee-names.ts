import type { FeePart } from '../finance/types';
import { headerKey } from './columns';

/** What one line of a fee file is about. */
export type LinePart = FeePart | 'gross' | 'refund';

/** Lazada's transaction types, and the same things in Vietnamese. Public or assumed: docs/platforms/import-files.md. */
const NAMES: Record<LinePart, readonly string[]> = {
  gross: ['Item Price Credit', 'Giá trị sản phẩm', 'Doanh thu sản phẩm'],
  refund: ['Reversal Item Price', 'Hoàn lại giá trị sản phẩm', 'Hoàn tiền'],
  commission: ['Commission', 'Commissions', 'Reversal Commission', 'Phí hoa hồng', 'Hoa hồng', 'Phí cố định', 'Phí dịch vụ'],
  paymentFee: ['Payment Fee', 'Phí thanh toán', 'Phí xử lý thanh toán'],
  shippingFee: ['Shipping Fee (Paid By Customer)', 'Shipping Fee (Charged by Lazada)', 'Shipping Fee Paid by Seller', 'Automatic Shipping Fee', 'Adjustments Shipping Fee', 'Reversal Shipping Fee', 'Pickup fee', 'Phí vận chuyển'],
  affiliate: ['Affiliate Commission', 'Hoa hồng liên kết', 'Phí tiếp thị liên kết'],
  returnCost: ['Return Delivery Fee', 'Phí trả hàng', 'Phí vận chuyển trả hàng'],
  tax: ['Withholding Tax', 'Thuế', 'Thuế GTGT', 'Thuế TNCN'],
  otherFee: ['Penalties', 'Sponsored Product Fee', 'Seller Incentive', 'Adjustments Others', 'Item Price Subsidy', 'Phí khác'],
};
const BY_NAME = new Map(Object.entries(NAMES).flatMap(([part, names]) => names.map((n) => [headerKey(n), part as LinePart] as const)));

/** Null: a name ShopDesk doesn't know. */
export const linePartOf = (name: string): LinePart | null => BY_NAME.get(headerKey(name)) ?? null;

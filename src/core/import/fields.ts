import type { Platform } from '../domain';
import { FEE_PARTS } from '../finance/types';
import type { ImportKind, ImportOptions } from './types';

/**
 * What a column can hold, and the names it goes by. Order matters: when two columns could be the same field,
 * the first name in the list wins.
 *
 * Which names come from a public source and which are assumed is in docs/platforms/import-files.md. An assumed name
 * that is wrong matches nothing, and the owner is asked; it can't put money in the wrong place by itself, because
 * a column is only matched by its whole name.
 */
export interface Field {
  id: string;
  /** Several columns are added up. */
  many?: true;
  names: Partial<Record<Platform | 'any', readonly string[]>>;
}

const ORDERS: Field[] = [
  { id: 'orderId', names: { shopee: ['Mã đơn hàng', 'Order ID'], tiktok: ['Order ID', 'ID đơn hàng'], lazada: ['orderNumber', 'Order Number', 'Số đơn hàng'], any: ['Mã đơn', 'Order No.', 'Order SN', 'Order Code'] } },
  { id: 'lineId', names: { lazada: ['orderItemId', 'Order Item Id'] } },
  { id: 'status', names: { shopee: ['Trạng Thái Đơn Hàng', 'Order Status'], tiktok: ['Order Status', 'Trạng thái đơn hàng'], lazada: ['status'], any: ['Trạng thái'] } },
  { id: 'substatus', names: { tiktok: ['Order Substatus', 'Trạng thái phụ của đơn hàng'] } },
  { id: 'returnStatus', names: { shopee: ['Trạng thái Trả hàng/Hoàn tiền', 'Return / Refund Status'], tiktok: ['Cancelation/Return Type', 'Cancellation/Return Type', 'Loại hủy/trả hàng'] } },
  { id: 'createdAt', names: { shopee: ['Ngày đặt hàng', 'Order Creation Date'], tiktok: ['Created Time', 'Thời gian tạo'], lazada: ['createTime', 'Created at'], any: ['Thời gian đặt hàng', 'Ngày tạo đơn', 'Ngày tạo'] } },
  { id: 'deliveredAt', names: { shopee: ['Thời gian hoàn thành đơn hàng', 'Order Complete Time'], tiktok: ['Delivered Time', 'Thời gian giao hàng thành công'], lazada: ['deliveredDate', 'Delivered Date'] } },
  { id: 'orderTotal', names: { shopee: ['Tổng giá trị đơn hàng (VND)', 'Tổng giá trị đơn hàng', 'Order Total'], tiktok: ['Order Amount', 'Tổng giá trị đơn hàng'], any: ['Tổng tiền', 'Thành tiền đơn hàng'] } },
  { id: 'lineTotal', names: { shopee: ['Tổng giá bán (sản phẩm)', 'Product Subtotal'], tiktok: ['SKU Subtotal After Discount', 'Tổng phụ SKU sau giảm giá'], lazada: ['paidPrice', 'Paid Price'], any: ['Thành tiền'] } },
  { id: 'unitPrice', names: { shopee: ['Giá ưu đãi', 'Deal Price'], tiktok: ['SKU Unit Original Price'], lazada: ['unitPrice', 'Unit Price'], any: ['Đơn giá', 'Giá bán'] } },
  { id: 'quantity', names: { shopee: ['Số lượng', 'Quantity'], tiktok: ['Quantity', 'Số lượng'], any: ['SL'] } },
  { id: 'name', names: { shopee: ['Tên sản phẩm', 'Product Name'], tiktok: ['Product Name', 'Tên sản phẩm'], lazada: ['itemName', 'Item Name'] } },
  { id: 'variant', names: { shopee: ['Tên phân loại hàng', 'Variation Name'], tiktok: ['Variation', 'Phân loại'], lazada: ['variation'], any: ['Phân loại hàng'] } },
  { id: 'sku', names: { shopee: ['SKU phân loại hàng', 'SKU Reference No.'], tiktok: ['Seller SKU', 'SKU người bán'], lazada: ['sellerSku', 'Seller SKU'], any: ['SKU', 'Mã SKU'] } },
  { id: 'productSku', names: { shopee: ['SKU sản phẩm', 'Parent SKU Reference No.', 'Parent SKU'] } },
  { id: 'buyerName', names: { shopee: ['Người Mua', 'Username (Buyer)'], tiktok: ['Buyer Username', 'Tên người dùng của người mua'] } },
  { id: 'trackingNo', names: { shopee: ['Mã vận đơn', 'Tracking Number'], tiktok: ['Tracking ID', 'Mã vận đơn'], lazada: ['trackingCode', 'Tracking Code'] } },
  { id: 'currency', names: { any: ['Currency', 'Tiền tệ', 'Đơn vị tiền tệ'] } },
];

const PRODUCTS: Field[] = [
  { id: 'productId', names: { shopee: ['Mã Sản phẩm', 'Product ID'], tiktok: ['Product ID', 'ID sản phẩm'], lazada: ['Product ID', 'Item ID'] } },
  { id: 'name', names: { any: ['Tên Sản phẩm', 'Product Name', 'Tên hàng', 'Tên hàng hóa'] } },
  { id: 'variant', names: { shopee: ['Tên phân loại hàng', 'Tên phân loại', 'Variation Name'], tiktok: ['Variation', 'Variation Value', 'Phân loại'], lazada: ['Variations Combo', 'Variation'], any: ['Phân loại hàng'] } },
  { id: 'sku', names: { shopee: ['SKU phân loại', 'SKU phân loại hàng', 'Variation SKU', 'SKU'], any: ['SKU người bán', 'Seller SKU', 'SellerSKU', 'SKU', 'Mã SKU', 'Mã hàng'] } },
  { id: 'productSku', names: { shopee: ['SKU sản phẩm', 'Parent SKU'] } },
  { id: 'price', names: { tiktok: ['Retail Price', 'Giá bán lẻ'], lazada: ['SpecialPrice', 'Special Price', 'Price'], any: ['Giá', 'Price', 'Giá bán'] } },
  { id: 'stock', names: { any: ['Số lượng', 'Stock', 'Quantity', 'Kho hàng', 'Tồn kho', 'Số lượng tồn'] } },
  { id: 'cost', names: { any: ['Giá vốn', 'Cost Price', 'Cost', 'Giá nhập', 'Giá mua'] } },
  { id: 'appliesFrom', names: { any: ['Áp dụng từ', 'Áp dụng từ ngày', 'Từ ngày'] } },
];

const PAYOUTS: Field[] = [
  { id: 'orderId', names: { shopee: ['Mã đơn hàng', 'Order ID'], tiktok: ['Order/adjustment ID', 'ID đơn hàng/điều chỉnh', 'Order ID', 'ID đơn hàng'], lazada: ['Order No.', 'Order No', 'Order Number', 'Số đơn hàng'], any: ['Mã đơn'] } },
  { id: 'relatedOrderId', names: { tiktok: ['Related order ID', 'ID đơn hàng liên quan'] } },
  { id: 'type', names: { tiktok: ['Type', 'Loại', 'Loại giao dịch'] } },
  { id: 'level', names: { shopee: ['Xem theo', 'View By'] } },
  { id: 'lineId', names: { lazada: ['Order Item No.', 'Order Item No', 'Order Item ID'] } },
  { id: 'payoutRef', names: { lazada: ['Statement', 'Statement Number', 'Bảng sao kê', 'Kỳ sao kê'], tiktok: ['Payout ID', 'Payment ID', 'Statement ID'], any: ['Mã thanh toán', 'Mã đợt thanh toán', 'Mã giao dịch'] } },
  { id: 'settledAt', names: { shopee: ['Ngày hoàn thành thanh toán', 'Payout Completed Date'], tiktok: ['Order settled time', 'Statement Date', 'Payment date', 'Thời gian quyết toán đơn hàng'], lazada: ['Transaction Date', 'Ngày giao dịch'], any: ['Ngày thanh toán', 'Ngày quyết toán'] } },
  { id: 'gross', names: { shopee: ['Giá sản phẩm', 'Tổng tiền hàng', 'Product Price'], tiktok: ['Subtotal after seller discounts', 'Net sales'], any: ['Doanh thu'] } },
  { id: 'refund', many: true, names: { shopee: ['Số tiền hoàn lại', 'Số tiền bạn hoàn lại cho Người mua', 'Refund Amount'], tiktok: ['Refund subtotal after seller discounts'], any: ['Hoàn tiền'] } },
  { id: 'commission', many: true, names: { shopee: ['Phí cố định', 'Phí Dịch Vụ', 'Commission Fee', 'Service Fee'], tiktok: ['TikTok Shop commission fee', 'Referral fee', 'Phí hoa hồng TikTok Shop'], any: ['Phí hoa hồng', 'Hoa hồng sàn', 'Commission'] } },
  { id: 'paymentFee', many: true, names: { shopee: ['Phí thanh toán', 'Transaction Fee'], tiktok: ['Transaction fee', 'Phí giao dịch', 'Credit card handling fee'], any: ['Payment Fee'] } },
  { id: 'shippingFee', many: true, names: { shopee: ['Phí vận chuyển Người mua trả', 'Phí vận chuyển thực tế', 'Phí vận chuyển được trợ giá từ Shopee', 'Shipping Fee Paid by Buyer', 'Actual Shipping Fee'], tiktok: ['Seller shipping fee', 'Phí vận chuyển của người bán'] } },
  { id: 'affiliate', many: true, names: { shopee: ['Phí hoa hồng Tiếp thị liên kết', 'Affiliate Commission', 'Affiliate Commission Fee'], tiktok: ['Affiliate commission', 'Affiliate partner commission', 'Affiliate Shop Ads commission', 'Hoa hồng liên kết'] } },
  { id: 'returnCost', many: true, names: { shopee: ['Phí vận chuyển trả hàng', 'Phí trả hàng', 'Reverse Shipping Fee'], tiktok: ['Refund administration fee', 'Return shipping fee'] } },
  { id: 'tax', many: true, names: { any: ['Thuế', 'Thuế GTGT', 'Thuế TNCN', 'Withholding Tax'] } },
  { id: 'otherFee', many: true, names: { tiktok: ['SFP service fee', 'Voucher Xtra service fee', 'Flash sale service fee', 'LIVE Specials service fee'], any: ['Phí khác', 'Other fee'] } },
  { id: 'net', names: { shopee: ['Tổng tiền đã thanh toán', 'Total Released Amount'], tiktok: ['Total settlement amount', 'Settlement amount', 'Tổng số tiền quyết toán', 'Payment amount'], any: ['Thực nhận', 'Số tiền thực nhận'] } },
  { id: 'feeName', names: { lazada: ['Fee Name', 'Tên phí', 'Transaction Type'] } },
  { id: 'amount', names: { lazada: ['Amount', 'Amount(Include Tax)', 'Số tiền'], any: ['Số tiền', 'Amount'] } },
  { id: 'paid', names: { lazada: ['Paid Status', 'Trạng thái thanh toán'] } },
  { id: 'currency', names: { any: ['Currency', 'Tiền tệ', 'Đơn vị tiền tệ'] } },
];

const DAY = ['Ngày', 'Date', 'Thời gian', 'By Day', 'Day', 'Tháng', 'Month'];
const ADS: Field[] = [
  { id: 'day', names: { any: DAY } },
  { id: 'amount', names: { shopee: ['Chi phí', 'Expense'], tiktok: ['Cost', 'Chi phí', 'Total cost'], lazada: ['Spend', 'Chi tiêu'], any: ['Chi phí', 'Số tiền', 'Amount', 'Cost', 'Spend'] } },
  { id: 'note', names: { shopee: ['Tên Dịch vụ Hiển thị', 'Ad Name', 'Tên quảng cáo'], tiktok: ['Campaign name', 'Tên chiến dịch'], lazada: ['Campaign Name', 'Tên chiến dịch'], any: ['Chiến dịch', 'Campaign', 'Ghi chú'] } },
  { id: 'currency', names: { any: ['Currency', 'Tiền tệ', 'Đơn vị tiền tệ'] } },
];
const COSTS: Field[] = [
  { id: 'day', names: { any: ['Ngày', 'Ngày chi', 'Date', 'Tháng', 'Month'] } },
  { id: 'amount', names: { any: ['Số tiền', 'Chi phí', 'Amount', 'Thành tiền'] } },
  { id: 'type', names: { any: ['Loại', 'Loại chi phí', 'Khoản mục', 'Danh mục', 'Type', 'Category'] } },
  { id: 'note', names: { any: ['Ghi chú', 'Nội dung', 'Diễn giải', 'Mô tả', 'Note', 'Description', 'Khoản chi'] } },
  { id: 'owner', names: { any: ['Shop', 'Cửa hàng', 'Sàn', 'Platform'] } },
];
const BANK: Field[] = [
  { id: 'day', names: { any: ['Ngày giao dịch', 'Transaction Date', 'Ngày GD', 'Thời gian giao dịch', 'Ngày hạch toán', 'Ngày hiệu lực', 'Posting Date', 'Ngày', 'Date'] } },
  { id: 'credit', names: { any: ['Số tiền ghi có', 'Ghi có', 'Phát sinh có', 'Tiền vào', 'Credit', 'Credit Amount', 'Có'] } },
  { id: 'debit', names: { any: ['Số tiền ghi nợ', 'Ghi nợ', 'Phát sinh nợ', 'Tiền ra', 'Debit', 'Debit Amount', 'Nợ'] } },
  { id: 'amount', names: { any: ['Số tiền', 'Số tiền giao dịch', 'Amount', 'Giá trị giao dịch'] } },
  { id: 'direction', names: { any: ['Nợ/Có', 'Ghi nợ/Ghi có', 'Debit/Credit', 'Dr/Cr', 'Loại giao dịch'] } },
  { id: 'description', names: { any: ['Nội dung giao dịch', 'Nội dung', 'Mô tả', 'Diễn giải', 'Nội dung chi tiết', 'Transactions in detail', 'Description', 'Remark'] } },
  { id: 'reference', names: { any: ['Số tham chiếu', 'Mã giao dịch', 'Số bút toán', 'Số CT', 'Reference No.', 'Reference', 'Transaction No.'] } },
  { id: 'currency', names: { any: ['Loại tiền', 'Currency', 'Tiền tệ'] } },
];

export const FIELDS: Record<ImportKind, readonly Field[]> = { orders: ORDERS, products: PRODUCTS, payouts: PAYOUTS, ads: ADS, costs: COSTS, bank: BANK };

/** Fields that hold amounts of money. */
export const MONEY_FIELDS: ReadonlySet<string> = new Set(['orderTotal', 'lineTotal', 'unitPrice', 'price', 'cost', 'gross', 'refund', ...FEE_PARTS, 'net', 'amount', 'credit', 'debit']);

/** Each entry: at least one of these is needed. What is matched already can ask for more. */
export function needsOf(kind: ImportKind, has: ReadonlySet<string>, o: Pick<ImportOptions, 'month'> = {}): string[][] {
  switch (kind) {
    case 'orders':
      return [['orderId'], ['createdAt'], ['status'], ['orderTotal', 'lineTotal', 'unitPrice']];
    case 'products':
      return [['name', 'sku'], ['cost', 'price'], ...(has.has('price') && !has.has('cost') ? [['productId'], ['name'], ['stock']] : [])];
    case 'payouts':
      return [['orderId', 'payoutRef'], ['settledAt'], ['net', 'amount']];
    case 'ads':
    case 'costs':
      return [...(o.month ? [] : [['day']]), ['amount']];
    case 'bank':
      return [['day'], ['amount', 'credit', 'debit']];
  }
}

export const missingFields = (kind: ImportKind, has: ReadonlySet<string>, o: Pick<ImportOptions, 'month'> = {}): string[][] => needsOf(kind, has, o).filter((any) => !any.some((f) => has.has(f)));

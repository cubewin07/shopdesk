import type { UnusualLimits, UnusualReason } from '../core/orders/unusual';

/** Unusual orders in Vietnamese: the app's window, its notifications and Nhật ký use the same words. */
export const unusualReason = {
  late_to_ship: 'Chưa gửi hàng',
  slow_delivery: 'Giao quá lâu',
  large_order: 'Đơn lớn bất thường',
  low_price: 'Giá quá thấp',
  repeat_buyer: 'Khách hay hủy, trả',
  cancel_rate: 'Hủy tăng nhanh',
  return_rate: 'Trả hàng tăng nhanh',
} satisfies Record<UnusualReason, string>;

/** Several orders in one notification: "12 đơn chưa gửi hàng, 2 đơn giao quá lâu". A jump is about many orders already. */
export const unusualSummary = {
  late_to_ship: (n: number) => `${n} đơn chưa gửi hàng`,
  slow_delivery: (n: number) => `${n} đơn giao quá lâu`,
  large_order: (n: number) => `${n} đơn lớn bất thường`,
  low_price: (n: number) => `${n} đơn bán giá quá thấp`,
  repeat_buyer: (n: number) => `${n} đơn của khách hay hủy, trả`,
  cancel_rate: () => 'đơn hủy tăng nhanh',
  return_rate: () => 'đơn trả hàng tăng nhanh',
} satisfies Record<UnusualReason, (n: number) => string>;

/** Each rule's limit, read as one sentence: "Đơn chưa gửi sau" + "3 ngày". */
export const unusualLimit = {
  shipDays: { label: 'Đơn chưa gửi sau', value: (n: number) => `${n} ngày` },
  deliveryDays: { label: 'Đơn đang giao quá', value: (n: number) => `${n} ngày` },
  largeTimes: { label: 'Tổng tiền hoặc số lượng gấp', value: (n: number) => `${n} lần đơn thường` },
  priceBelow: { label: 'Giá bán thấp hơn giá thường', value: (n: number) => `${n}%` },
  buyerLost: { label: 'Khách hủy hoặc trả từ', value: (n: number) => `${n} đơn` },
  rateTimes: { label: 'Tỷ lệ hủy hoặc trả tăng gấp', value: (n: number) => `${n} lần` },
} satisfies Record<keyof UnusualLimits, { label: string; value: (n: number) => string }>;
export const unusualOff = 'Không báo';

/** The reasons of `unusual.ts` in words. Each says the figures behind it, so the owner can judge it without opening anything. */
const money = (n: number) => `${Math.round(n).toLocaleString('vi-VN')} ₫`;
const percent = (share: number) => `${Math.round(share * 100)}%`;
const times = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: n < 10 ? 1 : 0 });

export const unusualText = {
  lateToShip: (days: number, limit: number) => `Khách đặt đã ${days} ngày mà shop chưa gửi hàng (báo từ ${limit} ngày)`,
  slowDelivery: (days: number, limit: number) => `Khách đặt đã ${days} ngày mà hàng vẫn đang giao (báo từ ${limit} ngày)`,
  largeTotal: (total: number, normal: number, orders: number) => `Tổng ${money(total)}, gấp ${times(total / normal)} lần đơn thường của shop (${money(normal)}, tính từ ${orders} đơn)`,
  largeQuantity: (units: number, normal: number, orders: number) => `Mua ${units} sản phẩm, đơn thường của shop chỉ ${times(normal)} (tính từ ${orders} đơn)`,
  lowPrice: (product: string, price: number, normal: number, sales: number, fromTotal: boolean) =>
    `${product} bán ${money(price)}${fromTotal ? ' (tính từ tổng đơn)' : ''}, thấp hơn ${percent(1 - price / normal)} so với giá thường ${money(normal)} (tính từ ${sales} lần bán)`,
  // Platforms don't always say who cancelled, so neither do we.
  repeatBuyer: (cancelled: number, returned: number, orders: number, days: number) =>
    `Khách này có ${[cancelled && `${cancelled} đơn hủy`, returned && `${returned} đơn trả`].filter(Boolean).join(' và ')} trong ${orders} đơn đặt ${days} ngày qua`,
  rate: (kind: 'cancel' | 'return', product: string | null, r: { lost: number; orders: number; days: number; before: number }) =>
    `${product ?? 'Cả shop'}: ${r.lost} trong ${r.orders} đơn đặt ${r.days} ngày qua bị ${kind === 'cancel' ? 'hủy' : 'trả'} (${percent(r.lost / r.orders)}), trước đó chỉ ${percent(r.before)}`,
};

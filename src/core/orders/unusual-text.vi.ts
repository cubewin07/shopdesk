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

import type { Product, Review } from '../types';

const DAY = 86_400_000;

/** [days ago, product, stars, answered, comment] */
const REVIEWS: [number, number, number, boolean, string][] = [
  [0.2, 0, 5, false, 'Chảo đẹp, cầm chắc tay, chống dính tốt.'],
  [0.6, 1, 2, false, 'Nồi giao tới bị móp một bên, mong shop hỗ trợ đổi.'],
  [1.1, 0, 5, true, ''],
  [1.8, 2, 4, true, 'Hàng ổn, giao hơi chậm.'],
  [2.5, 4, 5, true, 'Dùng được bếp từ, nóng nhanh.'],
  [3.4, 0, 1, true, 'Dùng 2 tuần đã bong lớp chống dính.'],
  [5, 3, 5, false, ''],
  [7, 1, 3, false, 'Nồi mỏng hơn mình nghĩ.'],
  [12, 2, 5, true, 'Đóng gói cẩn thận.'],
  [20, 0, 5, true, ''],
  [33, 4, 4, true, ''],
  [58, 1, 5, true, 'Mua lần thứ hai rồi, rất ưng.'],
];

/** Invented ratings for demos, tests and screenshots of Đánh giá. The same on every launch, counted back from now. */
export function demoReviews(products: readonly Product[], now = Date.now()): Review[] {
  return REVIEWS.map(([daysAgo, product, rating, replied, comment], i) => {
    const p = products[product % products.length]!;
    return { platformOrderId: `R${1000 + i}`, platformProductId: p.platformProductId, productName: p.name, rating, comment, replied, createdAt: new Date(now - daysAgo * DAY).toISOString() };
  });
}

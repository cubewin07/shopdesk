import { expect, test } from 'vitest';
import type { OrderStatus } from '../../../connectors/types';
import { vi } from '../../i18n/vi';
import { formatMoney, isAlertStatus, normalizeVi, ORDER_STATUSES, orderStatusLabel } from './format';

test('money is shown in Vietnamese đồng', () => {
  expect(formatMoney(129000, 'VND').replace(/ /g, ' ')).toBe('129.000 ₫');
});

test('return and cancel requests are alert statuses', () => {
  expect(isAlertStatus('return_refund')).toBe(true);
  expect(isAlertStatus('cancel_requested')).toBe(true);
  expect(isAlertStatus('shipping')).toBe(false);
  expect(orderStatusLabel('shopee', 'return_refund')).toBe('Trả hàng/Hoàn tiền');
});

test('to_ship uses per-platform wording and other statuses fall back to vi.orderStatus', () => {
  expect(orderStatusLabel('shopee', 'to_ship')).toBe('Chờ lấy hàng');
  expect(orderStatusLabel('tiktok', 'to_ship')).toBe('Chờ vận chuyển');
  expect(orderStatusLabel('lazada', 'to_ship')).toBe('Chờ đóng gói');
  expect(orderStatusLabel('fake', 'to_ship')).toBe('Chờ lấy hàng');

  const rest = ORDER_STATUSES.filter((s): s is Exclude<OrderStatus, 'to_ship'> => s !== 'to_ship');
  for (const platform of ['shopee', 'tiktok', 'lazada', 'fake'] as const) {
    for (const status of rest) {
      expect(orderStatusLabel(platform, status)).toBe(vi.orderStatus[status]);
    }
  }
});

test('normalizeVi strips Vietnamese diacritics and maps đ to d', () => {
  expect(normalizeVi('Chảo Đá')).toBe('chao da');
  expect(normalizeVi('Đơn Hàng')).toBe('don hang');
});

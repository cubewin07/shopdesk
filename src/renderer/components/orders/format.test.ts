import { expect, test } from 'vitest';
import type { OrderStatus } from '../../../connectors/types';
import { vi } from '../../i18n/vi';
import { formatMoney, formatWhen, isAlertStatus, ORDER_STATUSES, orderStatusLabel } from './format';

test('money is shown in Vietnamese đồng', () => {
  expect(formatMoney(129000, 'VND').replace(/ /g, ' ')).toBe('129.000 ₫');
});

test('dates read as today, yesterday, day/month, and the full date for another year', () => {
  const now = new Date(2026, 11, 22, 10, 0).getTime();
  const at = (y: number, m: number, d: number) => formatWhen(new Date(y, m - 1, d, 7, 40).toISOString(), now);
  expect(at(2026, 12, 22)).toBe('Hôm nay, 07:40');
  expect(at(2026, 12, 21)).toBe('Hôm qua, 07:40');
  expect(at(2026, 12, 3)).toBe('03/12, 07:40');
  expect(at(2025, 12, 3)).toBe('03/12/2025');
  expect(formatWhen('')).toBe('');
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

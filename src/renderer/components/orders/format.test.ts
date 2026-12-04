import { expect, test } from 'vitest';
import { formatMoney, isAlertStatus, orderStatusLabel } from './format';

test('money is shown in Vietnamese đồng', () => {
  expect(formatMoney(129000, 'VND').replace(/ /g, ' ')).toBe('129.000 ₫');
});

test('return and cancel requests are alert statuses', () => {
  expect(isAlertStatus('return_refund')).toBe(true);
  expect(isAlertStatus('cancel_requested')).toBe(true);
  expect(isAlertStatus('shipping')).toBe(false);
  expect(orderStatusLabel.return_refund).toBe('Trả hàng/Hoàn tiền');
});

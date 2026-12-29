import { expect, test } from 'vitest';
import { readAmount } from './amount';

test('the ways an amount is typed', () => {
  for (const s of ['95000', '95.000', '95,000', '95k', '95K', ' 95 000 ₫', '95.000đ', '95 nghìn']) expect(readAmount(s), s).toEqual({ amount: 95_000 });
  expect(readAmount('1.250.000')).toEqual({ amount: 1_250_000 });
  expect(readAmount('1,5tr')).toEqual({ amount: 1_500_000 });
  expect(readAmount('99,5k')).toEqual({ amount: 99_500 });
  expect(readAmount('7 triệu')).toEqual({ amount: 7_000_000 });
  expect(readAmount('0')).toEqual({ amount: 0 });
});

test('what could be read in two ways is asked about, not guessed', () => {
  for (const s of ['', 'abc', '95.00', '1.500k', '9.5.000', '-5000', '95,5']) expect(readAmount(s), s).toEqual({ error: expect.stringContaining('Chưa đọc được') });
  expect(readAmount('95')).toEqual({ error: '95 ₫ thì quá nhỏ. Nếu là 95 nghìn, gõ 95k.' });
});

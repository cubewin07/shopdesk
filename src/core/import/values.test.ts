import { describe, expect, test } from 'vitest';
import { BAD, codeOf, dateOrderOf, moneyOf, monthOf, numberOf, whenOf, worksBothWays } from './values';

describe('numbers', () => {
  test.each([
    ['1.234.567', 1234567],
    ['1.234.567 ₫', 1234567],
    ['₫1,234,567', 1234567],
    ['199.000đ', 199000],
    ['1.234.567,50 VND', 1234567.5],
    ['1,234,567.50', 1234567.5],
    ['150000.00', 150000],
    ['150000.000', 150000],
    ['1.234', 1234],
    ['12.5', 12.5],
    ['0.500', 0.5],
    ['-12.000', -12000],
    ['−12.000', -12000],
    ['(12.000)', -12000],
    ['12.000-', -12000],
    ['+ 5.000.000', 5000000],
    ['0', 0],
    [' 1\u00a0234 567 ', 1234567],
    [199000, 199000],
  ])('%s', (cell, n) => expect(numberOf(cell)).toBe(n));

  test.each(['', '-', '/', 'N/A', null])('%j says nothing', (cell) => expect(numberOf(cell)).toBeNull());
  test.each(['12.34.567', '1.23.4,5', 'abc', '12 USD', '1.2.3', '5,8E+17', true, { wall: '2026-12-29T00:00:00' }])('%j is no number', (cell) => expect(numberOf(cell)).toBe(BAD));
  test('money is whole đồng', () => expect(moneyOf('1.234,6')).toBe(1235));
});

describe('codes', () => {
  test.each([
    ['261201ABCDEF', '261201ABCDEF'],
    [' #A1 ', 'A1'],
    [12345, '12345'],
    ['580000000000000001', '580000000000000001'],
    ['', null],
  ])('%s', (cell, code) => expect(codeOf(cell)).toBe(code));
  test('a rounded code is not a code', () => {
    expect(codeOf('5.8E+17')).toBe(BAD);
    expect(codeOf(5.8e17)).toBe(BAD);
    // Excel keeps 15 digits: the 16th is a 0 that may have been anything.
    expect(codeOf(4123456789012340)).toBe(BAD);
    expect(codeOf(372812345678901)).toBe('372812345678901');
    expect(codeOf('4123456789012341')).toBe('4123456789012341');
  });
});

describe('dates are read in Vietnam time', () => {
  test.each([
    ['29/12/2026 14:05', '2026-12-29T07:05:00.000Z'],
    ['29-12-2026 14:05:09', '2026-12-29T07:05:09.000Z'],
    ['5/1/2026', '2026-01-04T17:00:00.000Z'],
    ['14:05 29/12/2026', '2026-12-29T07:05:00.000Z'],
    ['2026-12-29 14:05', '2026-12-29T07:05:00.000Z'],
    ['2026/12/29', '2026-12-28T17:00:00.000Z'],
    ['2026-12-29T07:05:00Z', '2026-12-29T07:05:00.000Z'],
    ['2026-12-29T14:05:00+07:00', '2026-12-29T07:05:00.000Z'],
    ['20261229', '2026-12-28T17:00:00.000Z'],
    ['29 Dec 2026 14:05', '2026-12-29T07:05:00.000Z'],
    ['17 December 2026', '2026-12-16T17:00:00.000Z'],
    ['Dec 29, 2026 02:05 PM', '2026-12-29T07:05:00.000Z'],
    ['29/12/2026 12:05 AM', '2026-12-28T17:05:00.000Z'],
    [{ wall: '2026-12-29T14:05:00' }, '2026-12-29T07:05:00.000Z'],
  ])('%j', (cell, iso) => expect(whenOf(cell)).toMatchObject({ iso }));

  test('the day is the day in Vietnam', () => {
    expect(whenOf('01/12/2026 00:30')).toEqual({ iso: '2026-11-30T17:30:00.000Z', day: '2026-12-01' });
    expect(whenOf('30/11/2026 18:00', 'dmy', 0)).toMatchObject({ day: '2026-12-01' });
  });
  test.each(['31/02/2026', '29/13/2026', '12/2026', 'hôm qua', 46385, '29/12/1026', '29/12/2026 25:00', '29/12/26'])('%j is no date', (cell) => expect(whenOf(cell)).toBe(BAD));
  test('nothing says nothing', () => expect(whenOf(' ')).toBeNull());

  test('a column that only works month first is read month first, all of it', () => {
    expect(dateOrderOf(['05/12/2026', '12/29/2026 10:00'])).toBe('mdy');
    expect(whenOf('05/12/2026', 'mdy')).toMatchObject({ day: '2026-05-12' });
    expect(dateOrderOf(['05/12/2026', '29/12/2026'])).toBe('dmy');
    expect(dateOrderOf(['12/29/2026', '29/12/2026'])).toBe('dmy');
    expect(dateOrderOf(['10:00 12/29/2026'])).toBe('mdy');
  });
  test('one that works both ways settles nothing', () => {
    expect(dateOrderOf(['05/12/2026', '06/12/2026'])).toBeNull();
    expect(['05/12/2026', '10:00 05/12/2026', '12/12/2026', '29/12/2026', '2026-12-05', null].map(worksBothWays)).toEqual([true, true, false, false, false, false]);
  });

  test('months', () => {
    expect(['11/2026', 'Tháng 11/2026', '2026-11', 'thang 13/2026', '2026'].map(monthOf)).toEqual(['2026-11-01', '2026-11-01', '2026-11-01', null, null]);
  });
});

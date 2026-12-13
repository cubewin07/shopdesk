import { expect, test } from 'vitest';
import { normalizeVi } from './normalize';

test('normalizes Vietnamese diacritics, đ, case, and whitespace', () => {
  expect(normalizeVi('Chảo Đá')).toBe('chao da');
  expect(normalizeVi('Đường phố Hà Nội')).toBe('duong pho ha noi');
  expect(normalizeVi('  Nồi   Inox  3 Đáy ')).toBe('noi inox 3 day');
  expect(normalizeVi('')).toBe('');
});

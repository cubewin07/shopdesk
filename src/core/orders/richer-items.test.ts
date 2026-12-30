import { expect, test } from 'vitest';
import { saysLess } from './richer-items';

const order = (...items: { name: string; variant?: string; sku?: string; price?: number; unnamed?: true }[]) => ({ total: 100, items: items.map((i) => ({ quantity: 1, price: 0, ...i })) });

test('a size counts, also without a price or an SKU: a row with names only never replaces it', () => {
  const named = order({ name: 'Chảo' });
  const sized = order({ name: 'Chảo', variant: '28cm' });
  expect(saysLess(named, sized)).toBe(true);
  expect(saysLess(sized, named)).toBe(false);
  expect(saysLess(sized, order({ name: 'Chảo', variant: '28cm', sku: 'C28', price: 100 }))).toBe(true);
  expect(saysLess(order({ name: 'Chảo' }, { name: '+1 món khác', unnamed: true }), named)).toBe(true);
});

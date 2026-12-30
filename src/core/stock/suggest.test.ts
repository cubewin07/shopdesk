import { describe, expect, test } from 'vitest';
import { lacksSize, suggester, type Suggestable } from './suggest';

const g = (sku: string, name: string, over: Partial<Suggestable> = {}): Suggestable => ({ id: sku, sku, name, active: true, sellable: 5, prices: {}, ...over });
const goods = [
  g('P304-16', 'Nồi 16 3đ 304 q.đũa nk', { prices: { le: 350_000, si: 200_000 } }),
  g('P304-20', 'Nồi 20 3đ 304 q.đũa nk', { prices: { le: 470_000 } }),
  g('P430-16', 'Nồi 16 3đ 430 q.đũa nk', { prices: { le: 300_000 } }),
  g('C20', 'Chảo 20 3 lớp cán đúc cd', { prices: { le: 400_000 } }),
  g('C20+NK', 'Chảo chống dính 3 lớp 20cm nắp kính', { prices: { le: 480_000 } }),
  g('NK20', 'Nắp kính 20 2 chân'),
  g('NI20', 'Nắp inox 20'),
  g('S24', 'Bộ 2 nồi xửng 3đáy inox 430 nắp kính 20-32 cm - 24cm - Mặc định'),
  g('S28', 'Bộ 2 nồi xửng 3đáy inox 430 nắp kính 20-32 cm - 28cm - Mặc định'),
];
const suggest = suggester(goods);
const first = (name: string, variant = '', price: number | null = null, sku: string | null = null) => suggest({ name, variant, price, sku })[0]?.sku;

describe('goods suggested for a listing', () => {
  test('its size decides, wherever it is written; another size is never offered', () => {
    const listing = { name: 'Nồi inox 304 nắp kính, 3 đáy, size 16cm | 18cm | 20cm', price: 349_000 };
    expect(first(listing.name, 'Nồi 16cm', listing.price)).toBe('P304-16');
    expect(first(listing.name, 'Nồi 20cm', 469_000)).toBe('P304-20');
    expect(suggest({ ...listing, variant: 'Nồi 16cm' }).map((x) => x.sku)).not.toContain('P304-20');
    expect(suggest({ ...listing, variant: 'Nồi 18cm' })).toEqual([]);
  });

  test('goods named after a range of sizes have only the last one', () => {
    expect(first('Bộ nồi xửng 3 đáy inox 430 nắp kính size 20cm | 24cm | 28cm', '28 cm')).toBe('S28');
  });

  test('steel, the lid and what a lid is made of tell goods apart', () => {
    expect(first('Nồi inox 430 3 đáy nắp kính', '16cm')).toBe('P430-16');
    expect(first('Chảo chống dính 3 lớp', 'Không nắp, 20cm')).toBe('C20');
    expect(first('Chảo chống dính 3 lớp', 'Có nắp 20cm')).toBe('C20+NK');
    expect(first('Vung kính cường lực dùng cho nồi, chảo 16-32cm', 'nắp 20cm')).toBe('NK20');
    expect(first('Nắp inox đậy nồi', '20cm')).toBe('NI20');
  });

  test('an SKU written another way still points to its goods', () => {
    expect(first('Chảo', '', null, 'c20-nk')).toBe('C20+NK');
  });

  test('nothing is offered for goods the stock list has nothing like, or that are no longer kept', () => {
    expect(suggest({ name: 'Ly sứ hoa văn', price: 20_000 })).toEqual([]);
    expect(suggester([g('A', 'Ly sứ hoa văn', { active: false })])({ name: 'Ly sứ hoa văn', price: null })).toEqual([]);
  });

  test('a product of several sizes sold without saying which gets no suggestion; a set has them all', () => {
    expect(lacksSize({ name: 'Nồi inox 16cm / 18cm' })).toBe(true);
    expect(lacksSize({ name: 'Nồi inox 16cm / 18cm', variant: 'Mặc định' })).toBe(true);
    expect(lacksSize({ name: 'Nồi inox 16cm / 18cm', variant: '16cm' })).toBe(false);
    expect(lacksSize({ name: 'Nồi inox 16cm' })).toBe(false);
    expect(lacksSize({ name: 'Bộ nồi 16cm, 18cm' })).toBe(false);
    expect(first('Nồi inox 304 nắp kính 16cm / 20cm')).toBeUndefined();
  });
});

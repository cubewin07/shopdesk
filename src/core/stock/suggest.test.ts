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
const { likely: suggest } = suggester(goods);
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

  test('a set of five is not one of two', () => {
    const { likely: sets } = suggester([g('B2', 'Bộ 2 nồi inox nắp kính'), g('B5', 'Bộ 5 inox q.đũa nk')]);
    expect(sets({ name: 'BỘ NỒI INOX NẮP KÍNH 5 MÓN', variant: 'Mặc định', price: null })[0]?.sku).toBe('B5');
  });

  test('an SKU written another way still points to its goods', () => {
    expect(first('Chảo', '', null, 'c20-nk')).toBe('C20+NK');
  });

  test('nothing is offered for goods the stock list has nothing like, or that are no longer kept', () => {
    expect(suggest({ name: 'Ly sứ hoa văn', price: 20_000 })).toEqual([]);
    expect(suggester([g('A', 'Ly sứ hoa văn', { active: false })]).likely({ name: 'Ly sứ hoa văn', price: null })).toEqual([]);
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

describe('a listing that shows the very stock of its goods', () => {
  const pots = [g('A', 'Nồi 20 3đ 304 q.đũa nk', { sellable: 12 }), g('B', 'Nồi táo 20 3đ 304 q.oval nk', { sellable: 7 }), g('C', 'Nắp kính 20', { sellable: 7 }), g('D', 'Chảo 20 430 cd', { sellable: 12 })];
  const listing = { name: 'Nồi inox 304 nắp kính 3 đáy size 18cm | 20cm', variant: 'Nồi 20cm', price: null };

  test('is that one, also when the words alone point to another', () => {
    const { likely, sure } = suggester(pots);
    expect(likely(listing)[0]?.sku).toBe('A');
    expect(likely({ ...listing, listed: 7 })[0]?.sku).toBe('B');
    expect(sure({ ...listing, listed: 7 })?.goods.sku).toBe('B');
  });

  test('is not sure without that number, with none left, or when the words speak against it', () => {
    const { sure } = suggester(pots);
    expect([sure(listing), sure({ ...listing, listed: 8 }), sure({ ...listing, listed: 0 })]).toEqual([null, null, null]);
    expect(suggester([pots[0]!, g('E', 'Chảo 20 430 cd', { sellable: 5 })]).sure({ ...listing, listed: 5 })).toBeNull();
  });

  test('is not sure when two alike have the same stock', () => {
    expect(suggester([g('A', 'Nồi 20 3đ 304 nk', { sellable: 7 }), g('B', 'Nồi 20 3đ 304 nk đáy đứng', { sellable: 7 })]).sure({ ...listing, listed: 7 })).toBeNull();
  });

  test('is not sure where lid or number of pieces differ: a combo often has the stock of its scarcest part', () => {
    const pan = { name: 'Chảo inox 304 Fivestar 20cm / 24cm', price: null, listed: 7 };
    const { sure } = suggester([g('P', 'Chảo 20 304 (Five star)', { sellable: 7 }), g('S', 'Bộ 3 304 nk (Five star) Q18.N20.24', { sellable: 4 })]);
    expect(sure({ ...pan, variant: 'Không nắp 20cm' })?.goods.sku).toBe('P');
    expect(sure({ ...pan, variant: 'Có nắp 20cm' })).toBeNull();
    const set = { name: 'Bộ nồi inox 304 Fivestar nắp kính 18cm 20cm 24cm', price: null, listed: 4 };
    expect(sure({ ...set, variant: 'Bộ 3 nồi' })?.goods.sku).toBe('S');
    expect(sure({ ...set, variant: 'Bộ 4 nồi chảo' })).toBeNull();
  });

  test('is not sure where one size is only part of what is sold, or the price is far off', () => {
    const { sure } = suggester([g('P', 'Nồi 20 304 (Five star)', { sellable: 7, prices: { 'Giá bán lẻ': 600_000 } })]);
    const pot = { name: 'Nồi inox 304 Fivestar 18cm / 20cm', listed: 7 };
    expect(sure({ ...pot, variant: '20cm', price: 590_000 })?.goods.sku).toBe('P');
    expect(sure({ ...pot, variant: 'combo N18+N20', price: 590_000 })).toBeNull();
    expect(sure({ ...pot, variant: '20cm', price: 1_750_000 })).toBeNull();
  });

  test('is not sure where a pan or steamer comes with one of them only', () => {
    const { sure } = suggester([g('S', 'Bộ 3 304 nk (Five star) Q18.N20.24', { sellable: 6 }), g('X', 'Bộ 4 430 nk (Five star) Q18.N20.24.cx24', { sellable: 9 })]);
    const set = (steel: string, listed: number, variant: string) => sure({ name: `Bộ nồi inox ${steel} Fivestar nắp kính`, variant, price: null, listed })?.goods.sku;
    expect([set('304', 6, 'Bộ nồi'), set('304', 6, 'Bộ nồi chảo'), set('430', 9, 'Bộ nồi xửng'), set('430', 9, 'Bộ nồi')]).toEqual(['S', undefined, 'X', undefined]);
  });

  test('needs the best words too where only a few are left', () => {
    const few = (n: number) => suggester([g('A', 'Nồi 20 3đ 304 q.đũa nk', { sellable: 50 }), g('B', 'Nồi táo 20 3đ 304 q.oval nk', { sellable: n })]).sure({ ...listing, listed: n })?.goods.sku;
    expect([few(7), few(2)]).toEqual(['B', undefined]);
  });
});

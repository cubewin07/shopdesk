import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

const COMPONENTS = join(import.meta.dirname, 'components');
const INBOX = readdirSync(join(COMPONENTS, 'inbox')).filter((f) => f.endsWith('.tsx') && !f.includes('.test.') && !f.startsWith('._')).map((f) => join('inbox', f));
const RAIL = ['Rail.tsx', 'PageNav.tsx', 'ShopList.tsx', 'PauseToggle.tsx', 'rail-row.tsx'];

/** 13 times and labels, 14 supporting text and buttons, 16 names and messages, 20 the open buyer; the logo has its own. */
const SIZES = new Set(['text-note', 'text-sm', 'text-base', 'text-xl', 'text-[27px]']);

test.each([...INBOX, ...RAIL])('%s keeps to the type scale and one bold weight', (file) => {
  const source = readFileSync(join(COMPONENTS, file), 'utf8');
  const sizes = source.match(/\btext-(?:\[[\d.]+(?:px|rem)\]|xs|sm|base|lg|\dxl|xl|note)(?![\w-])/g) ?? [];
  expect(sizes.filter((s) => !SIZES.has(s))).toEqual([]);
  expect((source.match(/\bfont-(?:thin|light|medium|bold|extrabold|black)\b/g) ?? []).filter((w) => !(file === 'Rail.tsx' && w === 'font-bold'))).toEqual([]);
});

/** The statistics pages: the same scale. The headline figures and their stars are the only larger ones; bold is for the display face. */
const STATISTICS = ['overview', 'reviews'].flatMap((dir) => readdirSync(join(COMPONENTS, dir)).filter((f) => f.endsWith('.tsx') && !f.includes('.test.')).map((f) => join(dir, f)));

test.each(STATISTICS)('%s keeps small text to the type scale', (file) => {
  const source = readFileSync(join(COMPONENTS, file), 'utf8');
  const small = [...source.matchAll(/\btext-\[([\d.]+)px\]/g)].filter((m) => Number(m[1]) < 30);
  expect(small.map((m) => m[0])).toEqual([]);
  const bold = source.split('\n').filter((line) => /\bfont-bold\b/.test(line) && !line.includes('font-display'));
  expect(bold).toEqual([]);
});

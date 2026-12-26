import { expect, test } from 'vitest';
import { dataFolder } from './data-folder';

const base = { appData: '/Users/a/Library/Application Support', packaged: true, override: undefined };

test('the installed app keeps the default folder, with the real shops', () => {
  expect(dataFolder(base)).toBeNull();
});

test('pnpm start never opens the real data: the installed app encrypts the shop cookies and it could not read them', () => {
  expect(dataFolder({ ...base, packaged: false })).toBe('/Users/a/Library/Application Support/ShopDesk Dev');
});

test('SHOPDESK_USER_DATA wins for tests and extra profiles', () => {
  expect(dataFolder({ ...base, override: '/tmp/x' })).toBe('/tmp/x');
  expect(dataFolder({ ...base, packaged: false, override: '/tmp/x' })).toBe('/tmp/x');
});

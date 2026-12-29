import balooLatin from '@fontsource-variable/baloo-2/files/baloo-2-latin-wght-normal.woff2?inline';
import balooVietnamese from '@fontsource-variable/baloo-2/files/baloo-2-vietnamese-wght-normal.woff2?inline';
import latin400 from '@fontsource/be-vietnam-pro/files/be-vietnam-pro-latin-400-normal.woff2?inline';
import latin600 from '@fontsource/be-vietnam-pro/files/be-vietnam-pro-latin-600-normal.woff2?inline';
import vietnamese400 from '@fontsource/be-vietnam-pro/files/be-vietnam-pro-vietnamese-400-normal.woff2?inline';
import vietnamese600 from '@fontsource/be-vietnam-pro/files/be-vietnam-pro-vietnamese-600-normal.woff2?inline';

const VIETNAMESE = 'U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB';
const face = (family: string, weight: string, url: string, range?: string) =>
  `@font-face{font-family:"${family}";font-weight:${weight};src:url(${url}) format("woff2");${range ? `unicode-range:${range};` : ''}}`;

/** The app's own fonts, inside the page: a page that is printed loads nothing from anywhere. */
export const FONT_FACES = [
  face('Be Vietnam Pro', '400', latin400),
  face('Be Vietnam Pro', '400', vietnamese400, VIETNAMESE),
  face('Be Vietnam Pro', '600', latin600),
  face('Be Vietnam Pro', '600', vietnamese600, VIETNAMESE),
  face('Baloo 2', '400 800', balooLatin),
  face('Baloo 2', '400 800', balooVietnamese, VIETNAMESE),
].join('');

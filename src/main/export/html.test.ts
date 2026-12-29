import { expect, test } from 'vitest';
import { html } from './html';

test('values are escaped wherever they stand, and parts made with html are not escaped twice', () => {
  const name = '<img src=x onerror="alert(1)"> & \'nồi\'';
  const part = html`<b>${name}</b>`;
  expect(part.text).toBe('<b>&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &#39;nồi&#39;</b>');
  expect(html`<ul>${[part, html`<li>${2}</li>`]}</ul>`.text).toBe(`<ul>${part.text}<li>2</li></ul>`);
});

test('what is left out leaves nothing behind, but 0 is said', () => {
  expect(html`a${null}${undefined}${false}${''}b${0}`.text).toBe('ab0');
});

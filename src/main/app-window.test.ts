import { describe, expect, it } from 'vitest';
import { isAppUrl } from './app-window';

describe('isAppUrl', () => {
  it('allows the dev server origin, any path', () => {
    expect(isAppUrl('http://localhost:5173/', 'http://localhost:5173')).toBe(true);
    expect(isAppUrl('http://localhost:5173/index.html#x', 'http://localhost:5173')).toBe(true);
  });

  it('allows the bundled file, with a hash or query', () => {
    const app = 'file:///Applications/ShopDesk.app/renderer/main_window/index.html';
    expect(isAppUrl(app, app)).toBe(true);
    expect(isAppUrl(`${app}#inbox`, app)).toBe(true);
  });

  it('refuses anything else', () => {
    expect(isAppUrl('https://evil.example/', 'http://localhost:5173')).toBe(false);
    expect(isAppUrl('http://localhost:5174/', 'http://localhost:5173')).toBe(false);
    expect(isAppUrl('file:///etc/passwd', 'file:///Applications/ShopDesk.app/renderer/main_window/index.html')).toBe(false);
    expect(isAppUrl('javascript:alert(1)', 'http://localhost:5173')).toBe(false);
    expect(isAppUrl('not a url', 'http://localhost:5173')).toBe(false);
  });
});

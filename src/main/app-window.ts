import type { WebContents } from 'electron';

/**
 * True when `url` is the app's own renderer. The dev server is matched by origin; the bundled
 * page by exact file path (any hash or query).
 */
export function isAppUrl(url: string, appUrl: string): boolean {
  let target: URL;
  let app: URL;
  try {
    target = new URL(url);
    app = new URL(appUrl);
  } catch {
    return false;
  }
  if (target.protocol !== app.protocol) return false;
  if (app.protocol === 'file:') return target.pathname === app.pathname;
  return target.origin === app.origin;
}

/**
 * The app's window carries the preload bridge (`window.shopdesk`), so it must never show anything
 * but our own renderer: block navigation elsewhere and every pop-up.
 */
export function lockToAppUrl(wc: WebContents, appUrl: string): void {
  wc.on('will-navigate', (e, url) => {
    if (!isAppUrl(url, appUrl)) e.preventDefault();
  });
  wc.on('will-redirect', (e, url) => {
    if (!isAppUrl(url, appUrl)) e.preventDefault();
  });
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
}

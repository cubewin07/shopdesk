/** Pages of a login: opening one again after a restart helps nobody. */
const LOGIN_HOST = /^(accounts?|passport|login|sso)\./i;
const LOGIN_PATH = /(^|[/_-])(log-?in|sign-?in|log-?out|sign-?out|sign-?up|register|verify|verification|captcha|passport|sso|oauth2?|callback)([/_.-]|$)/i;
/** Address parts that may hold a login key. Those are never stored. */
const KEY = /token|ticket|secret|session|passw|otp|signature|auth|spc_|^(code|sign|state|key)$/i;

/** Nothing to see: no page has arrived yet, or the page blanked itself. */
export const isBlankPage = (url: string): boolean => url === '' || url === 'about:blank';

/** banhang.shopee.vn → shopee.vn: the platform's other sites (ads, chat) count as the shop's pages too. */
const siteOf = (host: string): string => (host.includes('.') ? host.slice(host.indexOf('.') + 1) : host);

/**
 * The address to store so a shop opens again where the owner left off, or null when the page is not
 * worth going back to: blank and error pages, login pages, and sites that aren't the platform's.
 */
export function pageToReopen(url: string, homeUrl: string): string | null {
  if (!URL.canParse(url)) return null;
  const page = new URL(url);
  const home = new URL(homeUrl);
  const site = siteOf(home.hostname);
  if (page.protocol !== home.protocol) return null;
  if (page.hostname !== site && !page.hostname.endsWith(`.${site}`)) return null;
  if (LOGIN_HOST.test(page.hostname) || LOGIN_PATH.test(page.pathname)) return null;
  for (const name of new Set(page.searchParams.keys())) if (KEY.test(name)) page.searchParams.delete(name);
  if (KEY.test(page.hash)) page.hash = '';
  return page.toString();
}

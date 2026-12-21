import type { PageHandle } from '../types';

export interface PageRequest {
  method: 'GET' | 'POST';
  /** A Seller Center API path on the page's own origin, e.g. `/api/selleraccount/shop_info/`. */
  path: string;
  query?: Record<string, string | number | boolean>;
  body?: unknown;
}

export interface PageResponse {
  status: number;
  redirected: boolean;
  /** Where the request ended, with the session parameters removed. */
  finalUrl: string;
  json: unknown;
}

const SAFE_PATH = /^\/api\/[A-Za-z0-9_\-/.]*$/;

/**
 * One self-contained script for `executeJavaScript` in the shop's worker view. Like Seller Center
 * itself, it appends `SPC_CDS=<cookie>&SPC_CDS_VER=2` (docs/platforms/shopee.md); that value stays in
 * the page and is stripped from what comes back.
 */
export function pageFetchScript(req: PageRequest): string {
  if (!SAFE_PATH.test(req.path) || req.path.includes('..')) throw new Error(`refusing page fetch path: ${req.path}`);
  const query = Object.entries(req.query ?? {}).map(([k, v]) => [k, String(v)]);
  const spec = JSON.stringify({ method: req.method, path: req.path, query, body: req.body === undefined ? null : JSON.stringify(req.body) });
  return `(async () => {
  const spec = ${spec};
  const params = new URLSearchParams(spec.query);
  const cds = document.cookie.split('; ').find((c) => c.startsWith('SPC_CDS='));
  if (cds) { params.set('SPC_CDS', cds.slice(8)); params.set('SPC_CDS_VER', '2'); }
  const qs = params.toString();
  const init = { method: spec.method, credentials: 'include', headers: { accept: 'application/json' } };
  if (spec.body !== null) { init.body = spec.body; init.headers['content-type'] = 'application/json'; }
  const res = await fetch(spec.path + (qs ? '?' + qs : ''), init);
  let json = null;
  try { json = JSON.parse(await res.text()); } catch (e) { json = null; }
  const finalUrl = String(res.url).replace(/([?&])SPC_CDS(_VER)?=[^&]*/g, '$1').replace(/[?&]+$/, '').replace(/&&+/g, '&').replace(/\\?&/, '?');
  return { status: res.status, redirected: res.redirected, finalUrl, json };
})()`;
}

export function pageFetch(worker: PageHandle, req: PageRequest): Promise<PageResponse> {
  return worker.executeJavaScript<PageResponse>(pageFetchScript(req));
}

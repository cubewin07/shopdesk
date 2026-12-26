import type { PageHandle } from '../types';

export interface ChatRequest {
  method: 'GET' | 'POST';
  /** A read-only chat API path, e.g. `/webchat/api/v1.2/mini/conversations`. */
  path: string;
  query?: Record<string, string | number | boolean>;
  body?: unknown;
}

export interface ChatResponse {
  /** 0 when no request was made (`error`). */
  status: number;
  json: unknown;
  /** `no_chat_session`: Seller Center's chat hasn't logged in in this page; ShopDesk never logs it in. */
  error?: 'no_chat_session' | 'network';
}

const SAFE_PATH = /^\/webchat\/api\/v1\.2\/mini\/[A-Za-z0-9_\-/]*$/;
/** Calls that change state on Shopee (opened, read) or log in. ShopDesk only reads. */
const STATEFUL = /\/(open|enter|exit|read|login)(\/|$)/;

/**
 * One self-contained script for `executeJavaScript` in the shop's worker view. It adds what Seller
 * Center's own chat adds to every call (docs/platforms/shopee.md → Q4): the `mini-session` token as a
 * Bearer header, `_uid`, `csrf_token` (cookie CTOKEN), `SPC_CDS_CHAT`, region and `_api_source`. The
 * token and cookies stay in the page; only the status and JSON come back.
 */
export function chatFetchScript(req: ChatRequest): string {
  if (!SAFE_PATH.test(req.path) || req.path.includes('..') || STATEFUL.test(req.path)) throw new Error(`refusing chat fetch path: ${req.path}`);
  const query = Object.entries(req.query ?? {}).map(([k, v]) => [k, String(v)]);
  const spec = JSON.stringify({ method: req.method, path: req.path, query, body: req.body === undefined ? null : JSON.stringify(req.body) });
  return `(async () => {
  const spec = ${spec};
  let session = null;
  try { session = JSON.parse(localStorage.getItem('mini-session') || 'null'); } catch (e) { session = null; }
  if (!session || typeof session.token !== 'string' || !session.token) return { status: 0, json: null, error: 'no_chat_session' };
  const cookie = (name) => { const c = document.cookie.split('; ').find((x) => x.startsWith(name + '=')); return c ? c.slice(name.length + 1) : ''; };
  const params = new URLSearchParams(spec.query);
  if (session.user && session.user.uid) params.set('_uid', String(session.user.uid));
  const csrf = cookie('CTOKEN');
  if (csrf) params.set('csrf_token', csrf);
  const cds = cookie('SPC_CDS_CHAT');
  if (cds) params.set('SPC_CDS_CHAT', cds);
  params.set('x-shop-region', 'VN');
  params.set('_api_source', 'sc');
  const init = { method: spec.method, credentials: 'include', headers: { Authorization: 'Bearer ' + session.token, 'x-shop-region': 'VN' } };
  if (spec.body !== null) { init.body = spec.body; init.headers['content-type'] = 'application/json'; }
  let res;
  try { res = await fetch(spec.path + '?' + params.toString(), init); } catch (e) { return { status: 0, json: null, error: 'network' }; }
  let json = null;
  try { json = JSON.parse(await res.text()); } catch (e) { json = null; }
  return { status: res.status, json };
})()`;
}

export function chatFetch(worker: PageHandle, req: ChatRequest): Promise<ChatResponse> {
  return worker.executeJavaScript<ChatResponse>(chatFetchScript(req));
}

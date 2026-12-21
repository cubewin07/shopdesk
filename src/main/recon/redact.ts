/**
 * Redaction and filtering for the dev-only recon recorder (Phase 8). Captures stay local and
 * git-ignored; this keeps secrets out of them anyway.
 */

export const BODY_CAP = 200 * 1024;

// Seller Center (VN) also calls regional hosts: seller.shopee.sg, *.shopee.com.
const SHOPEE_HOST = /(^|\.)shopee\.(vn|sg|com)$|(^|\.)shopeemobile\.com$|(^|\.)susercontent\.com$/i;
const SENSITIVE_URL = /login|logout|auth|passport|account\/(security|verify)|otp|captcha|password|token|signin|signup|register/i;
const SECRET_HEADERS = new Set(['cookie', 'set-cookie', 'authorization', 'x-csrftoken']);
const SECRET_KEY = /token|password|passwd|secret|cookie|csrf|session|otp/i;
const REDACTED = '<redacted>';

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

/** Shopee traffic that is not about signing in. */
export function isRecordable(url: string): boolean {
  return SHOPEE_HOST.test(hostOf(url)) && !SENSITIVE_URL.test(url);
}

/** Header names only. Secret values never; `x-*`/`af-*` values cut to 12 characters. */
export function safeHeaders(h: Record<string, unknown> = {}): Record<string, string> {
  const res: Record<string, string> = {};
  for (const [k, v] of Object.entries(h)) {
    const key = k.toLowerCase();
    if (SECRET_HEADERS.has(key)) res[key] = REDACTED;
    else if (key.startsWith('x-') || key.startsWith('af-')) {
      const s = String(v);
      res[key] = s.length > 12 ? `${s.slice(0, 12)}…` : s;
    } else res[key] = '';
  }
  return res;
}

function scrub(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(scrub);
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, SECRET_KEY.test(k) ? REDACTED : scrub(x)]));
  }
  return v;
}

/** JSON (or a socket.io frame: digits then JSON) loses secret-named values; everything is capped. */
export function redactBody(text: string): string {
  const m = /^(\d*)([[{][\s\S]*)$/.exec(text);
  if (m) {
    try {
      return (m[1] + JSON.stringify(scrub(JSON.parse(m[2]!)))).slice(0, BODY_CAP);
    } catch {
      /* not JSON: fall through */
    }
  }
  return text.slice(0, BODY_CAP);
}

const SECRET_PARAM = /token|csrf|session|SPC_CDS(?!_VER)|SPC_CDS_CHAT|password|otp|secret/i;

/** URLs keep their shape; values of session and token query parameters are replaced. */
export function safeUrl(url: string): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return url;
  }
  let changed = false;
  for (const key of Array.from(u.searchParams.keys())) {
    if (SECRET_PARAM.test(key)) {
      u.searchParams.set(key, '<redacted>');
      changed = true;
    }
  }
  return changed ? u.toString() : url;
}

const ALLOWED = new Set(['http:', 'https:', 'fake-seller:']);

/** Typed address bar text → a URL the workspace may load, or null. Never javascript:, file:, data: … */
export function normalizeAddress(input: string): string | null {
  const text = input.trim();
  if (!text || /\s/.test(text)) return null;
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(text);
  let url: URL;
  try {
    url = new URL(hasScheme ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (!ALLOWED.has(url.protocol)) return null;
  if (!hasScheme && !url.hostname.includes('.')) return null;
  return url.toString();
}

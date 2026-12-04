export type PopupSource = 'workspace' | 'worker' | 'popup';

const WEB = new Set(['http:', 'https:', 'fake-seller:']);

/**
 * What to do with window.open / target=_blank. Web pages open in a window on the shop's own
 * session; anything else (mailto:, app links, javascript:) is denied rather than handed to the OS.
 */
export function popupAction(url: string, from: PopupSource): 'window' | 'deny' {
  if (from === 'worker') return 'deny';
  if (url === '' || url === 'about:blank') return 'window';
  try {
    return WEB.has(new URL(url).protocol) ? 'window' : 'deny';
  } catch {
    return 'deny';
  }
}

import { fakePhoto } from '../../connectors/fake/fake-photo';
import { shopeePhoto } from '../../connectors/shopee/photo';
import type { MessageKind, PhotoLinks } from '../../connectors/types';
import type { Platform } from '../../core/domain';
import type { MessageMedia } from '../../core/inbox/inbox-store';

export { PHOTO_SCHEME } from '../../shared/photo';

export const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
/** Pictures only. No SVG: it can carry scripts. */
const PICTURES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

export interface PhotoServerDeps {
  messageMedia(messageId: string): MessageMedia | null;
  /** Fetches over the shop's own connection, without its cookies; null when the shop is not loaded. */
  fetchAs(shopId: string, url: string): Promise<Response | null>;
}

/** Links are read from the stored message and checked by platform. A platform without a reader here shows no photos. */
function photoLinks(platform: Platform, kind: MessageKind, payload: unknown): PhotoLinks | null {
  if (kind !== 'image') return null;
  if (platform === 'shopee') return shopeePhoto(payload);
  if (platform === 'fake') return fakePhoto(payload);
  return null;
}

/** What the screen is told: that there is a photo, and its shape, so nothing jumps when it loads. */
export function photoSize(platform: Platform, kind: MessageKind, payload: unknown): { width: number; height: number } | null {
  const p = photoLinks(platform, kind, payload);
  return p && { width: p.width, height: p.height };
}

const refused = (status: 404 | 502) => new Response(null, { status });

/** Answers `shopdesk-photo://thumb/<message id>` and `…://full/<message id>`. The screen names a message, never a link. */
export async function servePhoto(address: string, deps: PhotoServerDeps): Promise<Response> {
  let links: PhotoLinks | null = null;
  let shopId = '';
  let size = '';
  try {
    const u = new URL(address);
    size = u.host;
    const media = deps.messageMedia(decodeURIComponent(u.pathname.slice(1)));
    if (media) {
      shopId = media.shopId;
      links = photoLinks(media.platform, media.kind, media.payload);
    }
  } catch {
    return refused(404);
  }
  if (!links || (size !== 'thumb' && size !== 'full')) return refused(404);
  try {
    const res = await deps.fetchAs(shopId, links[size]);
    const type = res?.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';
    if (!res?.ok || !PICTURES.has(type) || Number(res.headers.get('content-length') ?? 0) > MAX_PHOTO_BYTES) return refused(502);
    const body = await res.arrayBuffer();
    if (body.byteLength > MAX_PHOTO_BYTES) return refused(502);
    return new Response(body, { headers: { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=3600' } });
  } catch {
    return refused(502);
  }
}

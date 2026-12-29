import { z } from 'zod';
import type { PhotoLinks } from '../types';

/** Where chat photos are kept: every photo seen from 2026-03 to 2026-12 (docs/platforms/shopee.md). No login is needed to read one. */
const PHOTO_ORIGIN = 'https://img.sp.mms.shopee.sg';

const Size = z.number().positive().finite();
const PhotoContentSchema = z.object({ url: z.string(), thumb_url: z.string().nullish(), thumb_width: Size, thumb_height: Size });

/** The link when it is on the photo server; never another host, whatever a message says. */
function onPhotoServer(link: string, base?: string): string | null {
  try {
    const u = new URL(link, base);
    return u.origin === PHOTO_ORIGIN && !u.username && !u.password ? u.href : null;
  } catch {
    return null;
  }
}

/** A photo message's links. `thumb_url` is a name beside the full photo, not a whole link. */
export function shopeePhoto(content: unknown): PhotoLinks | null {
  const c = PhotoContentSchema.safeParse(content);
  const full = c.success ? onPhotoServer(c.data.url) : null;
  if (!c.success || !full) return null;
  const small = c.data.thumb_url ? onPhotoServer(c.data.thumb_url, full) : null;
  return { full, thumb: small ?? full, width: c.data.thumb_width, height: c.data.thumb_height };
}

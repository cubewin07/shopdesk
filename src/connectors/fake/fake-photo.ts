import { z } from 'zod';
import type { PhotoLinks } from '../types';
import { FAKE_SELLER_SCHEME } from './fake-origin';

const FakePhotoSchema = z.object({ url: z.string().startsWith(`${FAKE_SELLER_SCHEME}://images/`), width: z.number().positive(), height: z.number().positive() });

/** The fake platform's photos (development and tests only). */
export function fakePhoto(payload: unknown): PhotoLinks | null {
  const p = FakePhotoSchema.safeParse(payload);
  return p.success ? { full: p.data.url, thumb: p.data.url, width: p.data.width, height: p.data.height } : null;
}

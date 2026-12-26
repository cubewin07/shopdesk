import { z } from 'zod';
import type { SessionState } from '../types';
import type { PageRequest, PageResponse } from './page-api';

/** Seller Center answers this only for a logged-in seller (docs/platforms/shopee.md → Q1). */
export const SHOP_INFO: PageRequest = { method: 'GET', path: '/api/selleraccount/shop_info/' };

const ShopInfoSchema = z.object({
  code: z.literal(0),
  data: z.object({ shop_id: z.union([z.number(), z.string()]), name: z.string() }).passthrough(),
});

const VERIFY = /\/verify|captcha/i;

export function sessionStateOf(r: PageResponse): SessionState {
  if (VERIFY.test(r.finalUrl)) return 'verification_required';
  if (r.redirect || r.status === 401 || r.status === 403) return 'logged_out';
  if (r.status === 200 && ShopInfoSchema.safeParse(r.json).success) return 'ok';
  return 'unknown';
}

export function identityOf(r: PageResponse): { platformShopId: string; name: string } {
  const info = ShopInfoSchema.parse(r.json);
  return { platformShopId: String(info.data.shop_id), name: info.data.name };
}

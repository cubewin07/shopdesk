import { beforeEach, expect, test, vi } from 'vitest';
import { MAX_PHOTO_BYTES, photoSize, servePhoto, type PhotoServerDeps } from './photo-server';

const url = 'https://img.sp.mms.shopee.sg/vn-1';
const payload = { url, thumb_url: 'vn-1@small', thumb_width: 400, thumb_height: 300 };
const jpeg = (headers: Record<string, string> = {}) => new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/jpeg', ...headers } });
let deps: PhotoServerDeps;

beforeEach(() => {
  deps = {
    messageMedia: vi.fn((id: string) => (id === 'm1' ? { shopId: 's1', platform: 'shopee' as const, kind: 'image' as const, payload } : null)),
    fetchAs: vi.fn(async () => jpeg()),
  };
});

test('serves the small or the full photo of a message, fetched as its shop', async () => {
  const res = await servePhoto('shopdesk-photo://thumb/m1', deps);
  expect([res.status, res.headers.get('content-type'), res.headers.get('x-content-type-options')]).toEqual([200, 'image/jpeg', 'nosniff']);
  expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  expect(deps.fetchAs).toHaveBeenLastCalledWith('s1', 'https://img.sp.mms.shopee.sg/vn-1@small');
  await servePhoto('shopdesk-photo://full/m1?try=2', deps);
  expect(deps.fetchAs).toHaveBeenLastCalledWith('s1', url);
});

test('an unknown message, another kind, a strange link or a bad address fetches nothing', async () => {
  expect((await servePhoto('shopdesk-photo://thumb/nope', deps)).status).toBe(404);
  expect((await servePhoto('shopdesk-photo://other/m1', deps)).status).toBe(404);
  expect((await servePhoto('shopdesk-photo://thumb/%', deps)).status).toBe(404);
  deps.messageMedia = () => ({ shopId: 's1', platform: 'shopee', kind: 'text', payload });
  expect((await servePhoto('shopdesk-photo://thumb/m1', deps)).status).toBe(404);
  deps.messageMedia = () => ({ shopId: 's1', platform: 'shopee', kind: 'image', payload: { ...payload, url: 'https://evil.example/x' } });
  expect((await servePhoto('shopdesk-photo://thumb/m1', deps)).status).toBe(404);
  expect(deps.fetchAs).not.toHaveBeenCalled();
});

test('only pictures come through, and not huge ones', async () => {
  const status = async (res: Response | null) => {
    deps.fetchAs = async () => res;
    return (await servePhoto('shopdesk-photo://full/m1', deps)).status;
  };
  expect(await status(jpeg({ 'content-type': 'text/html' }))).toBe(502);
  expect(await status(jpeg({ 'content-type': 'image/svg+xml' }))).toBe(502);
  expect(await status(jpeg({ 'content-length': String(MAX_PHOTO_BYTES + 1) }))).toBe(502);
  expect(await status(new Response(new Uint8Array(MAX_PHOTO_BYTES + 1), { headers: { 'content-type': 'image/png' } }))).toBe(502);
  expect(await status(new Response('', { status: 403 }))).toBe(502);
  expect(await status(null)).toBe(502);
  deps.fetchAs = async () => { throw new Error('offline'); };
  expect((await servePhoto('shopdesk-photo://full/m1', deps)).status).toBe(502);
});

test('the screen learns only the size of a photo it can show', () => {
  expect(photoSize('shopee', 'image', payload)).toEqual({ width: 400, height: 300 });
  expect(photoSize('shopee', 'text', payload)).toBeNull();
  expect(photoSize('tiktok', 'image', payload)).toBeNull();
});

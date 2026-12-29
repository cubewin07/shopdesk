import { expect, test } from 'vitest';
import { shopeePhoto } from './photo';

const URL_ = 'https://img.sp.mms.shopee.sg/vn-11134200-aaaaa-bbbbbbbb';
const sent = { url: URL_, thumb_url: 'vn-11134200-aaaaa-bbbbbbbb@resize_w400_nl.webp', thumb_width: 400, thumb_height: 711, file_server_id: 0 };

test('a photo has a small and a full version on the same server, and its size', () => {
  expect(shopeePhoto(sent)).toEqual({ full: URL_, thumb: 'https://img.sp.mms.shopee.sg/vn-11134200-aaaaa-bbbbbbbb@resize_w400_nl.webp', width: 400, height: 711 });
});

test('without a small version the full one stands in', () => {
  expect(shopeePhoto({ ...sent, thumb_url: '' })?.thumb).toBe(URL_);
});

test('anything not on the photo server of Shopee, or without a size, is no photo', () => {
  for (const url of ['https://evil.example/a.jpg', 'http://img.sp.mms.shopee.sg/a', 'https://img.sp.mms.shopee.sg.evil.example/a', 'https://u:p@img.sp.mms.shopee.sg/a', 'https://img.sp.mms.shopee.sg:8443/a', 'file:///etc/passwd', 'x']) expect(shopeePhoto({ ...sent, url })).toBeNull();
  for (const thumb_url of ['https://evil.example/a.jpg', '//evil.example/a.jpg', '/\\evil.example/a']) expect(shopeePhoto({ ...sent, thumb_url })?.thumb).toBe(URL_);
  expect(shopeePhoto({ ...sent, thumb_width: 0 })).toBeNull();
  expect(shopeePhoto(null)).toBeNull();
});

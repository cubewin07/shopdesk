import { describe, expect, it } from 'vitest';
import type { Problem } from './types';
import { alertMessage } from './words';

const NOW = Date.parse('2027-01-05T10:00:00+07:00');
const say = (kind: Parameters<typeof alertMessage>[0], ...problems: Problem[]) => alertMessage(kind, problems, { now: NOW, shopName: (id) => (id === 's1' ? 'Shop Thử' : 'Shop Hai'), platformOf: (id) => (id === 's1' ? 'shopee' : 'tiktok'), waitMinutes: 15 });
const inMinutes = (n: number) => new Date(NOW + n * 60_000).toISOString();
const order = (orderId: string, reason: 'low_price' | 'large_order', shopId = 's1'): Problem => ({ kind: 'order', shopId, orderId, reason, detail: `lý do ${reason}` });

describe('alertMessage', () => {
  it('says why a reply failed', () => {
    const failed = (cause: string): Problem => ({ kind: 'failed', shopId: 's1', conversationId: 'c1', buyer: 'Lan', cause });
    expect(say('failed', failed('logged_out'))).toMatchObject({ title: 'Shop Thử: chưa gửi được tin', body: 'Tin cho Lan: shop chưa đăng nhập.' });
    expect(say('failed', failed('E_1234')).body).toBe('Tin cho Lan: sàn không nhận tin.');
    expect(say('failed', failed('stale'), failed('stale')).open).toEqual({ to: 'conversation', conversationId: 'c1' });
  });

  it('names waiting buyers', () => {
    const waiting = (n: number): Problem => ({ kind: 'waiting', shopId: 's1', conversationId: `c${n}`, buyer: `Khách ${n}` });
    expect(say('waiting', waiting(1))).toMatchObject({ title: 'Shop Thử: Khách 1', body: 'Khách chờ quá 15 phút mà chưa có ai trả lời.' });
    expect(say('waiting', waiting(1), waiting(2))).toMatchObject({ title: '2 khách chờ quá 15 phút', body: 'Khách 1, Khách 2', open: { to: 'waiting' } });
  });

  it('counts a return’s time down, the soonest first', () => {
    const back = (orderId: string, minutes: number): Problem => ({ kind: 'return', shopId: 's1', orderId, replyBy: inMinutes(minutes) });
    expect(say('return', back('A', 45)).title).toBe('Còn 45 phút để trả lời đơn trả hàng');
    expect(say('return', back('A', 170), back('B', 119))).toMatchObject({ title: '2 đơn trả hàng sắp hết hạn trả lời', body: 'Gấp nhất là đơn #B (Shop Thử), còn 1 giờ.', open: { to: 'returns' } });
  });

  it('groups unusual orders by reason, and one order with two reasons is one', () => {
    expect(say('order', order('D1', 'low_price'), order('D1', 'large_order'))).toMatchObject({ body: 'Đơn #D1: lý do low_price. lý do large_order', open: { to: 'order', shopId: 's1', orderId: 'D1' } });
    expect(say('order', order('D1', 'low_price'), order('D2', 'low_price')).title).toBe('Shop Thử: 2 đơn bất thường');
    expect(say('order', order('D1', 'low_price'), order('D2', 'low_price', 's2'))).toMatchObject({ title: '2 đơn bất thường', open: { to: 'orders' } });
  });

  it('says what one shop needs, and opens it', () => {
    const shop = (shopId: string, state: Extract<Problem, { kind: 'shop' }>['state']): Problem => ({ kind: 'shop', shopId, state });
    expect(say('shop', shop('s1', 'orders'))).toMatchObject({ title: 'Shop Thử: chưa đọc được đơn hàng', body: 'ShopDesk đang tự thử lại. Đơn mới có thể chưa hiện.', open: { to: 'shop', shopId: 's1' } });
    expect(say('shop', shop('s2', 'logged_out')).body).toBe('Mở shop để đăng nhập. Chưa đăng nhập thì đơn mới không về ShopDesk.');
    expect(say('shop', shop('s1', 'logged_out'), shop('s2', 'logged_out'))).toMatchObject({ title: '2 shop cần đăng nhập lại', open: { to: 'today' } });
  });

  it('says one cause once, for all its shops', () => {
    const shops = (state: Extract<Problem, { kind: 'shops' }>['state'], shopIds: string[], more = {}): Problem => ({ kind: 'shops', state, shopIds, ...more });
    expect(say('shop', shops('offline', []))).toMatchObject({ title: 'Mac đang mất mạng', body: 'ShopDesk tự đọc lại tin và đơn khi có mạng.', open: { to: 'today' } });
    expect(say('shop', shops('shopmanager_closed', ['s1', 's2']))).toMatchObject({ title: 'Shop Manager chưa chạy', body: 'Mở Shop Manager trên máy này để nhận tin của Shop Thử, Shop Hai.', open: { to: 'settings', section: 'settings-shopmanager' } });
    expect(say('shop', shops('unreachable', ['s1']))).toMatchObject({ title: 'Shop Thử: không mở được trang bán hàng', open: { to: 'shop', shopId: 's1' } });
    expect(say('shop', shops('unreachable', ['s1', 's2']))).toMatchObject({ title: 'Không mở được trang của 2 shop', open: { to: 'today' } });
    expect(say('shop', shops('changed', ['s1'], { platform: 'shopee' }))).toMatchObject({ title: 'Shopee đã đổi trang, ShopDesk cần cập nhật', body: 'Tin hoặc đơn của Shop Thử có thể chưa đủ. Bạn không cần đăng nhập lại.' });
  });

  it('opens the setting that gets Claude going again', () => {
    expect(say('claude', { kind: 'claude', state: 'off_duty' })).toMatchObject({ title: 'Claude đã ngừng trực', open: { to: 'settings', section: 'settings-mcp' } });
    expect(say('claude', { kind: 'claude', state: 'invalid_key' }).open).toEqual({ to: 'settings', section: 'settings-autopilot' });
  });

  it('cuts a very long name', () => {
    expect(say('waiting', { kind: 'waiting', shopId: 's1', conversationId: 'c', buyer: 'x'.repeat(500) }).title.length).toBeLessThanOrEqual(90);
  });
});

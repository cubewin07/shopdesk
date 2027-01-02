import { describe, expect, it } from 'vitest';
import type { Problem } from './types';
import { alertMessage } from './words';

const NOW = Date.parse('2027-01-05T10:00:00+07:00');
const say = (kind: Parameters<typeof alertMessage>[0], ...problems: Problem[]) => alertMessage(kind, problems, { now: NOW, shopName: (id) => (id === 's1' ? 'Shop Thử' : 'Shop Hai'), waitMinutes: 15 });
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

  it('opens a shop, or Tổng quan for several', () => {
    const shop = (shopId: string, state: 'logged_out' | 'connection'): Problem => ({ kind: 'shop', shopId, state });
    expect(say('shop', shop('s1', 'connection'))).toMatchObject({ title: 'Shop Thử: đang lỗi kết nối', open: { to: 'shop', shopId: 's1' } });
    expect(say('shop', shop('s1', 'connection'), shop('s2', 'logged_out'))).toMatchObject({ title: '2 shop cần xem lại', body: 'Shop Thử đang lỗi kết nối, Shop Hai cần đăng nhập lại', open: { to: 'today' } });
  });

  it('opens the setting that gets Claude going again', () => {
    expect(say('claude', { kind: 'claude', state: 'off_duty' })).toMatchObject({ title: 'Claude đã ngừng trực', open: { to: 'settings', section: 'settings-mcp' } });
    expect(say('claude', { kind: 'claude', state: 'invalid_key' }).open).toEqual({ to: 'settings', section: 'settings-autopilot' });
  });

  it('cuts a very long name', () => {
    expect(say('waiting', { kind: 'waiting', shopId: 's1', conversationId: 'c', buyer: 'x'.repeat(500) }).title.length).toBeLessThanOrEqual(90);
  });
});

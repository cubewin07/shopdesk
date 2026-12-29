import { beforeEach, expect, test, vi } from 'vitest';
import type { BadProduct } from '../core/reviews/bad-ratings';
import { replyFixture } from '../core/replies/test-helpers';
import { startServiceNotifications } from './service-notifications';

let f: ReturnType<typeof replyFixture>;
let notify: ReturnType<typeof vi.fn<(title: string, body: string) => void>>;
beforeEach(() => {
  f = replyFixture();
  notify = vi.fn();
  startServiceNotifications(f.bus, { inbox: f.inbox, repo: f.repo, notify });
});
const wait = (chat: string) => ({ shopId: f.shop.id, conversationId: f.buyer('Còn nồi không', chat).conversationId, since: new Date().toISOString() });
const product = (name: string): BadProduct => ({ key: name, name, shopIds: [], low: 3, total: 8, average: 3, lastLowAt: '' });

test('one buyer by name, several summed up', () => {
  f.bus.emit({ type: 'buyer.waiting', minutes: 30, waits: [wait('c1')] });
  expect(notify.mock.lastCall).toEqual(['Shop Hà: Khách Hà', 'Khách chờ quá 30 phút mà chưa có ai trả lời.']);
  f.bus.emit({ type: 'buyer.waiting', minutes: 15, waits: ['c1', 'c2', 'c3', 'c4', 'c5'].map(wait) });
  expect(notify.mock.lastCall).toEqual(['5 khách chờ quá 15 phút', 'Khách Hà, Khách Hà, Khách Hà và 2 khách khác']);
  expect(notify).toHaveBeenCalledTimes(2);
});

test('one product with its figures, several by name', () => {
  f.bus.emit({ type: 'product.badlyRated', products: [product('Chảo vân đá')] });
  expect(notify.mock.lastCall).toEqual(['Sản phẩm bị đánh giá thấp', 'Chảo vân đá: 3 trên 8 đánh giá chỉ được 1–3 sao.']);
  f.bus.emit({ type: 'product.badlyRated', products: [product('Chảo vân đá'), product('Nồi inox')] });
  expect(notify.mock.lastCall).toEqual(['2 sản phẩm bị đánh giá thấp', 'Chảo vân đá, Nồi inox']);
});

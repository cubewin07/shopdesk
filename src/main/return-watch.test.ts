import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { EventBus } from '../core/events';
import type { Deadlines, DueSoon } from '../core/tracking/deadlines';
import { RETURN_LOOK_MS, watchDeadlines } from './return-watch';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const due = (platformOrderId: string, minutes: number): DueSoon => ({ shopId: 's', platformOrderId, returnKey: platformOrderId, replyBy: '', hours: 24, leftMs: minutes * 60_000 });

test('tells of one with its time, and of several in one notification', () => {
  let list = [due('A', 179)];
  const notify = vi.fn();
  const told = vi.fn();
  const stop = watchDeadlines(new EventBus(), () => [], { deadlines: { due: () => list, told } as unknown as Deadlines, shopName: () => 'Bếp Thử', notify, onError: (e) => { throw e; } });
  vi.advanceTimersByTime(2_000);
  expect(notify).toHaveBeenLastCalledWith('Còn 2 giờ để trả lời đơn trả hàng', 'Đơn #A (Bếp Thử). Mở Tổng quan, phần Theo dõi đơn.');
  expect(told).toHaveBeenCalledWith(list);
  list = [due('B', 40), due('A', 170)];
  vi.advanceTimersByTime(RETURN_LOOK_MS);
  expect(notify).toHaveBeenLastCalledWith('2 đơn trả hàng sắp hết hạn trả lời', 'Gấp nhất là đơn #B (Bếp Thử), còn 40 phút. Mở Tổng quan, phần Theo dõi đơn.');
  list = [];
  stop();
  vi.advanceTimersByTime(3 * RETURN_LOOK_MS);
  expect(notify).toHaveBeenCalledTimes(2);
});

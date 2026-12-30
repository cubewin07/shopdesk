import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { EventBus } from '../core/events';
import type { StockPage } from '../core/stock/stock-page';
import { STOCK_COALESCE_MS, watchSoldOut } from './stock-watch';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const page = (out: string[]): StockPage =>
  ({ openedAt: 'x', rows: ['a', 'b'].map((id) => ({ id, name: `Hàng ${id}` })), toChange: out.map((goodsId) => ({ goodsId, why: 'oversell', sellable: 0 })) }) as unknown as StockPage;

test('only goods that run out while ShopDesk runs are news, and once', () => {
  let out = ['a'];
  const notify = vi.fn();
  const bus = new EventBus();
  const stop = watchSoldOut(bus, () => page(out), { notify, onError: (e) => { throw e; } });
  const look = () => (bus.emit({ type: 'stock.changed' }), vi.advanceTimersByTime(STOCK_COALESCE_MS));
  look();
  expect(notify).not.toHaveBeenCalled();
  out = ['a', 'b', 'b'];
  look();
  look();
  expect(notify.mock.calls).toEqual([['Vừa hết hàng', 'Hàng b. Còn 2 sản phẩm trên sàn cần chỉnh về 0.']]);
  stop();
});

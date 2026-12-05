import { describe, expect, test, vi } from 'vitest';
import { EventBus } from './events';

describe('EventBus', () => {
  test('delivers only the subscribed event type', () => {
    const bus = new EventBus();
    const removed = vi.fn();
    const err = vi.fn();
    bus.on('shop.removed', removed);
    bus.on('connector.error', err);
    bus.emit({ type: 'shop.removed', shopId: 's1' });
    expect(removed).toHaveBeenCalledWith({ type: 'shop.removed', shopId: 's1' });
    expect(err).not.toHaveBeenCalled();
  });

  test('unsubscribe stops delivery', () => {
    const bus = new EventBus();
    const fn = vi.fn();
    const off = bus.on('shop.removed', fn);
    off();
    bus.emit({ type: 'shop.removed', shopId: 's1' });
    expect(fn).not.toHaveBeenCalled();
  });

  test('a throwing listener does not stop the others', () => {
    const onError = vi.fn();
    const bus = new EventBus(onError);
    const second = vi.fn();
    bus.on('shop.removed', () => {
      throw new Error('boom');
    });
    bus.on('shop.removed', second);
    bus.emit({ type: 'shop.removed', shopId: 's1' });
    expect(second).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledOnce();
  });

  test('onAny receives every event', () => {
    const bus = new EventBus();
    const all = vi.fn();
    bus.onAny(all);
    bus.emit({ type: 'shop.removed', shopId: 's1' });
    bus.emit({ type: 'connector.error', shopId: 's1', error: 'x' });
    expect(all).toHaveBeenCalledTimes(2);
  });
});

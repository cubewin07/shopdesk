import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Detection } from '../../connectors/sapo/detection';
import { DetectionRouter, type RouteTarget } from './router';

const det = (p: Partial<Detection> = {}): Detection => ({ platform: 'shopee', channelPageId: '115905104', channelConversationId: 'c1', messageId: 'm1', at: '2026-12-13T00:00:00Z', ...p });

function target(shopId: string, platform: 'shopee' | 'tiktok', sellerId: string | null, found: Set<string>): RouteTarget & { pokes: string[] } {
  const pokes: string[] = [];
  return { shopId, platform, sellerId, pokes, connector: { detect: vi.fn(async (cid: string) => (pokes.push(cid), found.has(cid))) } };
}

const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('DetectionRouter', () => {
  test('bursts within debounce poke once', async () => {
    const t = target('s1', 'shopee', '115905104', new Set(['c1']));
    const r = new DetectionRouter({ targets: () => [t], onUnmatched: vi.fn() });
    r.route(det({ messageId: 'm1' }));
    await vi.advanceTimersByTimeAsync(10_000);
    r.route(det({ messageId: 'm2' }));
    r.route(det({ messageId: 'm3' }));
    expect(t.pokes).toEqual([]);
    await vi.advanceTimersByTimeAsync(20_000);
    await flush();
    expect(t.pokes).toEqual(['c1']);
  });

  test('shopee routes by sellerId', async () => {
    const a = target('a', 'shopee', '111', new Set(['c1']));
    const b = target('b', 'shopee', '115905104', new Set(['c1']));
    const r = new DetectionRouter({ targets: () => [a, b], onUnmatched: vi.fn(), debounceMs: 0 });
    r.route(det());
    await vi.advanceTimersByTimeAsync(1);
    await flush();
    expect(a.pokes).toEqual([]);
    expect(b.pokes).toEqual(['c1']);
  });

  test('tiktok tries each tiktok target and caches the hit', async () => {
    const shopee = target('s', 'shopee', '1', new Set(['t1', 't2']));
    const x = target('x', 'tiktok', null, new Set());
    const y = target('y', 'tiktok', null, new Set(['t1', 't2']));
    const r = new DetectionRouter({ targets: () => [shopee, x, y], onUnmatched: vi.fn(), debounceMs: 0 });
    r.route(det({ platform: 'tiktok', channelPageId: 'P', channelConversationId: 't1' }));
    await vi.advanceTimersByTimeAsync(1);
    await flush();
    expect(x.pokes).toEqual(['t1']);
    expect(y.pokes).toEqual(['t1']);
    r.route(det({ platform: 'tiktok', channelPageId: 'P', channelConversationId: 't2' }));
    await vi.advanceTimersByTimeAsync(1);
    await flush();
    expect(x.pokes).toEqual(['t1']); // cached page → y
    expect(y.pokes).toEqual(['t1', 't2']);
    expect(shopee.pokes).toEqual([]);
  });

  test('tiktok miss retries then reports unmatched once', async () => {
    const x = target('x', 'tiktok', null, new Set());
    const onUnmatched = vi.fn();
    const r = new DetectionRouter({ targets: () => [x], onUnmatched, debounceMs: 0 });
    r.route(det({ platform: 'tiktok', channelConversationId: 't9' }));
    await vi.advanceTimersByTimeAsync(1);
    await flush();
    expect(x.pokes).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(120_000);
    await flush();
    expect(x.pokes).toHaveLength(2);
    expect(onUnmatched).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(300_000);
    await flush();
    expect(x.pokes).toHaveLength(3);
    expect(onUnmatched).toHaveBeenCalledTimes(1);
    expect(onUnmatched).toHaveBeenCalledWith(expect.objectContaining({ channelConversationId: 't9' }));
  });

  test('tiktok can have its own retry delays, and gets the time of the buyer message', async () => {
    const t = target('t', 'tiktok', null, new Set());
    const onUnmatched = vi.fn();
    const r = new DetectionRouter({ targets: () => [t], onUnmatched, debounceMs: 0, tiktokRetryDelaysMs: [40_000] });
    r.route(det({ platform: 'tiktok' }));
    await vi.advanceTimersByTimeAsync(1);
    expect(onUnmatched).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(40_000);
    expect(onUnmatched).toHaveBeenCalledOnce();
    expect(t.connector.detect).toHaveBeenCalledWith('c1', '2026-12-13T00:00:00Z');
  });

  test('a learned tiktok page is written to the given map', async () => {
    const tiktokPages = new Map<string, string>();
    const r = new DetectionRouter({ targets: () => [target('t', 'tiktok', null, new Set(['c1']))], onUnmatched: vi.fn(), debounceMs: 0, tiktokPages });
    r.route(det({ platform: 'tiktok', channelPageId: 'p1' }));
    await vi.advanceTimersByTimeAsync(1);
    expect([...tiktokPages]).toEqual([['p1', 't']]);
  });

  test('shopee page with no matching shop reports unmatched without retries', async () => {
    const onUnmatched = vi.fn();
    const r = new DetectionRouter({ targets: () => [], onUnmatched, debounceMs: 0 });
    r.route(det({ channelPageId: 'unknown' }));
    await vi.advanceTimersByTimeAsync(1);
    await flush();
    expect(onUnmatched).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(onUnmatched).toHaveBeenCalledTimes(1);
  });

  test('a detect that throws is retried like a miss', async () => {
    const t = target('s1', 'shopee', '115905104', new Set());
    (t.connector.detect as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('ShopManager unreachable'));
    const onUnmatched = vi.fn();
    const r = new DetectionRouter({ targets: () => [t], onUnmatched, debounceMs: 0, retryDelaysMs: [10] });
    r.route(det());
    await vi.advanceTimersByTimeAsync(20);
    await flush();
    expect(t.connector.detect).toHaveBeenCalledTimes(2);
    expect(onUnmatched).toHaveBeenCalledTimes(1);
  });

  test('dispose cancels pending timers', async () => {
    const t = target('s1', 'shopee', '115905104', new Set(['c1']));
    const r = new DetectionRouter({ targets: () => [t], onUnmatched: vi.fn() });
    r.route(det());
    r.dispose();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.pokes).toEqual([]);
  });

  test('logs each step so a live run can be traced: received, retry, matched', async () => {
    const found = new Set<string>();
    const t = target('s1', 'tiktok', null, found);
    const log = vi.fn();
    const r = new DetectionRouter({ targets: () => [t], onUnmatched: vi.fn(), debounceMs: 0, retryDelaysMs: [10], log });
    r.route(det({ platform: 'tiktok', channelPageId: 'p9', channelConversationId: 'c7' }));
    await vi.advanceTimersByTimeAsync(1);
    await flush();
    found.add('c7');
    await vi.advanceTimersByTimeAsync(10);
    await flush();
    expect(log.mock.calls.map((c) => c[0])).toEqual(['sapo detection received', 'sapo detection not in ShopManager yet', 'sapo detection matched']);
    expect(log.mock.calls[2]![1]).toEqual({ platform: 'tiktok', shopId: 's1', attempt: 2 });
  });
});

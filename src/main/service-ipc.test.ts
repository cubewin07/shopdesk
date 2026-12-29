import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { replyFixture } from '../core/replies/test-helpers';
import { ReviewsStore } from '../core/reviews/reviews-store';
import { ChatSyncStore } from '../core/stats/chat-sync-store';
import { DEFAULT_SERVICE_SETTINGS } from '../core/stats/service-settings';
import { WATCH_EVERY_MS } from '../core/stats/service-watch';
import { CHANNELS } from '../shared/ipc';
import { wireService, type ServiceWiring } from './service-ipc';

const NOON = Date.parse('2026-12-22T05:00:00.000Z');
const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
const invoke = async (channel: string, ...args: unknown[]) => handlers.get(channel)!({}, ...args);

let f: ReturnType<typeof replyFixture>;
let service: ServiceWiring;
let notify: ReturnType<typeof vi.fn<(title: string, body: string) => void>>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOON);
  f = replyFixture();
  notify = vi.fn();
  const chats = new ChatSyncStore(f.db);
  chats.start(f.shop.id)([]);
  service = wireService({ ...f, ipc: { handle: (c, fn) => void handlers.set(c, fn), on: () => {} }, reviews: new ReviewsStore(f.db), chats, notify });
});
afterEach(() => {
  service.stop();
  vi.useRealTimers();
});
const query = () => ({ period: { kind: 'today' }, shopIds: [f.shop.id] });

test('the figures, the questions with their chats, and who waits', async () => {
  const chat = f.buyer('Nồi dùng bếp từ được không').conversationId; // just under 10 minutes ago
  expect(await invoke(CHANNELS.serviceReplies, query())).toMatchObject({ bucket: 'hour', total: { received: 1, figures: { asked: 1, answered: 0 } } });
  expect(await invoke(CHANNELS.serviceQuestions, query())).toEqual({ chats: 1, topics: [{ topic: 'induction', chats: 1 }] });
  expect(await invoke(CHANNELS.serviceAskedChats, query(), 'induction')).toMatchObject([{ conversationId: chat, buyerName: 'Khách Hà' }]);
  expect(await invoke(CHANNELS.serviceWaiting)).toEqual([]);
  expect(service.waitingTooLong()).toBe(0);

  await vi.advanceTimersByTimeAsync(21 * WATCH_EVERY_MS);
  expect(await invoke(CHANNELS.serviceWaiting)).toMatchObject([{ conversationId: chat, buyerName: 'Khách Hà', shopId: f.shop.id }]);
  expect(service.waitingTooLong()).toBe(1);
  expect(notify).toHaveBeenCalledOnce();
  service.stop();
  await vi.advanceTimersByTimeAsync(5 * WATCH_EVERY_MS);
  expect(vi.getTimerCount()).toBe(0);
});

test('settings are checked and noted in Nhật ký', async () => {
  expect(await invoke(CHANNELS.serviceSettings)).toEqual(DEFAULT_SERVICE_SETTINGS);
  await invoke(CHANNELS.serviceSetSettings, { ...DEFAULT_SERVICE_SETTINGS, waitMinutes: 10, quiet: null });
  expect(await invoke(CHANNELS.serviceSettings)).toMatchObject({ waitMinutes: 10, quiet: null });
  expect(f.audit.recent(1)).toMatchObject([{ actor: 'operator', action: 'settings.service' }]);
  await expect(invoke(CHANNELS.serviceSetSettings, { ...DEFAULT_SERVICE_SETTINGS, lowRatings: 1 })).rejects.toThrow();
});

test('ratings: complaints and badly rated products, also for Tổng quan', async () => {
  const reviews = new ReviewsStore(f.db);
  const createdAt = new Date(NOON - 3_600_000).toISOString();
  reviews.record(f.shop.id, [1, 2, 1].map((rating, i) => ({ platformOrderId: `o${i}`, platformProductId: 'p', productName: 'Chảo vân đá', rating, comment: 'Giao chậm', replied: false, createdAt })), { from: createdAt, at: createdAt, full: true });
  expect(await invoke(CHANNELS.serviceComplaints, { from: createdAt })).toEqual([{ shopId: f.shop.id, complaint: 'delivery', count: 3 }]);
  expect(await invoke(CHANNELS.serviceBadlyRated)).toMatchObject([{ name: 'Chảo vân đá', low: 3 }]);
  expect(service.badlyRatedProducts()).toBe(1);
  expect(service.source.ratings({ from: NOON - 7_200_000, to: NOON, shopIds: [f.shop.id], everything: true })).toMatchObject({ count: 3 });
  expect(service.source.replies({ from: NOON - 7_200_000, to: NOON, shopIds: [f.shop.id], everything: true })).toMatchObject({ asked: 0 });
});

test('a request that makes no sense is refused', async () => {
  await expect(invoke(CHANNELS.serviceReplies, { period: { kind: 'custom', from: '2026-12-31', to: '2026-12-01' }, shopIds: [] })).rejects.toThrow();
  await expect(invoke(CHANNELS.serviceQuestions, { period: { kind: 'today' } })).rejects.toThrow();
  await expect(invoke(CHANNELS.serviceAskedChats, query(), 'politics')).rejects.toThrow();
  await expect(invoke(CHANNELS.serviceComplaints, { from: 'yesterday' })).rejects.toThrow();
});

import { describe, expect, test, vi } from 'vitest';
import type { Detection } from '../connectors/sapo/detection';
import { MissedChats } from './missed-chats';

const d = (p: Partial<Detection> = {}): Detection => ({ platform: 'tiktok', channelPageId: 'page1', channelConversationId: 'c1', messageId: 'm1', at: '2026-12-17T08:37:00.000Z', ...p });

function setup() {
  let now = 0;
  const tell = vi.fn(async (_text: string) => {});
  const m = new MissedChats({ tell, shopName: (page) => (page === 'page1' ? 'Fivestar Tiktok' : undefined), now: () => now });
  return { m, tell, advance: (ms: number) => (now += ms) };
}

describe('MissedChats', () => {
  test('tells the owner which TikTok shop and when (Vietnam time), and where to answer', () => {
    const { m, tell } = setup();
    m.missed(d());
    expect(tell).toHaveBeenCalledOnce();
    for (const part of ['Fivestar Tiktok', '15:37', 'TikTok']) expect(tell.mock.calls[0]![0]).toContain(part);
  });

  test('an unknown TikTok shop is said to be unknown, not guessed', () => {
    const { m, tell } = setup();
    m.missed(d({ channelPageId: 'other' }));
    expect(tell.mock.calls[0]![0]).toContain('chưa rõ shop nào');
  });

  test('one alert per chat while it waits; a reminder if the buyer writes again 2 hours later', () => {
    const { m, tell, advance } = setup();
    m.missed(d());
    m.missed(d({ messageId: 'm2' }));
    expect(tell).toHaveBeenCalledOnce();
    m.missed(d({ channelConversationId: 'c2' }));
    expect(tell).toHaveBeenCalledTimes(2);
    advance(2 * 3_600_000);
    m.missed(d({ messageId: 'm3' }));
    expect(tell).toHaveBeenCalledTimes(3);
  });

  test('once the shop has answered, the next missed message alerts at once', () => {
    const { m, tell } = setup();
    m.missed(d());
    m.shopAnswered('c1', '2026-12-17T08:40:00.000Z');
    m.missed(d({ messageId: 'm2', at: '2026-12-17T08:41:00.000Z' }));
    expect(tell).toHaveBeenCalledTimes(2);
  });

  test('no alert when the shop answered while AutoShopee was still being tried', () => {
    const { m, tell } = setup();
    m.shopAnswered('c1', '2026-12-17T08:37:25.000Z');
    m.missed(d());
    expect(tell).not.toHaveBeenCalled();
  });

  test("TikTok's automatic reply seconds after the buyer is no answer: the owner is still told", () => {
    const { m, tell } = setup();
    m.shopAnswered('c1', '2026-12-17T08:37:01.000Z');
    m.missed(d());
    expect(tell).toHaveBeenCalledOnce();
  });

  test('Shopee is left to the 90 s poll', () => {
    const { m, tell } = setup();
    m.missed(d({ platform: 'shopee' }));
    expect(tell).not.toHaveBeenCalled();
  });
});

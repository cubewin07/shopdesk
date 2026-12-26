import { EventEmitter } from 'node:events';
import { expect, test } from 'vitest';
import { watchShopeeSharedWorkers } from './shared-workers';

function fakeBrowser() {
  const calls: [string, Record<string, unknown> | undefined, string | undefined][] = [];
  const cdp = Object.assign(new EventEmitter(), {
    async sendCommand(method: string, params?: Record<string, unknown>, sessionId?: string) {
      calls.push([method, params, sessionId]);
      return {};
    },
  });
  return { cdp, calls };
}

test('attaches to Shopee shared workers only, never to pages or other sites, and records them', () => {
  const lines: Record<string, unknown>[] = [];
  const { cdp, calls } = fakeBrowser();
  watchShopeeSharedWorkers(cdp, (l) => lines.push(l));
  expect(calls[0]).toEqual(['Target.setDiscoverTargets', { discover: true }, undefined]);

  const created = (targetId: string, type: string, url: string) => cdp.emit('message', {}, 'Target.targetCreated', { targetInfo: { targetId, type, url } });
  created('p1', 'page', 'https://banhang.shopee.vn/');
  created('w0', 'shared_worker', 'https://seller-vn.tiktok.com/worker.js');
  created('w1', 'shared_worker', 'https://banhang.shopee.vn/chateasy/worker.js?v=0.0.28');
  created('w1', 'shared_worker', 'https://banhang.shopee.vn/chateasy/worker.js?v=0.0.28'); // reported twice
  expect(calls.filter(([m]) => m === 'Target.attachToTarget')).toEqual([['Target.attachToTarget', { targetId: 'w1', flatten: true }, undefined]]);

  cdp.emit('message', {}, 'Target.attachedToTarget', { sessionId: 'S', targetInfo: { type: 'shared_worker', url: 'https://banhang.shopee.vn/chateasy/worker.js?v=0.0.28' } });
  expect(calls).toContainEqual(['Network.enable', expect.anything(), 'S']);
  cdp.emit('message', {}, 'Network.webSocketCreated', { requestId: 'r', url: 'wss://seller-push-ws.shopee.vn/x' }, 'S');
  expect(lines.map((l) => [l.type, l.view, l.target])).toEqual([
    ['target', 'shopee/shared_worker', undefined],
    ['ws_open', 'shopee/shared_worker', 'shared_worker'],
  ]);
});

test('a chat worker restarted by Shopee is picked up by the periodic check, once', async () => {
  const { cdp, calls } = fakeBrowser();
  const targets = [
    { targetId: 'p1', type: 'page', url: 'https://banhang.shopee.vn/', attached: false },
    { targetId: 'w2', type: 'shared_worker', url: 'https://banhang.shopee.vn/chateasy/worker.js', attached: false },
    { targetId: 'w3', type: 'shared_worker', url: 'https://banhang.shopee.vn/chateasy/worker.js', attached: true },
  ];
  cdp.sendCommand = async (method: string, params?: Record<string, unknown>, sessionId?: string) => {
    calls.push([method, params, sessionId]);
    return method === 'Target.getTargets' ? { targetInfos: targets } : {};
  };
  const stop = watchShopeeSharedWorkers(cdp, () => {}, { pollMs: 5 });
  await new Promise((r) => setTimeout(r, 30));
  stop();
  expect(calls.filter(([m]) => m === 'Target.attachToTarget')).toEqual([['Target.attachToTarget', { targetId: 'w2', flatten: true }, undefined]]);
});

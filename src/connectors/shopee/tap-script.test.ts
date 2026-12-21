import vm from 'node:vm';
import { describe, expect, test } from 'vitest';
import { DRAIN_SCRIPT, INSTALL_SCRIPT, joinScript, type TapDrain } from './tap-script';

/** A page with a fake SharedWorker whose ports record everything posted to them. */
function page() {
  const posted: unknown[] = [];
  const ports: FakePort[] = [];
  class FakePort {
    listeners: ((e: { data: unknown }) => void)[] = [];
    started = false;
    addEventListener(_t: string, cb: (e: { data: unknown }) => void) {
      this.listeners.push(cb);
    }
    start() {
      this.started = true;
    }
    postMessage(m: unknown) {
      posted.push(m);
      if ((m as { event?: string }).event === 'calcConnections') for (const cb of this.listeners) cb({ data: { worker_event: 'reportConnections', payload: page.connections } });
    }
    deliver(data: unknown) {
      for (const cb of this.listeners) cb({ data });
    }
  }
  class SharedWorker {
    port = new FakePort();
    constructor(
      public url: string,
      public opts?: unknown,
    ) {
      ports.push(this.port);
    }
  }
  const window: Record<string, unknown> = { SharedWorker };
  window.window = window;
  const ctx = vm.createContext({ window, location: { href: 'https://banhang.shopee.vn/portal' }, URL, Date, Object, Reflect, String });
  const run = <T>(code: string) => vm.runInContext(code, ctx) as T;
  const page = { run, posted, ports, window, connections: 2 };
  return page;
}

describe('Shopee live tap script', () => {
  test("listens on the page's own chat worker port, passively", () => {
    const p = page();
    p.run(INSTALL_SCRIPT);
    // Seller Center's chat SDK creating its worker after our install:
    const sw = p.run<{ url: string; port: { start(): void } }>("new window.SharedWorker('/chateasy/worker.js?v=0.0.28', 'vn_live_seller-push-ws')");
    expect(sw.url).toBe('/chateasy/worker.js?v=0.0.28');
    expect(p.ports[0]!.started).toBe(false); // we never start the page's port ourselves
    p.ports[0]!.deliver({ message_type: 'message', message_content: '{}' });
    const d = p.run<TapDrain>(DRAIN_SCRIPT);
    expect(d.frames).toEqual([{ message_type: 'message', message_content: '{}' }]);
    expect(d.seen).toEqual({ url: 'https://banhang.shopee.vn/chateasy/worker.js?v=0.0.28', name: 'vn_live_seller-push-ws' });
    expect(p.run<TapDrain>(DRAIN_SCRIPT).frames).toEqual([]);
    expect(p.posted).toEqual([]);
  });

  test('other shared workers are left alone', () => {
    const p = page();
    p.run(INSTALL_SCRIPT);
    p.run("new window.SharedWorker('/webchat/other.js', 'x')");
    p.ports[0]!.deliver({ a: 1 });
    expect(p.run<TapDrain>(DRAIN_SCRIPT)).toMatchObject({ frames: [], seen: null });
  });

  test('installing twice keeps one tap', () => {
    const p = page();
    p.run(INSTALL_SCRIPT);
    p.run(INSTALL_SCRIPT);
    p.run("new window.SharedWorker('/chateasy/worker.js?v=1', 'n')");
    p.ports[0]!.deliver({ x: 1 });
    expect(p.run<TapDrain>(DRAIN_SCRIPT).frames).toHaveLength(1);
  });

  test('the buffer keeps the newest 500 frames and counts what it dropped', () => {
    const p = page();
    p.run(INSTALL_SCRIPT);
    p.run("new window.SharedWorker('/chateasy/worker.js?v=1', 'n')");
    for (let i = 0; i < 510; i++) p.ports[0]!.deliver({ i });
    const d = p.run<TapDrain>(DRAIN_SCRIPT);
    expect(d.frames).toHaveLength(500);
    expect(d.frames[0]).toEqual({ i: 10 });
    expect(d.dropped).toBe(10);
  });

  test('drain before install says so', () => {
    expect(page().run<TapDrain | null>(DRAIN_SCRIPT)).toBeNull();
  });

  test('fallback joins the running worker by URL and name, and only asks how many pages are connected', () => {
    const p = page();
    p.run(INSTALL_SCRIPT);
    p.run(joinScript({ url: 'https://banhang.shopee.vn/chateasy/worker.js?v=0.0.28', name: 'vn_live_seller-push-ws' }));
    expect(p.ports).toHaveLength(1);
    expect(p.ports[0]!.started).toBe(true);
    expect(p.posted).toEqual([{ event: 'calcConnections' }]);
    p.ports[0]!.deliver({ message_type: 'message', message_content: '{}' });
    const d = p.run<TapDrain>(DRAIN_SCRIPT);
    expect(d.own).toEqual({ url: 'https://banhang.shopee.vn/chateasy/worker.js?v=0.0.28', name: 'vn_live_seller-push-ws', connections: 2 });
    expect(d.frames).toEqual([{ message_type: 'message', message_content: '{}' }]); // the count reply is not a frame
  });

  test('the fallback refuses URLs that are not the chat worker', () => {
    expect(() => joinScript({ url: 'https://evil.example/chateasy/worker.js', name: 'x' })).toThrow();
  });
});

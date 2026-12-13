import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import inbox from '../../../test/fixtures/sapo/new_update_inbox_msg.json';
import { SapoHub } from '../../connectors/sapo/hub';
import { startSapoBridge, type SapoBridge } from './bridge';

const TOKEN = 't'.repeat(43);
const EXT = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';
const frame = (payload: unknown) => `42${JSON.stringify(['social_notification', JSON.stringify(payload)])}`;

let hub: SapoHub;
let bridge: SapoBridge;
let pages: string[];

beforeEach(async () => {
  pages = [];
  hub = new SapoHub({ dryRun: false, onPage: (p) => pages.push(p.pageId), onError: () => {} });
  bridge = await startSapoBridge({ port: 0, token: TOKEN, hub });
});
afterEach(() => bridge.close());

const call = (path: string, init: { method?: string; body?: unknown; token?: string | null; origin?: string | null } = {}) =>
  fetch(`http://127.0.0.1:${bridge.port}${path}`, {
    method: init.method ?? 'GET',
    headers: {
      ...(init.token === null ? {} : { authorization: `Bearer ${init.token ?? TOKEN}` }),
      ...(init.origin === null ? {} : { origin: init.origin ?? EXT }),
      ...(init.body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });

describe('Sapo bridge', () => {
  test('rejects request without token', async () => {
    expect((await call('/sapo/health', { token: null })).status).toBe(401);
    expect((await call('/sapo/health', { token: 'wrong' })).status).toBe(401);
  });

  test('rejects web origin', async () => {
    expect((await call('/sapo/health', { origin: 'https://evil.example' })).status).toBe(403);
    expect((await call('/sapo/health', { origin: null })).status).toBe(403);
  });

  test('health reports dry run and pages', async () => {
    const r = await call('/sapo/health');
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, dryRun: false, pages: [] });
  });

  test('frames reach the hub', async () => {
    expect((await call('/sapo/frames', { method: 'POST', body: { frames: [frame(inbox)] } })).status).toBe(204);
    expect(pages).toEqual(['page_test_shopee']);
  });

  test('bad bodies are refused', async () => {
    expect((await call('/sapo/frames', { method: 'POST', body: { frames: 'x' } })).status).toBe(400);
    expect((await call('/sapo/results', { method: 'POST', body: { ok: true } })).status).toBe(400);
  });

  test('commands long-poll and results resolve the send', async () => {
    const send = hub.requestSend({ pageId: 'p', conversationId: 'c', text: 'Dạ' });
    const r = await call('/sapo/commands?wait=1');
    const { commands } = (await r.json()) as { commands: { id: string }[] };
    expect(commands).toHaveLength(1);
    expect((await call('/sapo/results', { method: 'POST', body: { id: commands[0]!.id, ok: true, platformMessageId: 'm1' } })).status).toBe(204);
    await expect(send).resolves.toEqual({ ok: true, platformMessageId: 'm1' });
  });

  test('unknown paths are 404', async () => {
    expect((await call('/mcp')).status).toBe(404);
  });

  test("answers Chrome's CORS / local-network preflight for an extension only, without the key", async () => {
    const pre = (origin: string) =>
      fetch(`http://127.0.0.1:${bridge.port}/sapo/health`, {
        method: 'OPTIONS',
        headers: { origin, 'access-control-request-method': 'GET', 'access-control-request-headers': 'authorization', 'access-control-request-private-network': 'true' },
      });
    const ok = await pre(EXT);
    expect(ok.status).toBe(204);
    expect(ok.headers.get('access-control-allow-origin')).toBe(EXT);
    expect(ok.headers.get('access-control-allow-headers')).toMatch(/authorization/i);
    expect(ok.headers.get('access-control-allow-private-network')).toBe('true');
    expect((await pre('https://evil.example')).status).toBe(403);
  });

  test('real responses name the extension as the allowed origin; the key is still required', async () => {
    const res = await call('/sapo/health');
    expect(res.headers.get('access-control-allow-origin')).toBe(EXT);
    expect((await call('/sapo/health', { token: null })).status).toBe(401);
  });

  test('logs refusals and the extension version once, never the key', async () => {
    await bridge.close();
    const lines: string[] = [];
    bridge = await startSapoBridge({ port: 0, token: TOKEN, hub, log: (m) => lines.push(m) });
    await call('/sapo/health', { token: 'wrong' });
    const ok = () =>
      fetch(`http://127.0.0.1:${bridge.port}/sapo/health`, { headers: { authorization: `Bearer ${TOKEN}`, origin: EXT, 'x-shopdesk-ext': '0.2.0' } });
    await ok();
    await ok();
    expect(lines).toEqual(['sapo bridge refused GET /sapo/health: wrong key (401)', 'sapo extension connected (v0.2.0)']);
    expect(lines.join()).not.toContain(TOKEN);
  });

  test("accepts the extension's background worker (no Origin) only with the extension header", async () => {
    const bare = (headers: Record<string, string>) => fetch(`http://127.0.0.1:${bridge.port}/sapo/health`, { headers: { authorization: `Bearer ${TOKEN}`, ...headers } });
    expect((await bare({ 'x-shopdesk-ext': '0.2.0' })).status).toBe(200);
    expect((await bare({})).status).toBe(403);
    expect((await bare({ 'x-shopdesk-ext': '0.2.0', origin: 'https://evil.example' })).status).toBe(403);
  });
});

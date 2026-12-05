import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, test } from 'vitest';
import { MemorySecretStore, secretKeys } from '../core/secrets';
import { mcpFixture } from '../mcp/test-helpers';
import { McpHost, resolveMcpPort } from './mcp-host';

const hosts: McpHost[] = [];
afterEach(async () => {
  while (hosts.length) await hosts.pop()!.stop();
});

function host(port = 0) {
  const f = mcpFixture();
  const secrets = new MemorySecretStore();
  const h = new McpHost({ secrets, deps: f.deps, port, log: () => {} });
  hosts.push(h);
  return { f, secrets, h };
}

const status = async (url: string, token: string) =>
  (
    await fetch(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } } }),
    })
  ).status;

describe('McpHost', () => {
  test('first start creates and stores a token, and serves with it', async () => {
    const { secrets, h } = host();
    const info = await h.start();
    expect(info).toMatchObject({ running: true, error: null });
    expect(info.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(secrets.get(secretKeys.mcpToken)).toBe(info.token);
    expect(info.url).toBe(`http://127.0.0.1:${info.port}/mcp`);
    expect(await status(info.url, info.token!)).toBe(200);
  });

  test('an existing token is reused', async () => {
    const { secrets, h } = host();
    secrets.set(secretKeys.mcpToken, 'kept-token');
    expect((await h.start()).token).toBe('kept-token');
  });

  test('rotateToken replaces the token; the old one is refused', async () => {
    const { h } = host();
    const before = await h.start();
    const after = await h.rotateToken();
    expect(after.token).not.toBe(before.token);
    expect(after.running).toBe(true);
    expect(await status(after.url, before.token!)).toBe(401);
    expect(await status(after.url, after.token!)).toBe(200);
  });

  test('a busy port is reported, not thrown', async () => {
    const blocker = createServer();
    await new Promise<void>((r) => blocker.listen(0, '127.0.0.1', () => r()));
    const port = (blocker.address() as AddressInfo).port;
    const { h } = host(port);
    expect(await h.start()).toMatchObject({ running: false, port, error: 'EADDRINUSE' });
    await new Promise<void>((r) => blocker.close(() => r()));
  });
});

describe('resolveMcpPort', () => {
  test('env, then setting, then default', () => {
    expect(resolveMcpPort('47399', '47400')).toBe(47399);
    expect(resolveMcpPort(undefined, '47400')).toBe(47400);
    expect(resolveMcpPort(undefined, null)).toBe(47321);
    expect(resolveMcpPort('abc', 'xyz')).toBe(47321);
    expect(resolveMcpPort('70000', null)).toBe(47321);
  });
});

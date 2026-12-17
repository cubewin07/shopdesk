import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { ShopManagerClient } from '../connectors/shopmanager/client';
import { readShopManagerToken } from '../main/shopmanager/token';
import { saveKey } from './key-mac';
import { KeyRecovery } from './key-update';

const OLD = 'old-key-1234567890';
const NEW = 'new-key-1234567890';
let home: string;
let file: string;
let server: Server;
let url: string;
let current = OLD;

beforeEach(async () => {
  current = OLD;
  home = mkdtempSync(path.join(tmpdir(), 'key-'));
  file = path.join(home, '.claude.json');
  // A fake AutoShopee that takes only its current key.
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (c: Buffer) => (body += c.toString()));
    req.on('end', () => {
      if (req.headers.authorization !== `Bearer ${current}`) return void res.writeHead(401).end();
      const id = (JSON.parse(body) as { id?: number }).id;
      res.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': 's' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: '{"ok":true}' }] } }));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
  writeFileSync(file, JSON.stringify({ keep: 'me', mcpServers: { shopmanager: { type: 'http', url, headers: { Authorization: `Bearer ${OLD}` } } } }), { mode: 0o600 });
});
afterEach(async () => {
  await new Promise((r) => server.close(r));
  rmSync(home, { recursive: true, force: true });
});

test('AutoShopee changes its key while the runner works: one click later the same client works again', async () => {
  const tell = vi.fn(async (_t: string) => {});
  let asked: Promise<void> = Promise.resolve();
  const recovery = new KeyRecovery({
    ask: async () => 'copied',
    closeAsk: () => {},
    readClipboard: async () => `claude mcp add --transport http shopmanager "${url}" --header "Authorization: Bearer ${NEW}"`,
    clearClipboard: async () => {},
    verify: async (key) => ((await new ShopManagerClient({ url, token: key }).health()) ? 'ok' : 'rejected'),
    save: (key) => saveKey(file, url, key),
    tell,
    log: () => {},
    wait: async () => {},
    now: () => Date.now(),
    broken: () => {},
  });
  const client = new ShopManagerClient({ url, token: OLD, reloadToken: () => readShopManagerToken(home), onAuth: (ok) => (ok ? recovery.accepted() : void (asked = recovery.rejected())) });
  const poll = () => client.call('sm_system_health', {}, z.object({ ok: z.boolean() }));

  await poll();
  expect(tell).not.toHaveBeenCalled();
  current = NEW;
  await expect(poll()).rejects.toMatchObject({ code: 'unauthorized' });
  await asked;
  expect(await poll()).toEqual({ ok: true });

  expect(tell).toHaveBeenCalledTimes(2);
  expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ keep: 'me' });
  expect(statSync(file).mode & 0o777).toBe(0o600);
  expect(readdirSync(home)).toEqual(['.claude.json']);
});

test('a config that cannot be read is left exactly as it was', () => {
  writeFileSync(file, '{broken');
  expect(() => saveKey(file, url, NEW)).toThrow();
  expect(readFileSync(file, 'utf8')).toBe('{broken');
  expect(readdirSync(home)).toEqual(['.claude.json']);
});

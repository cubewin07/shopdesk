// stdio entry of the read-only ShopManager proxy (see sm-proxy.ts). Started by Claude Code from the
// runner's mcp.json: node dist-standalone/sm-proxy.mjs <shopee|tiktok>, token in SHOPMANAGER_TOKEN.
import { createInterface } from 'node:readline';
import { ShopManagerClient } from '../connectors/shopmanager/client';
import { createProxy } from './sm-proxy';
import { claudeToolNames, type ChatPlatform } from './prompt';

const platform = (process.argv[2] === 'tiktok' ? 'tiktok' : 'shopee') as ChatPlatform;
const client = new ShopManagerClient({ url: process.env.SHOPMANAGER_URL ?? 'http://127.0.0.1:23090/mcp', token: process.env.SHOPMANAGER_TOKEN ?? '' });
const proxy = createProxy(client, claudeToolNames(platform));

const lines = createInterface({ input: process.stdin });
lines.on('line', (line) => {
  if (!line.trim()) return;
  let msg: unknown;
  try {
    msg = JSON.parse(line);
  } catch {
    return;
  }
  void proxy.handle(msg as Parameters<typeof proxy.handle>[0]).then((res) => {
    if (res) process.stdout.write(`${JSON.stringify(res)}\n`);
  });
});
lines.on('close', () => process.exit(0));

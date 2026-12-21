import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import instructions from './on-duty-channel.md?raw';
import { runChannel } from './channel';

// `shopdesk-channel`: a stdio MCP server Claude Code starts with
//   claude --dangerously-load-development-channels server:shopdesk-channel
// It follows ShopDesk's /events stream and pushes each event into the session (issue #10).
// SHOPDESK_URL: ShopDesk's MCP address (Settings → Kết nối Claude), e.g. http://127.0.0.1:47321/mcp
// SHOPDESK_TOKEN: the same bearer token the `shopdesk` MCP server uses.

const log = (msg: string) => process.stderr.write(`[shopdesk-channel] ${msg}\n`);
const base = (process.env.SHOPDESK_URL ?? 'http://127.0.0.1:47321/mcp').replace(/\/mcp\/?$/, '');
const token = process.env.SHOPDESK_TOKEN ?? '';
if (!token) {
  log('SHOPDESK_TOKEN is not set: copy it from ShopDesk → Cài đặt → Kết nối Claude.');
  process.exit(1);
}

const server = new Server({ name: 'shopdesk-channel', version: '0.1.0' }, { capabilities: { experimental: { 'claude/channel': {} } }, instructions });
await server.connect(new StdioServerTransport());
const ctrl = new AbortController();
process.stdin.on('close', () => ctrl.abort());
await runChannel({
  url: `${base}/events`,
  token,
  signal: ctrl.signal,
  log,
  notify: (n) => server.notification({ method: 'notifications/claude/channel', params: { content: n.content, meta: n.meta } }),
});

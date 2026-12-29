import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { DutyRoster } from '../core/duty';
import { ordersForClaude } from '../core/orders/orders-for-claude';
import { EventFeed } from '../core/replies/event-feed';
import { replyFixture } from '../core/replies/test-helpers';
import type { McpDeps } from './deps';
import { createMcpServer } from './server';

/** Every MCP dependency on an in-memory DB (one fake shop in auto mode), plus an SDK client factory. */
export function mcpFixture() {
  const f = replyFixture();
  const feed = new EventFeed(f.bus, { inbox: f.inbox, escalations: f.escalations });
  const deps: McpDeps = {
    shops: f.repo,
    inbox: f.inbox,
    orders: ordersForClaude(f.orders),
    products: f.products,
    handbooks: f.handbooks,
    escalations: f.escalations,
    settings: f.settings,
    replies: f.replies,
    feed,
    duty: new DutyRoster(f.settings, f.bus),
  };
  const connectClient = async (): Promise<Client> => {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await createMcpServer(deps).connect(serverSide);
    const client = new Client({ name: 'test', version: '0.0.0' });
    await client.connect(clientSide);
    return client;
  };
  return { ...f, feed, deps, connectClient };
}

/** Parse a tool's JSON text result. */
export function resultOf(res: unknown): { isError: boolean; data: unknown } {
  const r = res as { isError?: boolean; content: { type: string; text: string }[] };
  const text = r.content[0]?.text ?? '';
  let data: unknown = text;
  try {
    data = JSON.parse(text);
  } catch {
    // validation errors from the SDK are plain text
  }
  return { isError: r.isError === true, data };
}

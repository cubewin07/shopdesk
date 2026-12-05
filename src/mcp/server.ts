import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import onDuty from './prompts/on-duty.md?raw';
import type { McpDeps } from './deps';
import { registerReadTools } from './read-tools';
import { registerWriteTools } from './write-tools';

/** A ShopDesk MCP server instance (spec §6.6). Cheap to create; the HTTP host makes one per request. */
export function createMcpServer(deps: McpDeps): McpServer {
  const server = new McpServer({ name: 'shopdesk', version: '0.1.0' });
  registerReadTools(server, deps);
  registerWriteTools(server, deps);
  server.registerPrompt('on_duty', { description: 'Start a ShopDesk duty shift: answer buyers across all shops until paused or told to stop.' }, () => ({
    messages: [{ role: 'user', content: { type: 'text', text: onDuty } }],
  }));
  return server;
}

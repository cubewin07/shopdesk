/**
 * A stdio MCP server for headless Claude that shows only a few read-only ShopManager tools.
 * ShopManager itself lists ~300 tools; loading them all costs ~100k tokens on every Claude step.
 * Calls are forwarded unchanged; anything not on the list is refused here, never sent upstream.
 */

export interface Upstream {
  request(method: 'tools/list' | 'tools/call', params?: Record<string, unknown>): Promise<unknown>;
}

interface RpcMessage {
  jsonrpc: '2.0';
  id?: number | string;
  method: string;
  params?: Record<string, unknown>;
}

type Tool = { name: string };

const toolError = (text: string) => ({ content: [{ type: 'text', text }], isError: true });

export function createProxy(upstream: Upstream, allowed: readonly string[]) {
  let tools: Tool[] | null = null;

  async function listTools(): Promise<Tool[]> {
    if (tools) return tools;
    const out: Tool[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 50; page++) {
      const r = (await upstream.request('tools/list', cursor ? { cursor } : {})) as { tools?: Tool[]; nextCursor?: string };
      out.push(...(r.tools ?? []).filter((t) => allowed.includes(t.name)));
      if (!r.nextCursor) break;
      cursor = r.nextCursor;
    }
    tools = out;
    return out;
  }

  async function result(m: RpcMessage): Promise<unknown> {
    switch (m.method) {
      case 'initialize':
        return { protocolVersion: m.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'shopmanager-read', version: '1' } };
      case 'ping':
        return {};
      case 'tools/list':
        return { tools: await listTools() };
      case 'tools/call': {
        const name = String(m.params?.name ?? '');
        if (!allowed.includes(name)) return toolError(`tool not available here: ${name}`);
        try {
          return await upstream.request('tools/call', { name, arguments: m.params?.arguments ?? {} });
        } catch (e) {
          return toolError(e instanceof Error ? e.message : String(e));
        }
      }
      default:
        throw Object.assign(new Error(`method not found: ${m.method}`), { code: -32601 });
    }
  }

  return {
    /** One JSON-RPC message in, the response out (null for notifications). */
    async handle(m: RpcMessage): Promise<unknown> {
      if (m.id === undefined) return null;
      try {
        return { jsonrpc: '2.0', id: m.id, result: await result(m) };
      } catch (e) {
        const code = (e as { code?: number }).code ?? -32603;
        return { jsonrpc: '2.0', id: m.id, error: { code, message: e instanceof Error ? e.message : String(e) } };
      }
    },
  };
}

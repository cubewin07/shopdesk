import { z } from 'zod';

/**
 * The only ShopManager tools ShopDesk may call. Reads, the two chat replies, and health. Nothing
 * that marks chats read, changes settings, or drives a browser (docs/2026-12-13-chat-autopilot-discovery.md).
 */
export const ALLOWED_TOOLS = [
  'sm_system_context',
  'sm_system_health',
  // Read-only: makes ShopManager fetch and save unread Shopee threads (it does not mark them read).
  'sm_chat_unread_list',
  'sm_shopee_chat_search',
  'sm_tiktok_chat_search',
  'sm_shopee_chat_message_list',
  'sm_tiktok_chat_message_list',
  'sm_shopee_order_search',
  'sm_tiktok_order_search',
  // One order from ShopManager's own copy, for the size of each product.
  'sm_tiktok_order_get',
  'sm_shopee_product_search',
  // Live reads of Seller Center's rating pages: call them sparingly.
  'sm_shopee_review_list',
  'sm_tiktok_review_list',
  'sm_shopee_chat_reply',
  'sm_tiktok_chat_reply',
  // A product card from this shop's own catalogue, after a reply (the runner checks the product first).
  'sm_shopee_chat_send_card',
] as const;
export type AllowedTool = (typeof ALLOWED_TOOLS)[number];

export class ShopManagerError extends Error {
  constructor(
    readonly code: 'unauthorized' | 'http_error' | 'tool_error' | 'tool_not_allowed' | 'bad_response' | 'unreachable',
    message: string,
  ) {
    super(message);
    this.name = 'ShopManagerError';
  }
}

export interface ShopManagerClientOptions {
  url: string;
  token: string;
  /** Reads the current key again after a 401: AutoShopee replaces its key, e.g. on re-login. */
  reloadToken?: () => string | null;
  /** false for every call refused for its key (after a reload); true once when calls work again. */
  onAuth?: (ok: boolean) => void;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

const RpcResponse = z.object({
  result: z.unknown().optional(),
  error: z.object({ message: z.string() }).optional(),
});
const ToolResult = z.object({
  content: z.array(z.object({ type: z.string(), text: z.string().optional() })),
  isError: z.boolean().optional(),
});
const Health = z.object({ ok: z.boolean() });

const MAX_ERROR_TEXT = 300;

/** ShopManager's local MCP endpoint over Streamable HTTP (JSON-RPC 2.0). No LLM involved. */
export class ShopManagerClient {
  private session: string | null = null;
  private initializing: Promise<void> | null = null;
  private nextId = 1;
  private readonly fetchFn: typeof fetch;

  private token: string;
  /** Goes up with each new key, so calls that failed together on the old one all retry. */
  private tokenVersion = 0;
  private refused = false;

  constructor(private readonly o: ShopManagerClientOptions) {
    this.token = o.token;
    this.fetchFn = o.fetch ?? fetch;
  }

  async call<T>(tool: AllowedTool, args: Record<string, unknown>, schema: z.ZodType<T>): Promise<T> {
    if (!(ALLOWED_TOOLS as readonly string[]).includes(tool)) throw new ShopManagerError('tool_not_allowed', `tool not allowed: ${String(tool)}`);
    const result = await this.request('tools/call', { name: tool, arguments: args });
    const r = ToolResult.safeParse(result);
    if (!r.success) throw new ShopManagerError('bad_response', `${tool}: unexpected result shape`);
    const text = r.data.content.find((c) => c.type === 'text')?.text ?? '';
    if (r.data.isError) throw new ShopManagerError('tool_error', `${tool}: ${this.scrub(text).slice(0, MAX_ERROR_TEXT)}`);
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new ShopManagerError('bad_response', `${tool}: result is not JSON`);
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) throw new ShopManagerError('bad_response', `${tool}: ${parsed.error.message.slice(0, MAX_ERROR_TEXT)}`);
    return parsed.data;
  }

  /**
   * Raw tools/list or tools/call, for the read-only proxy Claude uses (src/standalone/sm-proxy.ts),
   * which enforces its own, smaller tool list before anything reaches this method.
   */
  async request(method: 'tools/list' | 'tools/call', params: Record<string, unknown> = {}): Promise<unknown> {
    try {
      const result = await this.requestOnce(method, params);
      if (this.refused) {
        this.refused = false;
        this.o.onAuth?.(true);
      }
      return result;
    } catch (e) {
      if (e instanceof ShopManagerError && e.code === 'unauthorized') {
        this.refused = true;
        this.o.onAuth?.(false);
      }
      throw e;
    }
  }

  private async requestOnce(method: string, params: Record<string, unknown>): Promise<unknown> {
    const version = this.tokenVersion;
    try {
      await this.ensureSession();
      return await this.rpc(method, params);
    } catch (e) {
      // Both mean ShopManager refused the call before running it, so a retry cannot send twice.
      if (e instanceof SessionLost) this.session = null;
      else if (!(e instanceof ShopManagerError && e.code === 'unauthorized' && this.hasNewToken(version))) throw e;
      await this.ensureSession();
      return this.rpc(method, params);
    }
  }

  private hasNewToken(failedVersion: number): boolean {
    if (this.tokenVersion !== failedVersion) return true; // another call already picked it up
    const fresh = this.o.reloadToken?.();
    if (!fresh || fresh === this.token) return false;
    this.token = fresh;
    this.tokenVersion++;
    this.session = null;
    return true;
  }

  async health(): Promise<boolean> {
    try {
      return (await this.call('sm_system_health', {}, Health)).ok;
    } catch {
      return false;
    }
  }

  private ensureSession(): Promise<void> {
    if (this.session) return Promise.resolve();
    this.initializing ??= (async () => {
      try {
        await this.rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'shopdesk', version: '1' } }, true);
        await this.post({ jsonrpc: '2.0', method: 'notifications/initialized' });
      } finally {
        this.initializing = null;
      }
    })();
    return this.initializing;
  }

  private async rpc(method: string, params: unknown, isInit = false): Promise<unknown> {
    const res = await this.post({ jsonrpc: '2.0', id: this.nextId++, method, params });
    if (isInit) this.session = res.headers.get('mcp-session-id') ?? 'none';
    const body = await res.text();
    const json = body.trimStart().startsWith('{') ? body : body.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('');
    let parsed: z.infer<typeof RpcResponse>;
    try {
      parsed = RpcResponse.parse(JSON.parse(json));
    } catch {
      throw new ShopManagerError('bad_response', `${method}: response is not JSON-RPC`);
    }
    if (parsed.error) throw new ShopManagerError('tool_error', `${method}: ${this.scrub(parsed.error.message).slice(0, MAX_ERROR_TEXT)}`);
    return parsed.result;
  }

  private async post(body: unknown): Promise<Response> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${this.token}`,
    };
    if (this.session && this.session !== 'none') headers['Mcp-Session-Id'] = this.session;
    let res: Response;
    try {
      res = await this.fetchFn(this.o.url, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(this.o.timeoutMs ?? 30_000) });
    } catch (e) {
      throw new ShopManagerError('unreachable', `ShopManager unreachable: ${this.scrub(e instanceof Error ? e.message : String(e))}`);
    }
    if (res.status === 401 || res.status === 403) throw new ShopManagerError('unauthorized', 'ShopManager rejected the token');
    if (res.status === 404 && this.session) throw new SessionLost();
    if (!res.ok) throw new ShopManagerError('http_error', `ShopManager HTTP ${res.status}: ${this.scrub(await res.text()).slice(0, MAX_ERROR_TEXT)}`);
    return res;
  }

  private scrub(text: string): string {
    return this.token ? text.split(this.token).join('<token>') : text; // no key yet: nothing to hide
  }
}

class SessionLost extends Error {}

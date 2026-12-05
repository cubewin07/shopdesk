import { randomBytes } from 'node:crypto';
import { secretKeys, type SecretStore } from '../core/secrets';
import type { McpDeps } from '../mcp/deps';
import { startMcpHttpServer, type McpHttpServer } from '../mcp/http-server';

export const DEFAULT_MCP_PORT = 47321;

export interface McpInfo {
  running: boolean;
  port: number;
  url: string;
  /** 'EADDRINUSE' or another start error; null when running. */
  error: string | null;
  token: string | null;
}

const validPort = (v: string | null | undefined): number | null => {
  const n = v ? Number(v) : NaN;
  return Number.isInteger(n) && n >= 1 && n <= 65535 ? n : null;
};

/** `SHOPDESK_MCP_PORT`, then the `mcp.port` setting, then 47321. */
export function resolveMcpPort(env: string | undefined, setting: string | null): number {
  return validPort(env) ?? validPort(setting) ?? DEFAULT_MCP_PORT;
}

/** Owns the MCP endpoint's lifecycle and its bearer token (kept in SecretStore, never logged). */
export class McpHost {
  private server: McpHttpServer | null = null;
  private error: string | null = null;

  constructor(private readonly opts: { secrets: SecretStore; deps: McpDeps; port: number; log: (msg: string) => void }) {}

  async start(): Promise<McpInfo> {
    await this.stop();
    try {
      this.server = await startMcpHttpServer({ port: this.opts.port, token: this.token(), deps: this.opts.deps, log: this.opts.log });
      this.error = null;
      this.opts.log(`mcp listening on ${this.server.url}`);
    } catch (err) {
      this.error = (err as NodeJS.ErrnoException).code ?? (err instanceof Error ? err.message : String(err));
      this.opts.log(`mcp failed to start: ${this.error}`);
    }
    return this.info();
  }

  info(): McpInfo {
    const port = this.server?.port ?? this.opts.port;
    return { running: this.server !== null, port, url: `http://127.0.0.1:${port}/mcp`, error: this.error, token: this.opts.secrets.get(secretKeys.mcpToken) };
  }

  async rotateToken(): Promise<McpInfo> {
    this.opts.secrets.set(secretKeys.mcpToken, randomBytes(32).toString('base64url'));
    return this.start();
  }

  async stop(): Promise<void> {
    const s = this.server;
    this.server = null;
    if (s) await s.close();
  }

  private token(): string {
    const existing = this.opts.secrets.get(secretKeys.mcpToken);
    if (existing) return existing;
    const created = randomBytes(32).toString('base64url');
    this.opts.secrets.set(secretKeys.mcpToken, created);
    return created;
  }
}

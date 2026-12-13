import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { secretKeys, type SecretStore } from '../../core/secrets';

const ClaudeConfig = z.object({
  mcpServers: z.object({ shopmanager: z.object({ headers: z.object({ Authorization: z.string() }) }).optional() }).optional(),
});

/**
 * One-time import of ShopManager's MCP token from Claude Code's config (~/.claude.json), where the
 * owner added the ShopManager server. Afterwards the token lives only in ShopDesk's SecretStore.
 * Returns true when a token was imported. Never logs or returns the token.
 */
export function importTokenFromClaudeConfig(homeDir: string, secrets: SecretStore): boolean {
  if (secrets.get(secretKeys.shopManagerToken)) return false;
  const file = path.join(homeDir, '.claude.json');
  if (!existsSync(file)) return false;
  try {
    const auth = ClaudeConfig.parse(JSON.parse(readFileSync(file, 'utf8'))).mcpServers?.shopmanager?.headers.Authorization;
    const token = auth?.replace(/^Bearer\s+/i, '').trim();
    if (!token) return false;
    secrets.set(secretKeys.shopManagerToken, token);
    return true;
  } catch {
    return false;
  }
}

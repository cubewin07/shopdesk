import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

/** Non-secret Sapo settings, in the app's data folder (never in the repo). */
export const SAPO_CONFIG_FILE = 'sapo.local.json';

const SapoConfigSchema = z.object({
  enabled: z.boolean().default(true),
  port: z.number().int().min(1024).max(65535).default(47820),
  /** true until the owner turns it off in this file: approved sends are logged, never typed into Sapo. */
  dryRun: z.boolean().default(true),
  allowPages: z.array(z.string().min(1)).optional(),
});
export type SapoConfig = z.infer<typeof SapoConfigSchema>;

export function loadSapoConfig(userDataDir: string): { config: SapoConfig; error: string | null } {
  const file = path.join(userDataDir, SAPO_CONFIG_FILE);
  const defaults = SapoConfigSchema.parse({});
  if (!existsSync(file)) return { config: defaults, error: null };
  try {
    return { config: SapoConfigSchema.parse(JSON.parse(readFileSync(file, 'utf8'))), error: null };
  } catch (e) {
    return { config: defaults, error: `${SAPO_CONFIG_FILE} ignored (using dry run): ${e instanceof Error ? e.message : String(e)}` };
  }
}

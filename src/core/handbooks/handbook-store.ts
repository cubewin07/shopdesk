import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { ONLINE_PLATFORMS, type Platform } from '../domain';
import { normalizeVi } from '../policy/normalize';
import type { Database } from '../store/db';

export const HandbookScopeSchema = z.union([
  z.literal('global'),
  z.templateLiteral(['platform:', z.enum(ONLINE_PLATFORMS)]),
  z.string().regex(/^shop:[A-Za-z0-9_-]+$/),
]);
export type HandbookScope = 'global' | `platform:${Platform}` | `shop:${string}`;

export interface Handbook {
  scope: HandbookScope;
  content: string;
  version: number;
  updatedAt: string | null;
}

export interface HandbookProposal {
  id: string;
  scope: HandbookScope;
  text: string;
  reason: string;
  createdAt: string;
}

const HOLDING_HEADING = normalizeVi('Tin nhắn giữ khách');

/** First non-empty paragraph under a "## Tin nhắn giữ khách" heading, or null. */
function holdingFrom(markdown: string): string | null {
  const lines = markdown.split('\n');
  const start = lines.findIndex((l) => /^#{1,6}\s/.test(l) && normalizeVi(l.replace(/^#+/, '')) === HOLDING_HEADING);
  if (start < 0) return null;
  const para: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,6}\s/.test(line)) break;
    if (!line.trim()) {
      if (para.length) break;
      continue;
    }
    para.push(line.trim());
  }
  return para.length ? para.join('\n') : null;
}

/** Versioned Markdown handbooks per scope (spec §6.5). Proposals are never applied without the operator. */
export class HandbookStore {
  private readonly now: () => Date;

  constructor(
    private readonly db: Database,
    now?: () => Date,
  ) {
    this.now = now ?? (() => new Date());
  }

  get(scope: HandbookScope): Handbook {
    HandbookScopeSchema.parse(scope);
    const row = this.db.prepare('SELECT content_md, version, updated_at FROM handbooks WHERE scope = ?').get(scope) as
      | { content_md: string; version: number; updated_at: string }
      | undefined;
    return row ? { scope, content: row.content_md, version: row.version, updatedAt: row.updated_at } : { scope, content: '', version: 0, updatedAt: null };
  }

  save(scope: HandbookScope, content: string): number {
    HandbookScopeSchema.parse(scope);
    return this.db.transaction(() => {
      const version = this.get(scope).version + 1;
      const at = this.now().toISOString();
      this.db
        .prepare('INSERT INTO handbooks (scope, content_md, version, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(scope) DO UPDATE SET content_md = excluded.content_md, version = excluded.version, updated_at = excluded.updated_at')
        .run(scope, content, version, at);
      this.db.prepare('INSERT INTO handbook_versions (scope, version, content_md, saved_at) VALUES (?, ?, ?, ?)').run(scope, version, content, at);
      return version;
    })();
  }

  /** Seeds each scope from the repo's defaults only while it has never been saved. */
  ensureDefaults(globalMd: string, platformMd: Partial<Record<Platform, string>> = {}): void {
    if (this.get('global').version === 0) this.save('global', globalMd);
    for (const [platform, md] of Object.entries(platformMd) as [Platform, string][]) {
      if (md.trim() && this.get(`platform:${platform}`).version === 0) this.save(`platform:${platform}`, md);
    }
  }

  merged(shopId: string, platform: Platform): { text: string; version: string } {
    const g = this.get('global');
    const p = this.get(`platform:${platform}`);
    const s = this.get(`shop:${shopId}`);
    const text = [
      ['# Chung', g],
      [`# Sàn ${platform}`, p],
      ['# Shop', s],
    ]
      .filter(([, h]) => (h as Handbook).content.trim())
      .map(([title, h]) => `${title as string}\n\n${(h as Handbook).content.trim()}`)
      .join('\n\n');
    return { text, version: `g${g.version}.p${p.version}.s${s.version}` };
  }

  holdingMessage(shopId: string, platform: Platform): string | null {
    for (const scope of [`shop:${shopId}`, `platform:${platform}`, 'global'] as HandbookScope[]) {
      const found = holdingFrom(this.get(scope).content);
      if (found) return found;
    }
    return null;
  }

  propose(scope: HandbookScope, text: string, reason: string): string {
    HandbookScopeSchema.parse(scope);
    const id = randomUUID();
    this.db.prepare('INSERT INTO handbook_proposals (id, scope, text, reason, created_at) VALUES (?, ?, ?, ?, ?)').run(id, scope, text, reason, this.now().toISOString());
    return id;
  }

  proposals(): HandbookProposal[] {
    const rows = this.db.prepare("SELECT id, scope, text, reason, created_at FROM handbook_proposals WHERE status = 'pending' ORDER BY created_at, rowid").all() as {
      id: string;
      scope: HandbookScope;
      text: string;
      reason: string;
      created_at: string;
    }[];
    return rows.map((r) => ({ id: r.id, scope: r.scope, text: r.text, reason: r.reason, createdAt: r.created_at }));
  }

  decide(id: string, accept: boolean): void {
    this.db.transaction(() => {
      const p = this.db.prepare("SELECT scope, text FROM handbook_proposals WHERE id = ? AND status = 'pending'").get(id) as { scope: HandbookScope; text: string } | undefined;
      if (!p) throw new Error(`no pending proposal ${id}`);
      if (accept) {
        const current = this.get(p.scope).content.trimEnd();
        this.save(p.scope, current ? `${current}\n\n${p.text}` : p.text);
      }
      this.db.prepare('UPDATE handbook_proposals SET status = ?, decided_at = ? WHERE id = ?').run(accept ? 'accepted' : 'rejected', this.now().toISOString(), id);
    })();
  }
}

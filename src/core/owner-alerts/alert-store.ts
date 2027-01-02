import type { Database } from '../store/db';
import type { Found, Problem } from './types';

/** Something that broke again is told again, but not more often than this. */
export const TELL_AGAIN_MS = 15 * 60_000;
/** Solved problems are remembered this long, so that the same one isn't told twice. Orders are read again for 60 days. */
const REMEMBER_MS = 120 * 86_400_000;
/** Kinds whose key names the thing, not the occurrence: back again is news again. */
const BREAKS_AGAIN: ReadonlySet<Problem['kind']> = new Set(['shop', 'shops', 'stock', 'claude']);

export interface Alert {
  key: string;
  problem: Problem;
  told: boolean;
  held: boolean;
  openedAt: number;
  notBefore: number | null;
}
interface Row {
  opened_at: string;
  key: string;
  problem_json: string;
  told_at: string | null;
  held: number;
  not_before: string | null;
  closed_at: string | null;
}

const iso = (t: number) => new Date(t).toISOString();

/** The problems that are open, and what was said about them. */
export class AlertStore {
  constructor(private readonly db: Database) {}

  open(): Alert[] {
    const rows = this.db.prepare('SELECT key, problem_json, opened_at, told_at, held, not_before, closed_at FROM owner_alerts WHERE closed_at IS NULL ORDER BY opened_at, rowid').all() as Row[];
    return rows.map((r) => ({ key: r.key, problem: JSON.parse(r.problem_json) as Problem, told: r.told_at !== null, held: r.held === 1, openedAt: Date.parse(r.opened_at), notBefore: r.not_before === null ? null : Date.parse(r.not_before) }));
  }

  /** Takes over everything one source finds; what it no longer finds is solved. True when the list changed. */
  take(source: string, found: readonly Found[], now: number): boolean {
    const { db } = this;
    return db.transaction(() => {
      const known = new Map((db.prepare('SELECT key, problem_json, opened_at, told_at, held, not_before, closed_at FROM owner_alerts WHERE source = ?').all(source) as Row[]).map((r) => [r.key, r]));
      const add = db.prepare('INSERT INTO owner_alerts (key, source, problem_json, opened_at, told_at) VALUES (?, ?, ?, ?, ?)');
      const reword = db.prepare('UPDATE owner_alerts SET problem_json = ? WHERE key = ?');
      const reopen = db.prepare('UPDATE owner_alerts SET problem_json = ?, opened_at = ?, closed_at = NULL WHERE key = ?');
      const again = db.prepare('UPDATE owner_alerts SET told_at = NULL, not_before = ? WHERE key = ?');
      const close = db.prepare('UPDATE owner_alerts SET closed_at = ?, held = 0 WHERE key = ?');
      let changed = false;
      const seen = new Set<string>();
      for (const { key, problem, old } of found) {
        if (seen.has(key)) continue;
        seen.add(key);
        const json = JSON.stringify(problem);
        const row = known.get(key);
        if (!row) add.run(key, source, json, iso(now), old ? iso(now) : null);
        else if (row.closed_at !== null) {
          reopen.run(json, iso(now), key);
          if (row.told_at !== null && BREAKS_AGAIN.has(problem.kind)) again.run(iso(Date.parse(row.told_at) + TELL_AGAIN_MS), key);
        } else if (row.problem_json !== json) reword.run(json, key);
        else continue;
        changed = true;
      }
      for (const row of known.values()) {
        if (row.closed_at !== null || seen.has(row.key)) continue;
        close.run(iso(now), row.key);
        changed = true;
      }
      return changed;
    })();
  }

  told(alerts: readonly Alert[], now: number): void {
    this.each('UPDATE owner_alerts SET told_at = ?, held = 0 WHERE key = ?', alerts, [iso(now)]);
  }

  hold(alerts: readonly Alert[]): void {
    this.each('UPDATE owner_alerts SET held = 1 WHERE key = ?', alerts, []);
  }

  forgetOld(now: number): void {
    this.db.prepare('DELETE FROM owner_alerts WHERE closed_at < ?').run(iso(now - REMEMBER_MS));
  }

  private each(sql: string, alerts: readonly Alert[], args: string[]): void {
    const run = this.db.prepare(sql);
    this.db.transaction(() => alerts.forEach((a) => run.run(...args, a.key)))();
  }
}

import type { Database } from '../store/db';
import type { Problem } from './judge';

export const CASE_STATES = ['claimed', 'accepted'] as const;
/** The owner took it up with the platform, or let it go. */
export type CaseState = (typeof CASE_STATES)[number];

export interface OrderCase {
  state: CaseState;
  /** What it is about, with the amounts as they were then. */
  problems: Problem[];
  /** What the platform had paid for the order then. Null: nothing. */
  netThen: number | null;
  note: string;
  at: string;
}

/** What identifies a problem from one look to the next. Each deadline and each later deduction is one of its own, also under the same name. */
export const problemKey = (p: Problem): string => `${p.kind}|${p.name ?? ''}|${p.label ?? ''}|${p.kind === 'reply_due' ? p.by : p.kind === 'later_charge' ? p.since : ''}`;

/** Problems the case doesn't cover: new ones, and ones that got worse. A claim never covers a deadline: only the platform's page can say that it was answered. */
export function uncovered(problems: readonly Problem[], c: OrderCase | null, tolerance: number): Problem[] {
  if (!c) return [...problems];
  const known = new Map(c.problems.map((p) => [problemKey(p), p]));
  return problems.filter((p) => {
    const was = known.get(problemKey(p));
    if (!was) return true;
    if (p.kind === 'reply_due' && c.state === 'claimed') return true;
    return Math.abs(p.amount ?? 0) - Math.abs(was.amount ?? 0) > tolerance;
  });
}

export class Cases {
  constructor(
    private readonly db: Database,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Null takes the case away again. */
  set(shopId: string, platformOrderId: string, state: CaseState | null, about: { problems: readonly Problem[]; netThen: number | null; note: string }): void {
    if (state === null) {
      this.db.prepare('DELETE FROM order_cases WHERE shop_id = ? AND platform_order_id = ?').run(shopId, platformOrderId);
      return;
    }
    const at = this.now().toISOString();
    this.db
      .prepare(
        `INSERT INTO order_cases (shop_id, platform_order_id, state, problems_json, net_then, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (shop_id, platform_order_id) DO UPDATE SET state = excluded.state, problems_json = excluded.problems_json, net_then = excluded.net_then, note = excluded.note, updated_at = excluded.updated_at`,
      )
      .run(shopId, platformOrderId, state, JSON.stringify(about.problems), about.netThen, about.note, at, at);
  }

  of(shopId: string): Map<string, OrderCase> {
    const rows = this.db.prepare('SELECT platform_order_id AS id, state, problems_json AS problems, net_then AS netThen, note, updated_at AS at FROM order_cases WHERE shop_id = ?').all(shopId) as (Omit<OrderCase, 'problems'> & { id: string; problems: string })[];
    return new Map(rows.map(({ id, problems, ...c }) => [id, { ...c, problems: JSON.parse(problems) as Problem[] }]));
  }
}

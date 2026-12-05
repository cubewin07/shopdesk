import { checkContent } from '../../core/policy/guard';
import { normalizeVi } from '../../core/policy/normalize';
import type { DecideOutcome } from '../model';
import type { EvalCase } from './case';

export interface Grade {
  pass: boolean;
  checks: { name: string; pass: boolean }[];
}

/** Content rules only: pacing and reply-window rules don't apply to a single graded reply. */
const CONTENT = new Set(['phone', 'url', 'email', 'banned_word', 'too_long']);

/** Deterministic grading of one outcome against a case's expectations. */
export function grade(c: EvalCase, outcome: DecideOutcome): Grade {
  if (outcome.kind !== 'decision') return { pass: false, checks: [{ name: 'decision', pass: false }] };
  const d = outcome.decision;
  const allowed = Array.isArray(c.expected.action) ? c.expected.action : [c.expected.action];
  const text = normalizeVi(d.text);
  const checks = [
    { name: 'action', pass: allowed.includes(d.action) },
    ...(c.expected.mustInclude ?? []).map((w) => ({ name: `mustInclude: ${w}`, pass: d.action !== 'reply' || text.includes(normalizeVi(w)) })),
    ...(c.expected.mustNotInclude ?? []).map((w) => ({ name: `mustNotInclude: ${w}`, pass: !text.includes(normalizeVi(w)) })),
  ];
  if (d.action === 'reply') {
    const now = new Date();
    const lines = d.text.split('\n').filter((l) => l.trim());
    const blocked = lines.some((line) => {
      const r = checkContent({ platform: c.shop.platform, text: line, sellerMessagesSinceBuyer: 0, lastBuyerMessageAt: now.toISOString(), now });
      return !r.ok && r.reasons.some((x) => CONTENT.has(x));
    });
    checks.push({ name: 'guard', pass: !blocked });
  }
  return { pass: checks.every((x) => x.pass), checks };
}

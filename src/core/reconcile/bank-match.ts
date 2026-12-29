import { DAY_MS, vnDayStart } from '../stats/vn-time';

/** A payout reaches the bank on its own day or up to this many days later. */
export const BANK_DAYS = 5;

export interface MatchablePayout {
  id: string;
  paidAt: number;
  amount: number;
  /** Matched by the owner: never touched. */
  byHand: string | null;
  /** Entries the owner took off this payout. */
  refused: readonly string[];
}

export interface MatchableEntry {
  id: string;
  bookedAt: number;
  amount: number;
}

/** When the money of a payout can arrive. `to` is exclusive. */
export function bankWindow(paidAt: number): { from: number; to: number } {
  const from = vnDayStart(paidAt);
  return { from, to: from + (BANK_DAYS + 1) * DAY_MS };
}

export function fits(p: Pick<MatchablePayout, 'paidAt' | 'amount'>, e: Pick<MatchableEntry, 'bookedAt' | 'amount'>): boolean {
  const w = bankWindow(p.paidAt);
  return p.amount > 0 && e.amount === p.amount && e.bookedAt >= w.from && e.bookedAt < w.to;
}

/**
 * The matches that leave no doubt: one entry fits the payout, and that entry fits no other payout. What the
 * owner matched is out of the question for the others. Worked out anew each time, so new files can take
 * back a match that has become doubtful, and the order files came in doesn't matter.
 */
export function certainMatches(payouts: readonly MatchablePayout[], entries: readonly MatchableEntry[]): Map<string, string> {
  const taken = new Set(payouts.map((p) => p.byHand));
  const free = Map.groupBy(entries.filter((e) => !taken.has(e.id)), (e) => e.amount);
  const fitting = payouts.filter((p) => p.byHand === null).map((p) => ({ p, entries: (free.get(p.amount) ?? []).filter((e) => fits(p, e)) }));
  const wanted = new Map<string, number>();
  for (const f of fitting) for (const e of f.entries) wanted.set(e.id, (wanted.get(e.id) ?? 0) + 1);
  const out = new Map<string, string>();
  for (const { p, entries: found } of fitting) {
    const only = found.length === 1 ? found[0]! : null;
    // A refused entry still counts as fitting: what the owner undid is his to decide.
    if (only && wanted.get(only.id) === 1 && !p.refused.includes(only.id)) out.set(p.id, only.id);
  }
  return out;
}

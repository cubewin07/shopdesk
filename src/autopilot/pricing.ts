import { DEFAULT_MODEL } from './model';
import type { Usage } from './runs-store';

/** USD per million tokens: input, output, cache read, cache write (5-minute TTL = 1.25× input). */
const PRICES: Record<string, [number, number, number, number]> = {
  'claude-opus-5-6': [4, 20, 0.2, 5],
  'claude-sonnet-5-6': [2, 10, 0.1, 2.5],
  // No longer offered, but past runs and refusal fallbacks are recorded under them.
  'claude-opus-5-5': [4, 20, 0.2, 5],
  'claude-sonnet-5-5': [2, 10, 0.1, 2.5],
  'claude-haiku-5-5': [0.1, 0.5, 0.01, 0.125],
};

/** An approximate cost from recorded usage; unknown models are priced as Opus (the safe side). */
export function estimateUsd(usageByModel: Record<string, Usage>): number {
  let usd = 0;
  for (const [model, u] of Object.entries(usageByModel)) {
    const [i, o, cr, cw] = PRICES[model] ?? PRICES[DEFAULT_MODEL]!;
    usd += (u.input * i + u.output * o + u.cacheRead * cr + u.cacheWrite * cw) / 1e6;
  }
  return Math.round(usd * 10_000) / 10_000;
}

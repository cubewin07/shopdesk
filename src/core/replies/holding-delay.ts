import type { Settings } from '../settings';

/** Settings for the delayed holding message (spec §6.4). No heavy imports: the renderer uses it too. */
export const HOLDING_DELAY_KEY = 'holding.delayMinutes';
export const HOLDING_DELAYS = ['5', '10', '15', '30', 'off'] as const;
export type HoldingDelay = (typeof HOLDING_DELAYS)[number];
const DEFAULT_HOLDING_DELAY: HoldingDelay = '10';

export function holdingDelay(settings: Settings): HoldingDelay {
  const v = settings.get(HOLDING_DELAY_KEY);
  return (HOLDING_DELAYS as readonly string[]).includes(v ?? '') ? (v as HoldingDelay) : DEFAULT_HOLDING_DELAY;
}

/** Minutes until the holding message, or null when the owner turned it off. */
export function holdingDelayMinutes(settings: Settings): number | null {
  const v = holdingDelay(settings);
  return v === 'off' ? null : Number(v);
}

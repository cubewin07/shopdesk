import type { OrderStatus } from '../../connectors/types';
import type { ShopMode } from '../domain';
import { loadPolicy } from './config';
import { normalizeVi } from './normalize';
import { containsWord } from './word-match';

export type GateReason = 'draft_only' | 'sensitive_topic' | 'order_status' | 'low_confidence';

export interface GateInput {
  mode: ShopMode;
  /** Buyer messages since the shop's last reply. Untrusted: only ever matched, never interpreted. */
  buyerTexts: string[];
  linkedOrderStatuses: OrderStatus[];
  confidence?: 'high' | 'low';
}

export type GateResult = { escalate: false } | { escalate: true; reasons: GateReason[]; categories: string[]; matches: string[] };

const ESCALATING_STATUSES: OrderStatus[] = ['cancel_requested', 'return_refund'];

/**
 * Sensitivity gate (spec §6.4 step 1). Deterministic; it can only turn a send into an
 * escalation, never the reverse. Mode `off` is handled by the caller (it means "paused").
 */
export function checkSensitivity(input: GateInput): GateResult {
  const reasons: GateReason[] = [];
  const categories: string[] = [];
  const matches: string[] = [];

  if (input.mode === 'draft_only') reasons.push('draft_only');

  const text = normalizeVi(input.buyerTexts.join('\n'));
  for (const [category, terms] of Object.entries(loadPolicy().sensitive)) {
    const hit = terms.filter((t) => containsWord(text, t));
    if (hit.length) {
      categories.push(category);
      matches.push(...hit);
    }
  }
  if (categories.length) reasons.push('sensitive_topic');

  if (input.linkedOrderStatuses.some((s) => ESCALATING_STATUSES.includes(s))) reasons.push('order_status');
  if (input.confidence === 'low') reasons.push('low_confidence');

  return reasons.length ? { escalate: true, reasons, categories, matches } : { escalate: false };
}

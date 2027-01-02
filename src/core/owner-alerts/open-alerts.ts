import type { AlertTarget, Problem } from './types';
import { claudeSection, ofKind } from './words';

/** The open problems Tổng quan doesn't count by itself, each with where the first one is solved. */
export interface OpenAlerts {
  shops: number;
  shopAt: string | null;
  failed: number;
  failedAt: string | null;
  /** The setting that gets Claude going again; null: Claude is fine. */
  claude: Extract<AlertTarget, { to: 'settings' }>['section'] | null;
  goodsLow: number;
}
export const NO_ALERTS: OpenAlerts = { shops: 0, shopAt: null, failed: 0, failedAt: null, claude: null, goodsLow: 0 };

export function openAlerts(problems: readonly Problem[]): OpenAlerts {
  const shops = ofKind(problems, 'shop');
  const failed = ofKind(problems, 'failed');
  const [claude] = ofKind(problems, 'claude');
  return {
    shops: new Set(shops.map((s) => s.shopId)).size,
    shopAt: shops[0]?.shopId ?? null,
    failed: failed.length,
    failedAt: failed[0]?.conversationId ?? null,
    claude: claude ? claudeSection(claude.state) : null,
    goodsLow: ofKind(problems, 'stock').filter((s) => s.state === 'low').length,
  };
}

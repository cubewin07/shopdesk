import type { AlertTarget, Problem } from './types';
import { claudeSection, ofKind, shopsToSee } from './words';

/** The open problems Tổng quan doesn't count by itself, each with where the first one is solved. */
export interface OpenAlerts {
  /** Shops that need a login or a verification. */
  login: number;
  loginAt: string | null;
  /** Shops whose chats, orders or products aren't read completely. */
  unread: number;
  unreadAt: string | null;
  failed: number;
  failedAt: string | null;
  /** The setting that gets Claude going again; null: Claude is fine. */
  claude: Extract<AlertTarget, { to: 'settings' }>['section'] | null;
  goodsLow: number;
}
export const NO_ALERTS: OpenAlerts = { login: 0, loginAt: null, unread: 0, unreadAt: null, failed: 0, failedAt: null, claude: null, goodsLow: 0 };

export function openAlerts(problems: readonly Problem[]): OpenAlerts {
  const { login, unread } = shopsToSee(problems);
  const failed = ofKind(problems, 'failed');
  const [claude] = ofKind(problems, 'claude');
  return {
    login: login.length,
    loginAt: login[0] ?? null,
    unread: unread.length,
    unreadAt: unread[0] ?? null,
    failed: failed.length,
    failedAt: failed[0]?.conversationId ?? null,
    claude: claude ? claudeSection(claude.state) : null,
    goodsLow: ofKind(problems, 'stock').filter((s) => s.state === 'low').length,
  };
}

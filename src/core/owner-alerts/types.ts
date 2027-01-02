import type { AppEvent, AutopilotAlert } from '../events';
import type { UnusualReason } from '../orders/unusual';
import type { AlertKind } from '../stats/service-settings';

/** Something that needs the owner, with what it takes to say it and to open it. */
export type Problem =
  | { kind: 'draft'; shopId: string; conversationId: string; buyer: string }
  | { kind: 'waiting'; shopId: string; conversationId: string; buyer: string }
  | { kind: 'failed'; shopId: string; conversationId: string; buyer: string; cause: string }
  | { kind: 'return'; shopId: string; orderId: string; replyBy: string }
  | { kind: 'order'; shopId: string; orderId: string; reason: UnusualReason; detail: string }
  /** `listings`: shop products that still offer it. */
  | { kind: 'stock'; state: 'sold_out' | 'low'; name: string; listings: number }
  | { kind: 'rated'; name: string; low: number; total: number }
  | { kind: 'shop'; shopId: string; state: 'logged_out' | 'verification_required' | 'connection' }
  | { kind: 'claude'; state: 'off_duty' | AutopilotAlert };
export type ProblemKind = Problem['kind'];

export interface Found {
  /** Names the occurrence: what was told under a key is never told again under it. */
  key: string;
  problem: Problem;
  /** There before anyone could call it news: listed, never told. */
  old?: boolean;
  /** Listed, but not to be told yet: somebody is typing, or the chats weren't read again since the start. */
  unsure?: boolean;
}

/** Answers one question from the stores: what is wrong right now? */
export interface Source {
  name: string;
  /** Looked at when one of these happens… */
  on: readonly AppEvent['type'][];
  /** …and this often anyway. */
  every: number;
  /** What its very first look ever finds is `old`. */
  firstIsOld?: boolean;
  /** Everything that is wrong now. Null: it can't tell, so nothing changes. */
  read(): Found[] | null;
}

/** What a click opens. */
export type AlertTarget =
  | { to: 'conversation'; conversationId: string }
  | { to: 'order'; shopId: string; orderId: string }
  | { to: 'return'; shopId: string; orderId: string }
  | { to: 'shop'; shopId: string }
  | { to: 'settings'; section: 'settings-mcp' | 'settings-autopilot' }
  | { to: 'approvals' | 'waiting' | 'inbox' | 'orders' | 'returns' | 'stock' | 'today' };

export interface AlertMessage {
  kind: AlertKind | 'morning' | 'evening';
  title: string;
  body: string;
  open: AlertTarget;
}

/** The day in figures, for the two summaries. */
export interface DayFigures {
  toShip: number;
  toConfirm: number;
  cancelRequested: number;
  /** Null: no shop's orders are read. */
  sales: { revenue: number; orders: number; cancelled: number; /** Some of the day's orders may be missing. */ partial: boolean } | null;
}

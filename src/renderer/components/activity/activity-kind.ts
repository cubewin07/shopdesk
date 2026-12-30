import { escalationCategories, escalationReasons } from '../../../shared/labels.vi';
import type { ExportNote } from '../../../shared/exports';
import type { ImportKind } from '../../../core/import/types';
import { vi } from '../../i18n/vi';
import { moneyDetails } from './money-details';
import { formatCount } from '../overview/format';

export type ActivityKind = 'sent' | 'escalated' | 'problem' | 'money' | 'settings' | 'other';

export const ACTIVITY_KINDS: readonly ActivityKind[] = ['sent', 'escalated', 'problem', 'money', 'settings'];

const SENT = new Set(['outbox.sent', 'outbox.enqueue', 'escalation.sent_draft', 'escalation.sent_edited', 'reply', 'send_now']);
const ESCALATED = new Set(['escalate', 'deny', 'escalation.opened', 'escalation.updated', 'escalation.instructed', 'escalation.ignored', 'escalation.holding', 'escalation.expired', 'escalation.answered']);
const PROBLEM = new Set(['outbox.blocked', 'outbox.stale', 'outbox.failed', 'shop.ready_failed', 'proxy.credentials_unavailable']);
/** Thu chi: costs, cost prices, payouts matched by hand and imported files; and what is sold over the counter. */
const MONEY_PREFIXES = ['cost.', 'cost_price.', 'import.', 'reconcile.', 'store_', 'stock.', 'goods.', 'party.', 'purchase.', 'cash.'];
const SETTINGS_PREFIXES = ['shop.', 'claude.', 'mcp.', 'telegram.', 'autopilot.', 'settings.'];

/** Groups audit actions into what the owner scans for: what went out, what needs him, what went wrong. */
export function activityKind(action: string): ActivityKind {
  if (SENT.has(action)) return 'sent';
  if (ESCALATED.has(action)) return 'escalated';
  if (PROBLEM.has(action)) return 'problem';
  if (MONEY_PREFIXES.some((p) => action.startsWith(p))) return 'money';
  if (SETTINGS_PREFIXES.some((p) => action.startsWith(p))) return 'settings';
  return 'other';
}

const MAX_DETAIL = 80;
/** Room for an old and a new value, a date and a product's name. */
const MAX_MONEY_DETAIL = 160;
const cut = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const ID_KEY = /ids?$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Internal bookkeeping the owner never needs to read. */
const HIDDEN_KEYS = new Set(['holding', 'origin', 'platform', 'conversation', 'source', 'from', 'outcome', 'topics', 'result', 'resetToDraftOnly']);

/** Settings values the owner knows by their label, not their code. */
const VALUE_LABELS: Record<string, Record<string, string>> = {
  stage: vi.stage,
  mode: vi.mode,
  holder: vi.autopilot.holders,
  model: vi.autopilot.models,
  value: vi.approvalSettings.options,
  why: vi.activity.superseded,
};

/** Codes in plain words; a key this app version doesn't know stays `key: value`, so nothing is lost. */
function detailPart(key: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return '';
  const label = VALUE_LABELS[key]?.[String(value)];
  if (label) return label;
  if (key === 'name' || key === 'note' || key === 'error') return String(value);
  if (key === 'via' && value === 'telegram') return vi.activity.viaTelegram;
  if (key === 'deleteData') return value ? vi.activity.dataDeleted : '';
  if (key === 'verified') return value ? '' : vi.activity.keyUnverified;
  if (key === 'chars' && typeof value === 'number') return vi.activity.chars(value);
  if (key === 'category' && typeof value === 'string') return escalationCategories[value] ?? value;
  if (key === 'reason' && typeof value === 'string')
    return value
      .split(',')
      .map((r) => escalationReasons[r.trim()] ?? r.trim())
      .join(', ');
  if (key === 'import' && typeof value === 'object') {
    const d = value as { kind: ImportKind; file: string; added: number; known: number; skipped: number };
    return vi.money.imports.log(vi.money.imports.kinds[d.kind], d.file, formatCount(d.added), formatCount(d.known), formatCount(d.skipped));
  }
  if (key === 'export' && typeof value === 'object') {
    const d = value as ExportNote;
    return vi.exports.log(vi.exports.kinds[d.what], d.covers, d.file, d.rows === null ? null : formatCount(d.rows));
  }
  if (key === 'cause' && typeof value === 'string') return vi.inbox.unsent.causes[value] ?? vi.inbox.unsent.unknownCause;
  const money = vi.activity.reconcile[key];
  if (money) return money(String(value));
  if (key === 'reasons' && Array.isArray(value)) {
    const guard: Record<string, string> = vi.inbox.reasons;
    return value.map((r) => guard[String(r)] ?? String(r)).join(', ');
  }
  return `${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`;
}

/** One short line of details. Internal ids mean nothing to the owner and are left out, as is a shop name already shown. */
export function shortDetails(details: unknown, shopName = ''): string {
  if (details === null || details === undefined) return '';
  const money = moneyDetails(details);
  if (money !== null) return cut(money, MAX_MONEY_DETAIL);
  const long = typeof details === 'object' && 'export' in details;
  const text =
    typeof details === 'object'
      ? Object.entries(details as Record<string, unknown>)
          .filter(([k, v]) => !ID_KEY.test(k) && !HIDDEN_KEYS.has(k) && !(typeof v === 'string' && UUID.test(v)))
          .map(([k, v]) => detailPart(k, v))
          .filter((part) => part && part !== shopName)
          .join(' · ')
      : String(details);
  return cut(text, long ? MAX_MONEY_DETAIL : MAX_DETAIL);
}

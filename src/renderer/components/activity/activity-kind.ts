import { escalationCategories, escalationReasons } from '../../../shared/labels.vi';
import { vi } from '../../i18n/vi';

export type ActivityKind = 'sent' | 'escalated' | 'problem' | 'settings' | 'other';

export const ACTIVITY_KINDS: readonly ActivityKind[] = ['sent', 'escalated', 'problem', 'settings'];

const SENT = new Set(['outbox.sent', 'outbox.enqueue', 'escalation.sent_draft', 'escalation.sent_edited', 'reply', 'send_now']);
const ESCALATED = new Set(['escalate', 'deny', 'escalation.opened', 'escalation.updated', 'escalation.instructed', 'escalation.ignored', 'escalation.holding', 'escalation.expired']);
const PROBLEM = new Set(['outbox.blocked', 'outbox.stale', 'outbox.failed', 'shop.ready_failed', 'proxy.credentials_unavailable']);
const SETTINGS_PREFIXES = ['shop.', 'claude.', 'mcp.', 'telegram.', 'autopilot.', 'settings.'];

/** Groups audit actions into what the owner scans for: what went out, what needs him, what went wrong. */
export function activityKind(action: string): ActivityKind {
  if (SENT.has(action)) return 'sent';
  if (ESCALATED.has(action)) return 'escalated';
  if (PROBLEM.has(action)) return 'problem';
  if (SETTINGS_PREFIXES.some((p) => action.startsWith(p))) return 'settings';
  return 'other';
}

const MAX_DETAIL = 80;
const ID_KEY = /ids?$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Internal bookkeeping the owner never needs to read. */
const HIDDEN_KEYS = new Set(['holding', 'origin']);

/** Escalation codes in plain words; any other key stays `key: value`. */
function detailPart(key: string, value: unknown): string {
  if (key === 'category' && typeof value === 'string') return escalationCategories[value] ?? value;
  if (key === 'reason' && typeof value === 'string')
    return value
      .split(',')
      .map((r) => escalationReasons[r.trim()] ?? r.trim())
      .join(', ');
  if (key === 'cause' && typeof value === 'string') return vi.inbox.unsent.causes[value] ?? vi.inbox.unsent.unknownCause;
  if (key === 'reasons' && Array.isArray(value)) {
    const guard: Record<string, string> = vi.inbox.reasons;
    return value.map((r) => guard[String(r)] ?? String(r)).join(', ');
  }
  return `${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`;
}

/** One short line of details. Internal ids mean nothing to the owner and are left out. */
export function shortDetails(details: unknown): string {
  if (details === null || details === undefined) return '';
  const text =
    typeof details === 'object'
      ? Object.entries(details as Record<string, unknown>)
          .filter(([k, v]) => !ID_KEY.test(k) && !HIDDEN_KEYS.has(k) && !(typeof v === 'string' && UUID.test(v)))
          .map(([k, v]) => detailPart(k, v))
          .join(' · ')
      : String(details);
  return text.length > MAX_DETAIL ? `${text.slice(0, MAX_DETAIL - 1)}…` : text;
}

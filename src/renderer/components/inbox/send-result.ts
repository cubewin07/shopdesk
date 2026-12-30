import type { AnswerResult } from '../../../core/replies/reply-service';
import { vi } from '../../i18n/vi';

/** Why the outbox refused a reply, as lines for the owner; null when it was queued. */
export function refusalLines(res: AnswerResult): string[] | null {
  if (res.status === 'queued') return null;
  if (res.status === 'blocked') return [vi.inbox.blockedTitle, ...res.reasons.map((r) => vi.inbox.reasons[r])];
  if (res.status === 'stale') return [vi.inbox.stale];
  if (res.status === 'claude_sending') return [vi.inbox.claudeSending, res.text];
  return [vi.inbox.invalid];
}

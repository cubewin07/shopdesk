import type { EnqueueResult } from '../../../core/outbox/outbox';
import { vi } from '../../i18n/vi';

/** Why the outbox refused a reply, as lines for the owner; null when it was queued. */
export function refusalLines(res: EnqueueResult): string[] | null {
  if (res.status === 'queued') return null;
  if (res.status === 'blocked') return [vi.inbox.blockedTitle, ...res.reasons.map((r) => vi.inbox.reasons[r])];
  if (res.status === 'stale') return [vi.inbox.stale];
  return [vi.inbox.invalid];
}

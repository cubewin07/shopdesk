import { z } from 'zod';
import type { AuditLog } from '../../core/audit';
import { buildIssue, FeedbackInput, type FeedbackContext, type FeedbackResult, type Issue } from '../../core/feedback/feedback';
import { findContact } from '../../core/policy/guard';
import { CHANNELS } from '../../shared/ipc';
import type { IpcMainLike } from '../ipc';
import { REPO, type PostResult } from './gh';

export interface FeedbackIpcDeps {
  context: FeedbackContext;
  post: (issue: Issue) => Promise<PostResult>;
  audit: Pick<AuditLog, 'record'>;
  openExternal: (url: string) => Promise<void>;
  log: (msg: string, details?: unknown) => void;
}

const IssueNumber = z.number().int().positive();

/** Góp ý (spec §6.8): the repo is public, so contact details are refused here, whatever the window sent. */
export function registerFeedbackIpc(ipc: IpcMainLike, d: FeedbackIpcDeps): void {
  ipc.handle(CHANNELS.feedbackContext, () => d.context);
  ipc.handle(CHANNELS.feedbackSend, async (_e, raw): Promise<FeedbackResult> => {
    const input = FeedbackInput.parse(raw);
    for (const text of [input.title, input.description]) {
      const { phone, email } = findContact(text);
      const match = phone ?? email;
      if (match) return { ok: false, why: 'contact', match };
    }
    const issue = buildIssue(input, d.context);
    const posted = await d.post(issue);
    if (!posted.ok) {
      d.log('feedback not posted', { why: posted.why, detail: posted.detail });
      return { ok: false, why: posted.why };
    }
    d.audit.record({ actor: 'operator', action: 'feedback.sent', details: { number: posted.number, kind: input.kind } });
    return { ok: true, number: posted.number, labelled: issue.labels.every((l) => posted.labels.includes(l)) };
  });
  ipc.handle(CHANNELS.feedbackOpen, (_e, n) => d.openExternal(`https://github.com/${REPO}/issues/${IssueNumber.parse(n)}`));
}

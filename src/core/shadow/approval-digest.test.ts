import { expect, test } from 'vitest';
import { openDb } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { approvalDigest } from './approval-digest';

const at = (hhmm: string) => `2026-12-22T${hhmm}:00.000Z`;

function seed() {
  const db = openDb(':memory:');
  const repo = new ShopsRepo(db);
  const sm = repo.upsertShopManagerShop({ smShopId: 'sm-1', platform: 'shopee', name: 'Kimcook', sellerId: '1' }).shop;
  const native = repo.create({ platform: 'fake', displayName: 'Fake' });
  let n = 0;
  const conversation = (shopId: string) => {
    const id = `c${++n}`;
    db.prepare('INSERT INTO conversations (id, shop_id, platform_conversation_id) VALUES (?, ?, ?)').run(id, shopId, id);
    return id;
  };
  const escalation = (conv: string, created: string, status = 'pending', resolved: string | null = null) =>
    db.prepare("INSERT INTO escalations (id, conversation_id, category, reason, status, created_at, resolved_at) VALUES (?, ?, 'x', 'r', ?, ?, ?)").run(`e${++n}`, conv, status, created, resolved);
  const outbox = (conv: string, status: string, error: string | null, when: string) =>
    db.prepare("INSERT INTO outbox (id, conversation_id, text, origin, status, error, created_at) VALUES (?, ?, 'Dạ', 'owner_telegram', ?, ?, ?)").run(`o${++n}`, conv, status, error, when);
  const holding = (shopId: string, result: string, when: string) =>
    db.prepare("INSERT INTO audit_log (ts, actor, action, shop_id, details_json) VALUES (?, 'system', 'escalation.holding', ?, ?)").run(when, shopId, JSON.stringify({ result }));
  return { db, sm, native, conversation, escalation, outbox, holding };
}

test('counts how the owner handled drafts, for the given shops only', () => {
  const s = seed();
  const a = s.conversation(s.sm.id);
  const f = s.conversation(s.native.id);
  s.escalation(a, at('09:00'), 'sent_draft', at('09:05'));
  s.escalation(a, at('09:10'), 'sent_draft', at('09:12'));
  s.escalation(a, at('10:00'), 'sent_edited', at('10:03'));
  s.escalation(a, at('11:00'), 'ignored', at('11:01'));
  s.escalation(a, at('12:00'));
  s.escalation(a, '2026-12-20T12:00:00.000Z', 'expired', at('12:00'));
  s.escalation(f, at('09:00'), 'sent_draft', at('09:01'));
  s.outbox(a, 'sent', null, at('09:05'));
  s.outbox(a, 'sent', null, at('10:03'));
  s.outbox(a, 'failed', 'unconfirmed', at('11:30'));
  s.outbox(a, 'failed', 'dry_run', at('11:31'));
  s.outbox(f, 'sent', null, at('09:01'));
  s.holding(s.sm.id, 'queued', at('12:10'));
  s.holding(s.sm.id, 'answered', at('12:11'));
  s.holding(s.native.id, 'queued', at('12:10'));

  expect(approvalDigest(s.db, [s.sm.id], at('00:00'), at('23:59'))).toEqual({ drafts: 5, sentAsIs: 2, edited: 1, ignored: 1, expired: 1, waiting: 1, sent: 2, holdingSent: 1, failed: 1 });
});

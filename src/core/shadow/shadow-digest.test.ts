import { expect, test } from 'vitest';
import { openDb } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { shadowDigest } from './shadow-digest';

const DAY = '2026-12-21T';
const at = (hhmm: string) => `${DAY}${hhmm}:00.000Z`;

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
  const buyerSays = (shopId: string, conv: string, when: string, sender = 'buyer') =>
    db.prepare("INSERT INTO messages (id, shop_id, conversation_id, platform_message_id, sender, kind, text, sent_at, origin) VALUES (?, ?, ?, ?, ?, 'text', 'x', ?, 'observed')").run(`m${++n}`, shopId, conv, `m${n}`, sender, when);
  const outbox = (conv: string, origin: string, status: string, error: string | null, when: string) =>
    db.prepare('INSERT INTO outbox (id, conversation_id, text, origin, status, error, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(`o${++n}`, conv, 'Dạ', origin, status, error, when);
  const escalation = (conv: string, when: string) =>
    db.prepare("INSERT INTO escalations (id, conversation_id, category, reason, created_at) VALUES (?, ?, 'return', 'r', ?)").run(`e${++n}`, conv, when);
  const audit = (action: string, shopId: string | null, when: string) =>
    db.prepare("INSERT INTO audit_log (ts, actor, action, shop_id, details_json) VALUES (?, 'system', ?, ?, '{}')").run(when, action, shopId);
  return { db, audit, sm, native, conversation, buyerSays, outbox, escalation };
}

test('counts only the given shops, inside the window', () => {
  const s = seed();
  const a = s.conversation(s.sm.id);
  const b = s.conversation(s.sm.id);
  const f = s.conversation(s.native.id);
  s.buyerSays(s.sm.id, a, at('09:00'));
  s.buyerSays(s.sm.id, a, at('09:01'));
  s.buyerSays(s.sm.id, b, at('10:00'));
  s.buyerSays(s.sm.id, b, at('10:05'), 'seller_human');
  s.buyerSays(s.native.id, f, at('10:00'));
  s.buyerSays(s.sm.id, a, '2026-12-20T09:00:00.000Z');
  s.outbox(a, 'ai_auto', 'failed', 'dry_run', at('09:02'));
  s.outbox(b, 'owner_telegram', 'failed', 'dry_run', at('10:03'));
  s.outbox(b, 'human_app', 'failed', 'dry_run', at('10:04'));
  s.outbox(a, 'ai_auto', 'failed', 'conversation_locked', at('09:03'));
  s.outbox(f, 'ai_auto', 'failed', 'dry_run', at('10:01'));
  s.escalation(b, at('10:02'));
  s.escalation(f, at('10:02'));
  s.audit('template.drafted', s.sm.id, at('09:01'));
  s.audit('template.drafted', s.native.id, at('09:01'));
  s.audit('shopmanager.unmatched', null, at('11:00'));
  s.audit('shopmanager.unmatched', null, '2026-12-20T11:00:00.000Z');

  const d = shadowDigest(s.db, [s.sm.id], at('00:00'), at('23:59'), { unmatched: true });
  expect(d).toEqual({ buyerMessages: 3, conversations: 2, unmatched: 1, wouldAutoSend: 1, ownerApproved: 2, escalated: 1, templates: 1 });
});

test('an empty day is all zeros', () => {
  const s = seed();
  expect(shadowDigest(s.db, [s.sm.id], at('00:00'), at('23:59'))).toEqual({ buyerMessages: 0, conversations: 0, unmatched: 0, wouldAutoSend: 0, ownerApproved: 0, escalated: 0, templates: 0 });
});

test('no shops: all zeros, unmatched left out unless asked', () => {
  const s = seed();
  s.audit('shopmanager.unmatched', null, at('11:00'));
  expect(shadowDigest(s.db, [], at('00:00'), at('23:59'))).toMatchObject({ buyerMessages: 0, unmatched: 0 });
});

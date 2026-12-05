import { beforeEach, describe, expect, test } from 'vitest';
import type { Message } from '../../connectors/types';
import { InboxStore } from '../inbox/inbox-store';
import { openDb, type Database } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { replyFixture } from '../replies/test-helpers';
import { EscalationsStore } from './escalations-store';

let db: Database;
let inbox: InboxStore;
let store: EscalationsStore;
let clock: Date;
let shopId: string;
let conv: string;
let n = 0;

const msg = (over: Partial<Message> = {}): Message => ({
  platformMessageId: `m${++n}`,
  platformConversationId: 'c1',
  sender: 'buyer',
  kind: 'text',
  text: 'em muốn hoàn tiền',
  sentAt: new Date(Date.UTC(2026, 11, 5, 10, 0, n)).toISOString(),
  ...over,
});

beforeEach(() => {
  db = openDb(':memory:');
  shopId = new ShopsRepo(db).create({ platform: 'fake', displayName: 'S' }).id;
  inbox = new InboxStore(db);
  clock = new Date('2026-12-05T10:00:00Z');
  store = new EscalationsStore(db, inbox, () => clock);
  n = 0;
  conv = inbox.ingestMessage(shopId, msg()).conversationId;
});

const open = (draft = 'Dạ shop kiểm tra ạ') => store.open({ conversationId: conv, category: 'returns', reason: 'sensitive_topic', draftText: draft });

describe('EscalationsStore', () => {
  test('open creates a pending escalation and puts the conversation in waiting_owner', () => {
    const { escalation, created } = open();
    expect(created).toBe(true);
    expect(escalation).toMatchObject({ conversationId: conv, shopId, status: 'pending', draftText: 'Dạ shop kiểm tra ạ', holdingSent: false });
    expect(inbox.get(conv)?.state).toBe('waiting_owner');
  });

  test('a second open on the same conversation updates the pending one', () => {
    const first = open('nháp 1').escalation;
    const second = store.open({ conversationId: conv, category: 'guard_blocked', reason: 'phone', draftText: 'nháp 2' });
    expect(second.created).toBe(false);
    expect(second.escalation).toMatchObject({ id: first.id, category: 'guard_blocked', reason: 'phone', draftText: 'nháp 2' });
    expect(store.pending()).toHaveLength(1);
  });

  test('ignored marks the conversation handled', () => {
    const { escalation } = open();
    expect(store.resolve(escalation.id, 'ignored')).toMatchObject({ status: 'ignored', resolvedAt: clock.toISOString() });
    expect(inbox.get(conv)?.state).toBe('handled');
    expect(store.pending()).toEqual([]);
    expect(store.pendingFor(conv)).toBeNull();
  });

  test('resolving twice throws', () => {
    const { escalation } = open();
    store.resolve(escalation.id, 'sent_draft');
    expect(() => store.resolve(escalation.id, 'ignored')).toThrow();
  });

  test('sent and instructed reopen the conversation', () => {
    const { escalation } = open();
    store.resolve(escalation.id, 'sent_edited', 'Dạ shop hoàn tiền cho mình ạ');
    expect(inbox.get(conv)?.state).toBe('open');
    expect(store.get(escalation.id)?.ownerText).toBe('Dạ shop hoàn tiền cho mình ạ');
  });

  test('an instruction is used once', () => {
    const { escalation } = open();
    store.resolve(escalation.id, 'instructed', 'Đồng ý hoàn tiền');
    expect(inbox.get(conv)?.state).toBe('open');
    expect(store.unusedInstruction(conv)).toMatchObject({ id: escalation.id, ownerText: 'Đồng ý hoàn tiền' });
    store.markInstructionUsed(escalation.id);
    expect(store.unusedInstruction(conv)).toBeNull();
  });

  test('markHoldingSent is recorded', () => {
    const { escalation } = open();
    store.markHoldingSent(escalation.id);
    expect(store.get(escalation.id)?.holdingSent).toBe(true);
  });

  test('expireOlderThan expires only old pending escalations and reopens the conversation', () => {
    const old = open().escalation;
    clock = new Date(clock.getTime() + 11 * 3_600_000);
    const c2 = inbox.ingestMessage(shopId, msg({ platformConversationId: 'c2' })).conversationId;
    const young = store.open({ conversationId: c2, category: 'returns', reason: 'x', draftText: null }).escalation;
    clock = new Date(clock.getTime() + 2 * 3_600_000);
    expect(store.expireOlderThan(12 * 3_600_000).map((e) => e.id)).toEqual([old.id]);
    expect(store.get(old.id)?.status).toBe('expired');
    expect(store.get(young.id)?.status).toBe('pending');
    expect(inbox.get(conv)?.state).toBe('open');
  });

  test('dueForReminder returns pending escalations past the cutoff until reminded', () => {
    const due = open().escalation;
    const c2 = inbox.ingestMessage(shopId, msg({ platformConversationId: 'c2' })).conversationId;
    clock = new Date(clock.getTime() + 2 * 60_000);
    const young = store.open({ conversationId: c2, category: 'returns', reason: 'x', draftText: null }).escalation;
    const c3 = inbox.ingestMessage(shopId, msg({ platformConversationId: 'c3' })).conversationId;
    const done = store.open({ conversationId: c3, category: 'returns', reason: 'x', draftText: null }).escalation;
    store.resolve(done.id, 'ignored');
    clock = new Date(clock.getTime() + 29 * 60_000);
    expect(store.dueForReminder(30 * 60_000).map((e) => e.id)).toEqual([due.id]);
    store.markReminded(due.id);
    expect(store.dueForReminder(30 * 60_000)).toEqual([]);
    expect(young.id).toBeTruthy();
  });

  test('pending lists oldest first and skips removed shops', () => {
    const a = open().escalation;
    const otherShop = new ShopsRepo(db).create({ platform: 'fake', displayName: 'T' }).id;
    clock = new Date(clock.getTime() + 1000);
    const c2 = inbox.ingestMessage(otherShop, msg({ platformConversationId: 'c9' })).conversationId;
    const b = store.open({ conversationId: c2, category: 'returns', reason: 'x', draftText: null }).escalation;
    expect(store.pending().map((e) => e.id)).toEqual([a.id, b.id]);
    new ShopsRepo(db).remove(otherShop);
    expect(store.pending().map((e) => e.id)).toEqual([a.id]);
  });
});

test('holdingDue lists only pending, unsent, due escalations of live shops', () => {
  const f = replyFixture();
  const at = (iso: string) => new Date(iso);
  const mk = (conv: string, due: string | null) => f.escalations.open({ conversationId: f.buyer('x', conv).conversationId, category: 'x', reason: 'r', draftText: null, holdingDueAt: due }).escalation;
  const due = mk('c1', '2026-12-05T09:10:00.000Z');
  const later = mk('c2', '2026-12-05T09:30:00.000Z');
  mk('c3', null);
  const sent = mk('c4', '2026-12-05T09:00:00.000Z');
  f.escalations.markHoldingSent(sent.id);
  const resolved = mk('c5', '2026-12-05T09:00:00.000Z');
  f.escalations.resolve(resolved.id, 'ignored');
  expect(f.escalations.holdingDue(at('2026-12-05T09:15:00.000Z')).map((e) => e.id)).toEqual([due.id]);
  f.escalations.clearHoldingDue(due.id);
  expect(f.escalations.holdingDue(at('2026-12-05T09:45:00.000Z')).map((e) => e.id)).toEqual([later.id]);
  f.repo.remove(f.shop.id);
  expect(f.escalations.holdingDue(at('2026-12-05T09:45:00.000Z'))).toEqual([]);
});

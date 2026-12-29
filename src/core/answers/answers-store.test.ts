import { expect, test } from 'vitest';
import { replyFixture } from '../replies/test-helpers';
import { AnswersStore } from './answers-store';

const setup = () => {
  let t = new Date('2026-12-05T09:00:00.000Z').getTime();
  const f = replyFixture();
  const answers = new AnswersStore(f.db, () => new Date(t));
  const tick = (ms = 60_000) => (t += ms);
  const queue = (conversationId: string, text: string) => {
    const r = f.outbox.enqueue({ conversationId, text, origin: 'ai_auto', basedOnMessageId: f.inbox.stats(conversationId).latestMessageId });
    if (r.status !== 'queued') throw new Error(`not queued: ${r.status}`);
    return r.outboxIds;
  };
  return { f, answers, tick, queue };
};

test('record and list newest first with derived status', () => {
  const { f, answers, tick, queue } = setup();
  const a = f.buyer('size M còn không', 'c1');
  const first = answers.record({ conversationId: a.conversationId, kind: 'auto', question: ['size M còn không'], text: 'Dạ còn ạ', escalationId: null, outboxIds: queue(a.conversationId, 'Dạ còn ạ') });
  tick();
  const b = f.buyer('giảm giá không', 'c2');
  const second = answers.record({ conversationId: b.conversationId, kind: 'approved', question: ['giảm giá không'], text: 'Dạ không ạ', escalationId: 'e1', outboxIds: queue(b.conversationId, 'Dạ không ạ') });
  expect(answers.list({ limit: 10 }).map((x) => x.id)).toEqual([second, first]);
  expect(answers.get(first)).toMatchObject({ shopId: f.shop.id, kind: 'auto', question: ['size M còn không'], text: 'Dạ còn ạ', status: 'sending', createdAt: '2026-12-05T09:00:00.000Z' });
  f.deliverAll();
  expect(answers.get(first)?.status).toBe('sent');
  const [id] = answers.get(second)!.outboxIds;
  f.db.prepare("UPDATE outbox SET status = 'failed' WHERE id = ?").run(id);
  expect(answers.get(second)?.status).toBe('failed');
  f.db.prepare("UPDATE outbox SET status = 'superseded' WHERE id = ?").run(id);
  expect(answers.get(second)?.status).toBe('superseded');
});

test('filters by shop, kind and since', () => {
  const { f, answers, tick } = setup();
  const a = f.buyer('x', 'c1');
  answers.record({ conversationId: a.conversationId, kind: 'auto', question: [], text: '1', escalationId: null, outboxIds: [] });
  tick(3_600_000);
  answers.record({ conversationId: a.conversationId, kind: 'edited', question: [], text: '2', escalationId: null, outboxIds: [] });
  expect(answers.list({ kind: 'edited', limit: 10 }).map((x) => x.text)).toEqual(['2']);
  expect(answers.list({ sinceIso: '2026-12-05T09:30:00.000Z', limit: 10 }).map((x) => x.text)).toEqual(['2']);
  expect(answers.list({ shopId: f.shop.id, limit: 1 }).map((x) => x.text)).toEqual(['2']);
  expect(answers.list({ shopId: 'other', limit: 10 })).toEqual([]);
});

test('hides deleted shops', () => {
  const { f, answers } = setup();
  const a = f.buyer('x');
  answers.record({ conversationId: a.conversationId, kind: 'auto', question: [], text: '1', escalationId: null, outboxIds: [] });
  f.repo.remove(f.shop.id);
  expect(answers.list({ limit: 10 })).toEqual([]);
});

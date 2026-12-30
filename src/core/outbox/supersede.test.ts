import { describe, expect, test } from 'vitest';
import type { OutboxOrigin } from './outbox';
import { outboxFixture } from './test-helpers';

const setup = () => {
  const f = outboxFixture();
  const send = (origin: OutboxOrigin, text: string, splitLines = false) =>
    f.outbox.enqueue({ conversationId: f.conversationId, text, origin, splitLines, basedOnMessageId: f.inbox.stats(f.conversationId).latestMessageId });
  const rows = () => f.db.prepare('SELECT text, status FROM outbox ORDER BY rowid').all();
  return { ...f, send, rows };
};

describe("a person's reply cancels Claude's queued ones (R1)", () => {
  test.each(['human_app', 'owner_telegram'] as const)('%s wins over a queued reply', (origin) => {
    const f = setup();
    f.send('ai_auto', 'CLAUDE');
    expect(f.send(origin, 'BO')).toMatchObject({ status: 'queued' });
    expect(f.rows()).toEqual([
      { text: 'CLAUDE', status: 'superseded' },
      { text: 'BO', status: 'queued' },
    ]);
    expect(f.outbox.next(f.shop.id)?.text).toBe('BO');
    expect(f.outbox.unsent(f.conversationId).map((u) => u.text)).toEqual(['BO']);
    expect(f.events.map((e) => e.type)).toContain('outbox.superseded');
    expect(f.events.map((e) => e.type)).not.toContain('outbox.failed');
    expect(f.audit.recent(5)).toContainEqual(expect.objectContaining({ action: 'outbox.superseded', actor: origin === 'human_app' ? 'operator' : 'owner', details: expect.objectContaining({ why: 'person_sent' }) }));
  });

  test('what already left stays; the rest of the reply is dropped', () => {
    const f = setup();
    f.send('ai_auto', 'một\nhai\nba', true);
    const first = f.outbox.next(f.shop.id)!;
    f.outbox.markSending(first.id);
    f.outbox.markSent(first.id, 'p1');
    f.send('human_app', 'BO');
    expect(f.rows()).toEqual([
      { text: 'một', status: 'sent' },
      { text: 'hai', status: 'superseded' },
      { text: 'ba', status: 'superseded' },
      { text: 'BO', status: 'queued' },
    ]);
  });

  test("a refused reply leaves Claude's queued", () => {
    const f = setup();
    f.send('ai_auto', 'CLAUDE');
    expect(f.send('human_app', 'gọi 0901234567')).toMatchObject({ status: 'blocked' });
    expect(f.outbox.enqueue({ conversationId: f.conversationId, text: 'BO', origin: 'human_app', basedOnMessageId: 'unknown' })).toEqual({ status: 'stale' });
    expect(f.outbox.next(f.shop.id)?.text).toBe('CLAUDE');
  });

  test("Claude's queued lines don't use up the person's consecutive limit", () => {
    const f = setup();
    let n = 0;
    while (f.send('human_app', `tin ${++n}`).status === 'queued' && n < 50);
    const limit = n - 1;
    const g = setup();
    g.send('ai_auto', Array.from({ length: limit }, (_, i) => `dòng ${i}`).join('\n'), true);
    expect(g.outbox.pendingCount(g.conversationId)).toBe(limit);
    expect(g.send('human_app', 'BO')).toMatchObject({ status: 'queued' });
  });

  test("a person's second message does not cancel their first", () => {
    const f = setup();
    f.send('human_app', 'một');
    f.send('human_app', 'hai');
    expect(f.rows()).toEqual([
      { text: 'một', status: 'queued' },
      { text: 'hai', status: 'queued' },
    ]);
  });
});

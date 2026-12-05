import { describe, expect, test } from 'vitest';
import { openDb } from '../core/store/db';
import { RunsStore, type RunRecord } from './runs-store';

const run = (over: Partial<RunRecord> = {}): RunRecord => ({
  shopId: 's1',
  conversationId: 'c1',
  trigger: 'buyer',
  model: 'claude-opus-5-5',
  servedBy: 'claude-opus-5-5',
  handbookVersion: 'v1',
  input: { turn: 'Khách hỏi size', toolCalls: [{ name: 'search_products', input: { query: 'áo' }, output: '[]' }] },
  decision: { action: 'reply', text: 'Dạ còn ạ', category: '', reason: 'in stock', confidence: 'high' },
  outcome: 'sent',
  error: null,
  usage: { input: 1000, output: 200, cacheRead: 500, cacheWrite: 0 },
  latencyMs: 1234,
  ...over,
});

const clockAt = (iso: string) => {
  let now = new Date(iso);
  return { now: () => now, set: (s: string) => (now = new Date(s)) };
};

describe('RunsStore', () => {
  test('record and recent round-trip JSON fields', () => {
    const store = new RunsStore(openDb(':memory:'));
    const id = store.record(run());
    store.record(run({ outcome: 'error', error: 'network', decision: null, usage: null, servedBy: null }));
    const [latest, first] = store.recent(10);
    expect(first).toMatchObject({ ...run(), id });
    expect(latest).toMatchObject({ outcome: 'error', error: 'network', decision: null, usage: null, servedBy: null });
  });

  test('countSince counts only newer runs', () => {
    const clock = clockAt('2026-12-04T10:00:00Z');
    const store = new RunsStore(openDb(':memory:'), clock.now);
    store.record(run());
    clock.set('2026-12-05T10:00:00Z');
    store.record(run());
    store.record(run());
    expect(store.countSince('2026-12-05T00:00:00Z')).toBe(2);
  });

  test('summarySince sums usage per model and counts outcomes', () => {
    const store = new RunsStore(openDb(':memory:'));
    store.record(run());
    store.record(run({ outcome: 'escalated' }));
    store.record(run({ model: 'claude-haiku-5-5', usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 7 } }));
    store.record(run({ outcome: 'error', usage: null }));
    const s = store.summarySince('2000-01-01T00:00:00Z');
    expect(s.runs).toBe(4);
    expect(s.byOutcome).toEqual({ sent: 2, escalated: 1, error: 1 });
    expect(s.usageByModel).toEqual({
      'claude-opus-5-5': { input: 2000, output: 400, cacheRead: 1000, cacheWrite: 0 },
      'claude-haiku-5-5': { input: 10, output: 5, cacheRead: 0, cacheWrite: 7 },
    });
  });

  test('prune deletes runs older than N days', () => {
    const clock = clockAt('2026-08-01T00:00:00Z');
    const store = new RunsStore(openDb(':memory:'), clock.now);
    store.record(run());
    clock.set('2026-12-05T00:00:00Z');
    store.record(run());
    expect(store.prune(90)).toBe(1);
    expect(store.recent(10)).toHaveLength(1);
  });
});

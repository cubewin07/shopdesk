import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { AppEvent } from '../core/events';
import { decided, type DecideOutcome } from './model';
import { autopilotFixture } from './test-helpers';

const REPLY = { action: 'reply' as const, text: 'Dạ size M còn ạ', category: '', reason: 'in stock', confidence: 'high' as const };
const alerts = (events: AppEvent[]) => events.flatMap((e) => (e.type === 'autopilot.alert' ? [e.kind] : []));

let f: ReturnType<typeof autopilotFixture>;
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-05T10:00:00Z'));
});
afterEach(() => {
  f?.ap.stop();
  vi.useRealTimers();
});

/** Let the debounce fire and the runs finish. */
const settle = async (ms = 15_000) => {
  await vi.advanceTimersByTimeAsync(ms);
  await f.ap.idle();
};

describe('Autopilot', () => {
  test('replies through the pipeline and records the run', async () => {
    f = autopilotFixture();
    f.model.push(decided(REPLY));
    f.ap.start();
    const { conversationId } = f.incoming('size M còn không shop');
    await settle();
    expect(f.sent).toEqual([expect.objectContaining({ conversationId, text: REPLY.text, origin: 'ai_auto' })]);
    expect(f.model.requests[0]).toMatchObject({ model: 'claude-opus-5-6', turn: expect.stringContaining('size M còn không shop') });
    const [run] = f.runs.recent(5);
    expect(run).toMatchObject({ conversationId, trigger: 'buyer', outcome: 'sent', decision: REPLY, model: 'claude-opus-5-6' });
    expect(f.audit.recent(5).find((a) => a.action === 'autopilot.decision')).toMatchObject({ actor: 'claude', conversationId });
  });

  test('debounces a burst', async () => {
    f = autopilotFixture();
    f.model.push(decided(REPLY));
    f.ap.start();
    f.incoming('cân nặng 50kg');
    await vi.advanceTimersByTimeAsync(5_000);
    f.incoming('cao 1m6');
    await vi.advanceTimersByTimeAsync(5_000);
    f.incoming('màu đen');
    await vi.advanceTimersByTimeAsync(14_000);
    expect(f.model.requests).toHaveLength(0);
    await settle(1_000);
    expect(f.model.requests).toHaveLength(1);
    expect(f.model.requests[0]!.turn).toContain('màu đen');
  });

  test('stale reply reschedules once', async () => {
    f = autopilotFixture();
    f.ap.start();
    f.model.push(
      () => {
        f.buyer('à cho mình màu đen'); // arrives while Claude thinks
        return decided(REPLY);
      },
      decided(REPLY),
    );
    f.incoming('size M còn không');
    await settle();
    await settle(0);
    expect(f.runs.recent(5).map((r) => r.outcome)).toEqual(['sent', 'stale']);
    expect(f.model.requests).toHaveLength(2);
  });

  test('a person answers while Claude thinks: no draft, and no second paid run', async () => {
    f = autopilotFixture();
    f.ap.start();
    f.model.push(() => {
      f.inbox.ingestMessage(f.shop.id, f.message({ sender: 'seller_human', text: 'còn em nhé' }));
      return decided({ action: 'escalate', text: 'nháp', category: 'x', reason: 'y', confidence: 'high' });
    });
    const { conversationId } = f.incoming('còn hàng không');
    await settle();
    await settle(0);
    expect(f.runs.recent(5).map((r) => r.outcome)).toEqual(['stale']);
    expect(f.escalations.pendingFor(conversationId)).toBeNull();
  });

  test('no paid run while a person is typing; the chat is taken up when they stop', async () => {
    f = autopilotFixture();
    f.model.push(decided(REPLY));
    f.ap.start();
    const { conversationId } = f.incoming('còn hàng không');
    f.holds.hold(conversationId);
    await settle();
    f.ap.tick();
    await settle(0);
    expect(f.model.requests).toHaveLength(0);
    f.holds.release(conversationId);
    await settle(0);
    expect(f.runs.recent(5).map((r) => r.outcome)).toEqual(['sent']);
  });

  test("no run is paid for while a person's sent reply waits for its copy", async () => {
    f = autopilotFixture();
    f.ap.start();
    const { conversationId, messageId } = f.incoming('còn hàng không');
    f.replies.answer({ conversationId, text: 'BO', basedOnMessageId: messageId });
    const item = f.outbox.next(f.shop.id)!;
    f.outbox.markSending(item.id);
    f.outbox.markSent(item.id, 'sm-send:1');
    await settle();
    f.ap.tick();
    await settle(0);
    expect(f.model.requests).toHaveLength(0);
  });

  test('a person starts typing while Claude thinks: held, then asked again', async () => {
    f = autopilotFixture();
    f.ap.start();
    const { conversationId } = f.incoming('còn hàng không');
    f.model.push(() => {
      f.holds.hold(conversationId);
      return decided(REPLY);
    }, decided(REPLY));
    await settle();
    expect(f.runs.recent(5).map((r) => r.outcome)).toEqual(['held']);
    expect(f.outbox.pendingCount(conversationId)).toBe(0);
    f.holds.release(conversationId);
    await settle(0);
    expect(f.runs.recent(5).map((r) => r.outcome)).toEqual(['sent', 'held']);
  });

  test('escalate decision opens an escalation with draft', async () => {
    f = autopilotFixture();
    f.model.push(decided({ action: 'escalate', text: 'Dạ shop giảm 5% ạ', category: 'discounts', reason: 'haggling', confidence: 'high' }));
    f.ap.start();
    const { conversationId } = f.incoming('bớt cho mình 50k nha');
    await settle();
    expect(f.escalations.pendingFor(conversationId)).toMatchObject({ category: 'discounts', reason: 'haggling', draftText: 'Dạ shop giảm 5% ạ' });
    expect(f.runs.recent(1)[0]!.outcome).toBe('escalated');
  });

  test('low-confidence no_reply escalates; high-confidence no_reply marks handled', async () => {
    f = autopilotFixture();
    f.model.push(decided({ action: 'no_reply', text: '', category: '', reason: 'thanks only', confidence: 'low' }), decided({ action: 'no_reply', text: '', category: '', reason: 'thanks only', confidence: 'high' }));
    f.ap.start();
    const a = f.incoming('ok', 'c1');
    const b = f.incoming('cảm ơn shop', 'c2');
    await settle();
    expect(f.escalations.pendingFor(a.conversationId)).toMatchObject({ category: 'autopilot_unsure' });
    expect(f.inbox.get(b.conversationId)).toMatchObject({ state: 'handled', needsReply: false });
  });

  test('refused and invalid escalate as autopilot_unsure', async () => {
    f = autopilotFixture();
    const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 };
    f.model.push({ kind: 'refused', category: 'cyber', servedBy: 'claude-opus-5-6', usage }, { kind: 'invalid', detail: 'schema', usage }, decided({ ...REPLY, text: '  ' }));
    f.ap.start();
    const ids = ['c1', 'c2', 'c3'].map((c) => f.incoming('hỏi', c).conversationId);
    await settle();
    for (const id of ids) expect(f.escalations.pendingFor(id)).toMatchObject({ category: 'autopilot_unsure', draftText: null });
    expect(f.escalations.pendingFor(ids[0]!)?.reason).toBe('refused');
    expect(f.escalations.pendingFor(ids[1]!)?.reason).toBe('invalid_output');
    expect(f.runs.recent(5).map((r) => r.outcome).sort()).toEqual(['escalated', 'invalid', 'refused']);
  });

  test('auth error stops autopilot', async () => {
    f = autopilotFixture();
    f.model.push({ kind: 'error', error: 'auth' });
    f.ap.start();
    const { conversationId } = f.incoming('size M còn không');
    await settle();
    expect(f.settings.get('autopilot.enabled')).toBe('0');
    expect(alerts(f.events)).toEqual(['invalid_key']);
    expect(f.events.some((e) => e.type === 'autopilot.changed')).toBe(true);
    expect(f.inbox.get(conversationId)?.needsReply).toBe(true);
    expect(f.escalations.pending()).toHaveLength(0);
    expect(f.sent).toHaveLength(0);
    expect(f.ap.state().lastError).toBe('invalid_key');
  });

  test('network error cools down and alerts unreachable', async () => {
    f = autopilotFixture();
    f.model.push({ kind: 'error', error: 'network' }, decided(REPLY));
    f.ap.start();
    f.incoming('size M còn không');
    await settle();
    expect(alerts(f.events)).toEqual(['unreachable']);
    expect(f.sent).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(60_000);
    f.ap.tick();
    await f.ap.idle();
    expect(f.model.requests).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(60_000);
    f.ap.tick();
    await f.ap.idle();
    expect(f.model.requests).toHaveLength(2);
    expect(f.sent).toHaveLength(1);
  });

  test('bad_request escalates as api_rejected and alerts', async () => {
    f = autopilotFixture();
    f.model.push({ kind: 'error', error: 'bad_request' });
    f.ap.start();
    const { conversationId } = f.incoming('xin chào');
    await settle();
    expect(f.escalations.pendingFor(conversationId)).toMatchObject({ category: 'autopilot_unsure', reason: 'api_rejected' });
    expect(alerts(f.events)).toEqual(['rejected']);
  });

  test('skips shops on mcp duty, mode off, paused, or pending escalation', async () => {
    f = autopilotFixture();
    f.model.fallback = decided(REPLY);
    f.ap.start();
    const run = async (setup: () => void) => {
      setup();
      f.incoming('còn hàng không');
      await settle();
    };
    await run(() => f.roster.set(f.shop.id, 'mcp'));
    f.roster.set(f.shop.id, 'autopilot');
    await run(() => f.repo.update(f.shop.id, { mode: 'off' }));
    f.repo.update(f.shop.id, { mode: 'auto' });
    await run(() => f.settings.setPaused(true));
    f.settings.setPaused(false);
    await run(() => f.escalations.open({ conversationId: f.buyer('x').conversationId, category: 'returns', reason: 'r', draftText: null }));
    expect(f.model.requests).toHaveLength(0);
    f.settings.set('autopilot.enabled', '0');
    f.escalations.resolve(f.escalations.pending()[0]!.id, 'ignored');
    await run(() => {});
    expect(f.model.requests).toHaveLength(0);
  });

  test('owner instruction triggers a run whose turn contains the instruction', async () => {
    f = autopilotFixture();
    f.ap.start();
    const { conversationId } = f.buyer('ship bao nhiêu');
    const esc = f.escalations.open({ conversationId, category: 'discounts', reason: 'r', draftText: null }).escalation;
    f.model.push(decided({ ...REPLY, text: 'Dạ shop miễn phí ship cho mình ạ' }));
    f.escalations.resolve(esc.id, 'instructed', 'Miễn phí ship');
    f.bus.emit({ type: 'escalation.changed', escalationId: esc.id, conversationId, status: 'instructed' });
    await settle(0);
    expect(f.model.requests[0]!.turn).toContain('<owner_instruction>Miễn phí ship</owner_instruction>');
    expect(f.sent.at(-1)).toMatchObject({ origin: 'ai_after_instruction', text: 'Dạ shop miễn phí ship cho mình ạ' });
    expect(f.runs.recent(1)[0]!.trigger).toBe('instruction');
  });

  test('daily limit stops and alerts', async () => {
    f = autopilotFixture();
    f.settings.set('autopilot.dailyLimit', '2');
    f.model.fallback = decided(REPLY);
    f.ap.start();
    for (const c of ['c1', 'c2', 'c3']) f.incoming('còn không', c);
    await settle();
    expect(f.model.requests).toHaveLength(2);
    expect(f.settings.get('autopilot.enabled')).toBe('0');
    expect(alerts(f.events)).toEqual(['daily_limit']);
  });

  test('sweep picks up waiting conversations, skipping in-flight and cooling ones', async () => {
    f = autopilotFixture();
    let release: (o: DecideOutcome) => void = () => {};
    // "một" hangs until released; "hai" fails and cools down.
    f.model.fallback = null;
    const script = (req: { turn: string }) => (req.turn.includes('một') ? new Promise<DecideOutcome>((r) => (release = r)) : ({ kind: 'error', error: 'server' } as const));
    f.model.push(script, script);
    const a = f.buyer('một', 'c1');
    const b = f.buyer('hai', 'c2');
    f.ap.start();
    f.ap.tick();
    await vi.advanceTimersByTimeAsync(0);
    expect(f.model.requests).toHaveLength(2);
    f.model.fallback = decided(REPLY);
    f.ap.tick();
    await vi.advanceTimersByTimeAsync(0);
    expect(f.model.requests).toHaveLength(2);
    release(decided(REPLY));
    await f.ap.idle();
    expect(f.runs.recent(5).map((r) => [r.conversationId, r.outcome]).sort()).toEqual([[a.conversationId, 'sent'], [b.conversationId, 'error']].sort());
  });

  test('at most 3 runs in flight', async () => {
    f = autopilotFixture();
    const pending: ((o: DecideOutcome) => void)[] = [];
    f.model.fallback = null;
    for (let i = 0; i < 5; i++) f.model.push(() => new Promise<DecideOutcome>((r) => pending.push(r)));
    for (let i = 1; i <= 5; i++) f.buyer('hỏi', `c${i}`);
    f.ap.start();
    f.ap.tick();
    await vi.advanceTimersByTimeAsync(0);
    expect(f.ap.state().inFlight).toBe(3);
    expect(f.model.requests).toHaveLength(3);
    pending[0]!(decided(REPLY));
    await vi.advanceTimersByTimeAsync(0);
    expect(f.model.requests).toHaveLength(4);
    for (const p of pending) p(decided(REPLY));
    await vi.advanceTimersByTimeAsync(0);
    for (const p of pending) p(decided(REPLY));
    await f.ap.idle();
    expect(f.runs.recent(10)).toHaveLength(5);
  });

  test('audit and runs never contain the api key', async () => {
    const key = 'sk-ant-api03-SECRETSECRETSECRETSECRET';
    f = autopilotFixture();
    f.model.push(() => {
      throw new Error(`boom ${key}`);
    });
    f.ap.start();
    f.incoming('hi');
    await settle();
    const dump = JSON.stringify([f.db.prepare('SELECT * FROM autopilot_runs').all(), f.db.prepare('SELECT * FROM audit_log').all(), f.logs]);
    expect(f.runs.recent(1)[0]).toMatchObject({ outcome: 'error', error: 'unknown' });
    expect(dump).not.toContain(key);
  });
  test('sweep skips conversations whose reply is still waiting in the outbox', async () => {
    f = autopilotFixture();
    f.model.fallback = decided(REPLY);
    f.ap.start();
    f.incoming('size M còn không');
    await settle();
    expect(f.sent).toHaveLength(1); // queued; the shop is offline, so it isn't delivered
    for (let i = 0; i < 3; i++) {
      await vi.advanceTimersByTimeAsync(60_000);
      f.ap.tick();
      await f.ap.idle();
    }
    expect(f.model.requests).toHaveLength(1);
    f.deliverAll();
    f.incoming('à cho mình thêm màu trắng');
    await settle();
    expect(f.model.requests).toHaveLength(2);
  });

  test('sweep answers a message once in a dry run, and again when the buyer writes or the shop goes live', async () => {
    f = autopilotFixture();
    f.model.fallback = decided(REPLY);
    f.repo.update(f.shop.id, { dryRun: true });
    f.ap.start();
    const sweep = async () => {
      for (let item = f.outbox.next(f.shop.id); item; item = f.outbox.next(f.shop.id)) f.outbox.markFailed(item.id, 'dry_run');
      f.ap.tick();
      await f.ap.idle();
    };
    f.incoming('size M còn không');
    await settle();
    for (let i = 0; i < 3; i++) await sweep();
    expect(f.model.requests).toHaveLength(1);
    f.buyer('còn màu đen không');
    await sweep();
    await sweep();
    expect(f.model.requests).toHaveLength(2);
    f.repo.update(f.shop.id, { dryRun: false });
    await sweep();
    expect(f.model.requests).toHaveLength(3);
  });

  test('clearError forgets the last alert', async () => {
    f = autopilotFixture();
    f.settings.set('autopilot.dailyLimit', '1');
    f.model.fallback = decided(REPLY);
    f.ap.start();
    f.incoming('a', 'c1');
    f.incoming('b', 'c2');
    await settle();
    expect(f.ap.state().lastError).toBe('daily_limit');
    f.ap.clearError();
    expect(f.ap.state().lastError).toBeNull();
  });
});

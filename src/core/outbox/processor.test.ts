import { describe, expect, test, vi } from 'vitest';
import type { SendResult } from '../../connectors/types';
import { loadPolicy } from '../policy/config';
import { OutboxProcessor } from './processor';
import { outboxFixture } from './test-helpers';

function setup(send: (shopId: string, convId: string, text: string) => Promise<SendResult>, typingMsPerChar?: number, dryRun: boolean | (() => boolean) = false, chatHeld?: () => boolean) {
  const f = outboxFixture();
  const sleeps: number[] = [];
  let onSleep: () => void = () => {};
  const processor = new OutboxProcessor({
    outbox: f.outbox,
    inbox: f.inbox,
    send,
    policyFor: () => loadPolicy().platforms.fake,
    sleep: async (ms) => {
      sleeps.push(ms);
      onSleep();
    },
    random: () => 0.5,
    typingMsPerChar,
    chatHeld,
    dryRun: () => (typeof dryRun === 'function' ? dryRun() : dryRun),
  });
  const enqueue = (text: string) => f.outbox.enqueue({ conversationId: f.conversationId, text, origin: 'human_app', basedOnMessageId: f.inbox.stats(f.conversationId).latestMessageId });
  return { ...f, processor, sleeps, enqueue, setOnSleep: (fn: () => void) => (onSleep = fn) };
}

describe('OutboxProcessor', () => {
  test('sends once with pacing inside the gap + typing window, then marks sent', async () => {
    const send = vi.fn(async () => ({ ok: true as const, platformMessageId: 'sent-1' }));
    const s = setup(send);
    s.enqueue('Dạ còn ạ');
    await s.processor.kick(s.shop.id);
    expect(send).toHaveBeenCalledOnce();
    expect(send).toHaveBeenCalledWith(s.shop.id, 'c1', 'Dạ còn ạ');
    const typing = 40 * 'Dạ còn ạ'.length;
    expect(s.sleeps[0]).toBeGreaterThanOrEqual(3000 + typing);
    expect(s.sleeps[0]).toBeLessThanOrEqual(8000 + typing);
    expect(s.db.prepare('SELECT status, platform_message_id FROM outbox').get()).toEqual({ status: 'sent', platform_message_id: 'sent-1' });
    expect(s.events.some((e) => e.type === 'outbox.sent')).toBe(true);
  });

  test('typing delay can be turned off (fast pacing for e2e)', async () => {
    const s = setup(async () => ({ ok: true, platformMessageId: 'p' }), 0);
    s.enqueue('Dạ còn ạ');
    await s.processor.kick(s.shop.id);
    expect(s.sleeps[0]).toBe(5500);
  });

  test('retries a failing send and succeeds on the 3rd attempt', async () => {
    const send = vi
      .fn<(a: string, b: string, c: string) => Promise<SendResult>>()
      .mockResolvedValueOnce({ ok: false, error: 'x' })
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce({ ok: true, platformMessageId: 'p' });
    const s = setup(send);
    s.enqueue('Dạ ạ');
    await s.processor.kick(s.shop.id);
    expect(send).toHaveBeenCalledTimes(3);
    expect(s.db.prepare('SELECT status, attempts FROM outbox').get()).toEqual({ status: 'sent', attempts: 3 });
  });

  test('gives up after 3 attempts, marks failed and never sent', async () => {
    const send = vi.fn(async (): Promise<SendResult> => ({ ok: false, error: 'down' }));
    const s = setup(send);
    s.enqueue('Dạ ạ');
    await s.processor.kick(s.shop.id);
    expect(send).toHaveBeenCalledTimes(3);
    expect(s.db.prepare('SELECT status FROM outbox').get()).toEqual({ status: 'failed' });
    expect(s.events.some((e) => e.type === 'outbox.failed')).toBe(true);
    expect(s.events.some((e) => e.type === 'outbox.sent')).toBe(false);
  });

  test('a locked conversation fails at once with that cause, without retrying', async () => {
    const send = vi.fn(async (): Promise<SendResult> => ({ ok: false, error: 'conversation_locked' }));
    const s = setup(send);
    s.enqueue('Dạ ạ');
    await s.processor.kick(s.shop.id);
    expect(send).toHaveBeenCalledOnce();
    expect(s.db.prepare('SELECT status, error FROM outbox').get()).toEqual({ status: 'failed', error: 'conversation_locked' });
    expect(s.events).toContainEqual(expect.objectContaining({ type: 'outbox.failed', reason: 'conversation_locked' }));
  });

  test.each(['verification_required', 'chat_not_found', 'wrong_chat', 'text_mismatch', 'layout_changed', 'logged_out'])(
    'a chat-box refusal (%s) fails at once with that cause, without retrying',
    async (error) => {
      const send = vi.fn(async (): Promise<SendResult> => ({ ok: false, error }));
      const s = setup(send);
      s.enqueue('Dạ ạ');
      await s.processor.kick(s.shop.id);
      expect(send).toHaveBeenCalledOnce();
      expect(s.db.prepare('SELECT status, error FROM outbox').get()).toEqual({ status: 'failed', error });
    },
  );

  test('a shop in Chạy thử never reaches the connector: the reply is recorded as dry_run after pacing', async () => {
    const send = vi.fn(async (): Promise<SendResult> => ({ ok: true, platformMessageId: 'p' }));
    const s = setup(send, undefined, true);
    s.enqueue('Dạ còn ạ');
    await s.processor.kick(s.shop.id);
    expect(send).not.toHaveBeenCalled();
    expect(s.sleeps).toHaveLength(1);
    expect(s.db.prepare('SELECT status, error FROM outbox').get()).toEqual({ status: 'failed', error: 'dry_run' });
    expect(s.events).toContainEqual(expect.objectContaining({ type: 'outbox.failed', reason: 'dry_run', origin: 'human_app' }));
  });

  test('a shop moved to Chạy thử between two tries is not sent to again', async () => {
    let dryRun = false;
    const send = vi.fn(async (): Promise<SendResult> => {
      dryRun = true;
      return { ok: false, error: 'busy' };
    });
    const s = setup(send, undefined, () => dryRun);
    s.enqueue('Dạ còn ạ');
    await s.processor.kick(s.shop.id);
    expect(send).toHaveBeenCalledOnce();
    expect(s.db.prepare('SELECT status, error FROM outbox').get()).toEqual({ status: 'failed', error: 'dry_run' });
  });

  test('a stale reply in Chạy thử still fails as stale, like a live one', async () => {
    const send = vi.fn(async (): Promise<SendResult> => ({ ok: true, platformMessageId: 'p' }));
    const s = setup(send, undefined, true);
    s.db.prepare('UPDATE outbox SET based_on_message_id = NULL').run();
    s.enqueue('Dạ');
    s.db.prepare("UPDATE outbox SET based_on_message_id = 'old'").run();
    await s.processor.kick(s.shop.id);
    expect(send).not.toHaveBeenCalled();
    expect(s.db.prepare('SELECT error FROM outbox').get()).toEqual({ error: 'stale' });
  });

  test('an unconfirmed send (it may have reached the buyer) fails at once and is never retried', async () => {
    const send = vi.fn(async (): Promise<SendResult> => ({ ok: false, error: 'unconfirmed' }));
    const s = setup(send);
    s.enqueue('Dạ ạ');
    await s.processor.kick(s.shop.id);
    expect(send).toHaveBeenCalledOnce();
    expect(s.db.prepare('SELECT status, error FROM outbox').get()).toEqual({ status: 'failed', error: 'unconfirmed' });
  });

  test('a dry-run send (shadow week) is recorded at once as dry_run, without retrying', async () => {
    const send = vi.fn(async (): Promise<SendResult> => ({ ok: false, error: 'dry_run' }));
    const s = setup(send);
    s.enqueue('Dạ ạ');
    await s.processor.kick(s.shop.id);
    expect(send).toHaveBeenCalledOnce();
    expect(s.db.prepare('SELECT status, error FROM outbox').get()).toEqual({ status: 'failed', error: 'dry_run' });
  });

  test('a buyer message arriving during pacing makes the item stale and nothing is sent', async () => {
    const send = vi.fn(async () => ({ ok: true as const, platformMessageId: 'p' }));
    const s = setup(send);
    s.enqueue('Dạ còn ạ');
    s.setOnSleep(() => {
      s.inbox.ingestMessage(s.shop.id, s.message({ text: 'à thôi shop ơi' }));
    });
    await s.processor.kick(s.shop.id);
    expect(send).not.toHaveBeenCalled();
    expect(s.db.prepare('SELECT status, error FROM outbox').get()).toEqual({ status: 'failed', error: 'stale' });
  });

  test('concurrent kicks send every item exactly once, in order', async () => {
    const sent: string[] = [];
    const s = setup(async (_a, _b, text) => {
      sent.push(text);
      return { ok: true, platformMessageId: `p-${text}` };
    });
    s.enqueue('một');
    s.enqueue('hai');
    await Promise.all([s.processor.kick(s.shop.id), s.processor.kick(s.shop.id)]);
    expect(sent).toEqual(['một', 'hai']);
  });

  test('hold lets the reply on its way finish and leaves the next one queued', async () => {
    let finish: (r: SendResult) => void = () => {};
    const send = vi.fn(() => new Promise<SendResult>((r) => (finish = r)));
    const s = setup(send, 0);
    s.enqueue('Dạ một ạ');
    s.enqueue('Dạ hai ạ');
    const drained = s.processor.kick(s.shop.id);
    await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());

    let held = false;
    const hold = s.processor.hold().then(() => (held = true));
    await new Promise((r) => setTimeout(r, 5));
    expect(held).toBe(false);
    finish({ ok: true, platformMessageId: 'p1' });
    await hold;
    await drained;
    const statuses = () => s.db.prepare('SELECT status FROM outbox ORDER BY rowid').all().map((r) => (r as { status: string }).status);
    expect(statuses()).toEqual(['sent', 'queued']);

    s.processor.release();
    const again = s.processor.kick(s.shop.id);
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    finish({ ok: true, platformMessageId: 'p2' });
    await again;
    expect(statuses()).toEqual(['sent', 'sent']);
  });

  test('hold during the typing delay keeps the reply queued, not failed', async () => {
    const send = vi.fn(async (): Promise<SendResult> => ({ ok: true, platformMessageId: 'p' }));
    const s = setup(send);
    s.setOnSleep(() => void s.processor.hold());
    s.enqueue('Dạ ạ');
    await s.processor.kick(s.shop.id);
    expect(send).not.toHaveBeenCalled();
    expect(s.db.prepare('SELECT status FROM outbox').get()).toEqual({ status: 'queued' });
  });

  test('hold waits for the retries of a reply that already started', async () => {
    const send = vi.fn(async (): Promise<SendResult> => ({ ok: false, error: 'down' }));
    const s = setup(send);
    s.enqueue('Dạ ạ');
    let hold: Promise<void> | null = null;
    let sleeps = 0;
    s.setOnSleep(() => {
      if (++sleeps === 2) hold = s.processor.hold();
    });
    await s.processor.kick(s.shop.id);
    await hold;
    expect(send).toHaveBeenCalledTimes(3);
    expect(s.db.prepare('SELECT status FROM outbox').get()).toEqual({ status: 'failed' });
  });

  describe('a person answers before Claude\'s reply leaves (R2)', () => {
    type Setup = ReturnType<typeof setup>;
    const claude = (s: Setup, text: string) =>
      s.outbox.enqueue({ conversationId: s.conversationId, text, origin: 'ai_auto', splitLines: true, basedOnMessageId: s.inbox.stats(s.conversationId).latestMessageId });
    const personOnPlatform = (s: Setup) => void s.inbox.ingestMessage(s.shop.id, s.message({ sender: 'seller_human', text: 'còn em nhé' }));
    const statuses = (s: Setup) => s.db.prepare('SELECT status FROM outbox ORDER BY rowid').all().map((r) => (r as { status: string }).status);

    test('during the typing delay: dropped, not failed', async () => {
      const send = vi.fn(async (): Promise<SendResult> => ({ ok: true, platformMessageId: 'p' }));
      const s = setup(send);
      claude(s, 'Dạ còn ạ');
      s.setOnSleep(() => personOnPlatform(s));
      await s.processor.kick(s.shop.id);
      expect(send).not.toHaveBeenCalled();
      expect(statuses(s)).toEqual(['superseded']);
      expect(s.events.map((e) => e.type)).not.toContain('outbox.failed');
    });

    test('while ShopDesk was closed: the reply left in the queue is dropped', async () => {
      const send = vi.fn(async (): Promise<SendResult> => ({ ok: true, platformMessageId: 'p' }));
      const s = setup(send);
      claude(s, 'Dạ còn ạ');
      personOnPlatform(s);
      await s.processor.kick(s.shop.id);
      expect(send).not.toHaveBeenCalled();
      expect(statuses(s)).toEqual(['superseded']);
    });

    test('between two tries: no second try', async () => {
      const send = vi.fn(async (): Promise<SendResult> => ({ ok: false, error: 'down' }));
      const s = setup(send);
      claude(s, 'Dạ còn ạ');
      let sleeps = 0;
      s.setOnSleep(() => {
        if (++sleeps === 2) personOnPlatform(s);
      });
      await s.processor.kick(s.shop.id);
      expect(send).toHaveBeenCalledOnce();
      expect(statuses(s)).toEqual(['superseded']);
    });

    test.each([
      ['with real ids', (id: string) => id],
      ["with ShopManager's made-up ids", (id: string) => `sm-send:${id}`],
    ])("the lines of Claude's own reply don't stop each other, %s", async (_name, returned) => {
      const sent: string[] = [];
      const s: Setup = setup(async (_shop, _conv, text) => {
        sent.push(text);
        const m = s.message({ sender: 'seller_human', text });
        s.inbox.ingestMessage(s.shop.id, m);
        return { ok: true, platformMessageId: returned(m.platformMessageId) };
      });
      claude(s, 'Dạ còn ạ\nMình lấy màu nào ạ\nShop gửi liền ạ');
      await s.processor.kick(s.shop.id);
      expect(sent).toEqual(['Dạ còn ạ', 'Mình lấy màu nào ạ', 'Shop gửi liền ạ']);
    });

    test('a person starts typing between two tries: no second try', async () => {
      const send = vi.fn(async (): Promise<SendResult> => ({ ok: false, error: 'down' }));
      const s = setup(send, undefined, false, () => true);
      claude(s, 'Dạ còn ạ');
      await s.processor.kick(s.shop.id);
      expect(send).toHaveBeenCalledOnce();
      expect(statuses(s)).toEqual(['superseded']);
    });

    test("a person's own messages are never dropped this way", async () => {
      const send = vi.fn(async (): Promise<SendResult> => ({ ok: true, platformMessageId: 'p' }));
      const s = setup(send);
      s.enqueue('còn em');
      s.setOnSleep(() => personOnPlatform(s));
      await s.processor.kick(s.shop.id);
      expect(send).toHaveBeenCalledOnce();
    });
  });
});

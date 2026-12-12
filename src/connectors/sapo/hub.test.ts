import { describe, expect, test, vi } from 'vitest';
import inbox from '../../../test/fixtures/sapo/new_update_inbox_msg.json';
import sent from '../../../test/fixtures/sapo/post_inbox_msg.json';
import { SapoHub, type SapoPageSink } from './hub';

const frame = (payload: unknown) => `42${JSON.stringify(['social_notification', JSON.stringify(payload)])}`;
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

function setup(opts: { dryRun?: boolean; allowPages?: string[] } = {}) {
  const sinks = new Map<string, SapoPageSink & { events: unknown[] }>();
  const discovered: unknown[] = [];
  const errors: string[] = [];
  const dryRuns: unknown[] = [];
  const hub = new SapoHub({
    dryRun: opts.dryRun ?? false,
    allowPages: opts.allowPages,
    onPage: (page) => {
      discovered.push(page);
      const sink = { events: [] as unknown[], onEvent: (e: unknown) => sink.events.push(e) };
      sinks.set(page.pageId, sink);
      hub.register(page.pageId, sink);
    },
    onError: (msg) => errors.push(msg),
    onDryRun: (cmd) => dryRuns.push(cmd),
    sendTimeoutMs: 1000,
  });
  return { hub, sinks, discovered, errors, dryRuns };
}

describe('SapoHub', () => {
  test('frames create a page once and route its messages', () => {
    const { hub, sinks, discovered } = setup();
    hub.ingestFrames([frame(inbox), frame(inbox)]);
    expect(discovered).toEqual([{ pageId: 'page_test_shopee', platform: 'shopee', name: 'Shop Test Shopee' }]);
    expect(sinks.get('page_test_shopee')?.events).toHaveLength(2);
    expect(sinks.get('page_test_shopee')?.events[0]).toMatchObject({ type: 'inbox', conversation: { platformConversationId: 'conv_test_1' } });
  });

  test('messages for a page discovered before its connector attached are delivered on register', () => {
    const later: unknown[] = [];
    const hub = new SapoHub({ dryRun: false, onPage: () => {}, onError: () => {} });
    hub.ingestFrames([frame(inbox), frame(inbox)]);
    hub.register('page_test_shopee', { onEvent: (e) => later.push(e) });
    expect(later).toHaveLength(2);
  });

  test('channels outside ShopDesk (Zalo, Facebook) are ignored', () => {
    const { hub, discovered } = setup();
    const z = clone(inbox);
    z.conversation.channel_type = 'ZALO_PS';
    hub.ingestFrames([frame(z)]);
    expect(discovered).toEqual([]);
  });

  test('allowPages filters other pages', () => {
    const { hub, discovered } = setup({ allowPages: ['someone_else'] });
    hub.ingestFrames([frame(inbox)]);
    expect(discovered).toEqual([]);
  });

  test('a malformed frame is reported, the rest still flow', () => {
    const { hub, sinks, errors } = setup();
    const bad = clone(inbox) as Record<string, unknown>;
    delete bad.messages;
    hub.ingestFrames([frame(bad), frame(inbox)]);
    expect(errors).toHaveLength(1);
    expect(sinks.get('page_test_shopee')?.events).toHaveLength(1);
  });

  test('dry run never queues a command', async () => {
    const { hub, dryRuns } = setup({ dryRun: true });
    await expect(hub.requestSend({ pageId: 'p', conversationId: 'c', text: 'Dạ' })).resolves.toEqual({ ok: false, error: 'dry_run' });
    expect(hub.takeCommands()).toEqual([]);
    expect(dryRuns).toEqual([{ pageId: 'p', conversationId: 'c', text: 'Dạ' }]);
  });

  test('a send resolves on the extension result', async () => {
    const { hub } = setup();
    const p = hub.requestSend({ pageId: 'page_test_shopee', conversationId: 'conv_test_1', text: 'Dạ' });
    const [cmd] = hub.takeCommands();
    expect(cmd).toMatchObject({ pageId: 'page_test_shopee', conversationId: 'conv_test_1', text: 'Dạ' });
    hub.result({ id: cmd!.id, ok: true, platformMessageId: 'm9' });
    await expect(p).resolves.toEqual({ ok: true, platformMessageId: 'm9' });
  });

  test('bridge error fails send', async () => {
    const { hub } = setup();
    const p = hub.requestSend({ pageId: 'p', conversationId: 'c', text: 'Dạ' });
    const [cmd] = hub.takeCommands();
    hub.result({ id: cmd!.id, ok: false, error: 'selector_missing:composer' });
    await expect(p).resolves.toEqual({ ok: false, error: 'selector_missing:composer' });
  });

  test('the post_inbox_msg echo confirms a send the extension has not reported yet', async () => {
    const { hub } = setup();
    const p = hub.requestSend({ pageId: 'page_test_shopee', conversationId: 'conv_test_1', text: sent.message });
    hub.takeCommands();
    hub.ingestFrames([frame(sent)]);
    await expect(p).resolves.toEqual({ ok: true, platformMessageId: 'msg_test_2' });
  });

  test('a send nobody answers times out', async () => {
    vi.useFakeTimers();
    const { hub } = setup();
    const p = hub.requestSend({ pageId: 'p', conversationId: 'c', text: 'Dạ' });
    await vi.advanceTimersByTimeAsync(1001);
    await expect(p).resolves.toEqual({ ok: false, error: 'timeout' });
    expect(hub.takeCommands()).toEqual([]);
    vi.useRealTimers();
  });

  test('waitForCommands resolves when a command is queued', async () => {
    const { hub } = setup();
    const waiting = hub.waitForCommands(5000);
    void hub.requestSend({ pageId: 'p', conversationId: 'c', text: 'Dạ' });
    expect(await waiting).toHaveLength(1);
  });
});

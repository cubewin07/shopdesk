import { describe, expect, test } from 'vitest';
import inbox from '../../../test/fixtures/sapo/new_update_inbox_msg.json';
import type { ConnectorEvent, PageHandle } from '../types';
import { NotImplementedError } from '../registry';
import { SapoHub } from './hub';
import { SapoConnector } from './sapo-connector';

const frame = (payload: unknown) => `42${JSON.stringify(['social_notification', JSON.stringify(payload)])}`;
const noWorker = {} as PageHandle;

async function setup(dryRun = false) {
  const hub = new SapoHub({ dryRun, onPage: () => {}, onError: () => {} });
  const connector = new SapoConnector(hub, { platform: 'shopee', sapoPageId: 'page_test_shopee' });
  const events: ConnectorEvent[] = [];
  await connector.attach({ shopId: 's1', worker: noWorker, emit: (e) => events.push(e) });
  return { hub, connector, events };
}

describe('SapoConnector', () => {
  test('a live frame becomes conversation.updated then message.received', async () => {
    const { hub, events } = await setup();
    hub.ingestFrames([frame(inbox)]);
    expect(events.map((e) => e.type)).toEqual(['conversation.updated', 'message.received']);
    expect(events[1]).toMatchObject({ message: { text: 'phí ship bao nhiêu vậy shop', sender: 'buyer' } });
  });

  test('remembers what it has seen for backfill after a restart of the host', async () => {
    const { hub, connector } = await setup();
    hub.ingestFrames([frame(inbox)]);
    expect(await connector.listConversations({})).toHaveLength(1);
    expect(await connector.getMessages('conv_test_1')).toHaveLength(1);
  });

  test('sendText asks the hub for its page and conversation', async () => {
    const { hub, connector } = await setup();
    const p = connector.sendText('conv_test_1', 'Dạ');
    const [cmd] = hub.takeCommands();
    expect(cmd).toMatchObject({ pageId: 'page_test_shopee', conversationId: 'conv_test_1', text: 'Dạ' });
    hub.result({ id: cmd!.id, ok: true, platformMessageId: 'm1' });
    await expect(p).resolves.toEqual({ ok: true, platformMessageId: 'm1' });
  });

  test('dry run sends nothing', async () => {
    const { hub, connector } = await setup(true);
    await expect(connector.sendText('conv_test_1', 'Dạ')).resolves.toEqual({ ok: false, error: 'dry_run' });
    expect(hub.takeCommands()).toEqual([]);
  });

  test('orders and products are not available through Sapo yet', async () => {
    const { connector } = await setup();
    await expect(connector.listOrders({})).rejects.toBeInstanceOf(NotImplementedError);
    await expect(connector.listProducts({})).rejects.toBeInstanceOf(NotImplementedError);
  });

  test('detach stops events', async () => {
    const { hub, connector, events } = await setup();
    await connector.detach();
    hub.ingestFrames([frame(inbox)]);
    expect(events).toEqual([]);
  });
});

import { describe, expect, test } from 'vitest';
import inbox from '../../../test/fixtures/sapo/new_update_inbox_msg.json';
import type { Detection } from './detection';
import { SapoHub } from './hub';

const frame = (payload: unknown) => `42${JSON.stringify(['social_notification', JSON.stringify(payload)])}`;
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

function withConv(patch: Record<string, unknown>, msgPatch: Record<string, unknown> = {}) {
  const p = clone(inbox) as typeof inbox & { conversation: Record<string, unknown>; messages: Record<string, unknown>[] };
  Object.assign(p.conversation, { channel_conversation_id: 'pconv_1' }, patch);
  Object.assign(p.messages[0]!, msgPatch);
  return p;
}

function setup() {
  const detections: Detection[] = [];
  const pages: unknown[] = [];
  const hub = new SapoHub({ dryRun: false, onPage: (p) => pages.push(p), onError: () => {}, detectOnly: (d) => detections.push(d) });
  return { hub, detections, pages };
}

describe('Sapo detect-only mode', () => {
  test('detect-only hub calls detectOnly for a SHOPEE buyer frame and never onPage', () => {
    const { hub, detections, pages } = setup();
    hub.ingestFrames([frame(withConv({ channel_type: 'SHOPEE' }))]);
    expect(pages).toEqual([]);
    expect(detections).toEqual([{ platform: 'shopee', channelPageId: 'shop_channel_1', channelConversationId: 'pconv_1', messageId: 'msg_test_1', at: expect.any(String) }]);
  });

  test('ZALO_PS frames are dropped', () => {
    const { hub, detections, pages } = setup();
    hub.ingestFrames([frame(withConv({ channel_type: 'ZALO_PS' }))]);
    expect(detections).toEqual([]);
    expect(pages).toEqual([]);
  });

  test('shop and system frames produce no detection', () => {
    const { hub, detections } = setup();
    hub.ingestFrames([frame(withConv({ channel_type: 'TIKTOK_SHOP' }, { facebook_sender_id: 'shop_channel_1', type: 'notification' }))]);
    expect(detections).toEqual([]);
  });

  test('TIKTOK_SHOP maps to platform tiktok with channelConversationId', () => {
    const { hub, detections } = setup();
    hub.ingestFrames([frame(withConv({ channel_type: 'TIKTOK_SHOP', channel_conversation_id: '7715' }))]);
    expect(detections).toMatchObject([{ platform: 'tiktok', channelConversationId: '7715' }]);
  });

  test('a frame without channel_conversation_id produces no detection', () => {
    const { hub, detections } = setup();
    hub.ingestFrames([frame(withConv({ channel_type: 'SHOPEE', channel_conversation_id: null }))]);
    expect(detections).toEqual([]);
  });

  test('requestSend in detect-only returns sapo_detect_only', async () => {
    const { hub } = setup();
    await expect(hub.requestSend({ pageId: 'p', conversationId: 'c', text: 'x' })).resolves.toEqual({ ok: false, error: 'sapo_detect_only' });
    expect(hub.takeCommands()).toEqual([]);
  });
});

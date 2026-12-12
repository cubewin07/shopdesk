import { describe, expect, test } from 'vitest';
import inbox from '../../../test/fixtures/sapo/new_update_inbox_msg.json';
import sent from '../../../test/fixtures/sapo/post_inbox_msg.json';
import { parseSapoFrame, SapoPayloadError } from './parse';

/** A Socket.IO text frame as the browser receives it. */
const frame = (payload: unknown, event = 'social_notification') => `42${JSON.stringify([event, JSON.stringify(payload)])}`;
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

describe('parseSapoFrame', () => {
  test('buyer text message becomes message.received', () => {
    const [e] = parseSapoFrame(frame(inbox));
    expect(e).toMatchObject({
      type: 'inbox',
      pageId: 'page_test_shopee',
      pageName: 'Shop Test Shopee',
      platform: 'shopee',
      conversation: { platformConversationId: 'conv_test_1', buyerId: 'buyer_test_1', buyerName: 'Khách Test', lastMessageFrom: 'buyer', unreadCount: 1 },
      messages: [{ platformMessageId: 'msg_test_1', platformConversationId: 'conv_test_1', sender: 'buyer', kind: 'text', text: 'phí ship bao nhiêu vậy shop', sentAt: new Date(1797051854000).toISOString() }],
    });
  });

  test('shop message becomes message.sent', () => {
    const p = clone(inbox);
    p.messages[0]!.facebook_sender_id = 'shop_channel_1';
    const [e] = parseSapoFrame(frame(p));
    expect(e).toMatchObject({ type: 'inbox', conversation: { lastMessageFrom: 'seller_human' }, messages: [{ sender: 'seller_human' }] });
  });

  test('send echo becomes a sent result', () => {
    expect(parseSapoFrame(frame(sent))).toEqual([{ type: 'sent', pageId: 'page_test_shopee', conversationId: 'conv_test_1', tempId: 'tmp_1', platformMessageId: 'msg_test_2', text: 'Dạ phí ship được sàn tính tự động ạ', ok: true, error: null }]);
  });

  test('non-social_notification frames are ignored', () => {
    for (const f of ['2', '3', '40', '0{"sid":"x"}', frame({ any: 1 }, 'notification_typing'), frame('Welcome'), frame({ type: 'update_order' })]) expect(parseSapoFrame(f)).toEqual([]);
  });

  test.each([
    ['tiktok_shop', 'tiktok'],
    ['tiktokshop', 'tiktok'],
    ['tiktok', 'tiktok'],
    ['lazada', 'lazada'],
    ['SHOPEE', 'shopee'],
    ['TIKTOK_SHOP', 'tiktok'],
    ['ZALO_PS', null],
    ['zalo', null],
    ['facebook', null],
  ])('channel_type %s maps to %s', (channel, platform) => {
    const p = clone(inbox);
    p.conversation.channel_type = channel;
    expect(parseSapoFrame(frame(p))[0]).toMatchObject({ platform, channelType: channel });
  });

  test('malformed payload throws SapoPayloadError', () => {
    const p = clone(inbox) as Record<string, unknown>;
    delete p.conversation;
    expect(() => parseSapoFrame(frame(p))).toThrow(SapoPayloadError);
    expect(() => parseSapoFrame('42["social_notification","{not json"]')).toThrow(SapoPayloadError);
  });

  test('non-text messages keep their kind and no text', () => {
    const p = clone(inbox);
    p.messages[0]!.type = 'image';
    p.messages[0]!.content = '';
    expect(parseSapoFrame(frame(p))[0]).toMatchObject({ messages: [{ kind: 'image', text: null }] });
  });
});

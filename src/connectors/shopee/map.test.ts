import { describe, expect, test } from 'vitest';
import notification from '../../../test/fixtures/shopee/push-notification-mark-as-replied.json';
import product from '../../../test/fixtures/shopee/push-message-product.json';
import sticker from '../../../test/fixtures/shopee/push-message-sticker.json';
import text from '../../../test/fixtures/shopee/push-message-text.json';
import { decodePush } from './map';

type Frame = { payload: { message_content: string } & Record<string, unknown> };
const withContent = (f: Frame, patch: (c: Record<string, unknown>) => void) => {
  const c = JSON.parse(f.payload.message_content) as Record<string, unknown>;
  patch(c);
  return { ...f.payload, message_content: JSON.stringify(c) };
};

describe('Shopee push frames', () => {
  test('a buyer text becomes a buyer message and its conversation', () => {
    const r = decodePush(text.payload);
    expect(r).toEqual({
      kind: 'message',
      message: {
        platformMessageId: '90000000000000001',
        platformConversationId: '3000000000000001',
        sender: 'buyer',
        kind: 'text',
        text: 'Shop ơi chảo inox 3 lớp 26cm còn hàng không ạ?',
        payload: undefined,
        sentAt: '2026-12-21T07:09:50.000Z',
      },
      conversation: {
        platformConversationId: '3000000000000001',
        buyerId: '2000001',
        buyerName: 'khach_test_01',
        lastMessageAt: '2026-12-21T07:09:50.000Z',
        lastMessageFrom: 'buyer',
        unreadCount: 1,
      },
    });
  });

  test('a product card keeps the product name as text and the card as payload', () => {
    const r = decodePush(product.payload);
    expect(r.kind === 'message' && r.message).toMatchObject({ kind: 'product_card', text: 'Chảo chống dính inox 304 3 lớp 28cm' });
    expect(r.kind === 'message' && r.message.payload).toMatchObject({ product_id: 4000001 });
  });

  test('a sticker has no text', () => {
    const r = decodePush(sticker.payload);
    expect(r.kind === 'message' && r.message).toMatchObject({ kind: 'sticker', text: null });
  });

  test('a message the shop sent is seller_human, and the buyer is the other side', () => {
    const r = decodePush(withContent(text as Frame, (c) => Object.assign(c, { send_by_yourself: true, from_id: 2000002, to_id: 2000001, from_user_name: 'shop_test', to_user_name: 'khach_test_01' })));
    expect(r.kind === 'message' && r.message.sender).toBe('seller_human');
    expect(r.kind === 'message' && r.conversation).toMatchObject({ buyerId: '2000001', buyerName: 'khach_test_01', lastMessageFrom: 'seller_human', unreadCount: 0 });
  });

  test("Shopee's chatbot replies are platform_bot", () => {
    const r = decodePush(withContent(text as Frame, (c) => Object.assign(c, { send_by_yourself: true, chat_bot_info: { triggerd_by_server: true } })));
    expect(r.kind === 'message' && r.message.sender).toBe('platform_bot');
  });

  test('a buyer writing during a chatbot session is still the buyer', () => {
    const r = decodePush(withContent(text as Frame, (c) => Object.assign(c, { is_chatbot_session: true })));
    expect(r.kind === 'message' && r.message.sender).toBe('buyer');
  });

  test('an unknown message type is kept as other with its raw content', () => {
    const r = decodePush(withContent(text as Frame, (c) => Object.assign(c, { type: 'voice_note', content: { url: 'x' } })));
    expect(r.kind === 'message' && r.message).toMatchObject({ kind: 'other', text: null, payload: { url: 'x' } });
  });

  test('a message missing its id is a mismatch, never a guess', () => {
    const r = decodePush(withContent(text as Frame, (c) => delete c.id));
    expect(r.kind).toBe('mismatch');
  });

  test('content that is not JSON is a mismatch', () => {
    expect(decodePush({ ...text.payload, message_content: '{oops' }).kind).toBe('mismatch');
  });

  test('notifications are recognised and carry no message', () => {
    expect(decodePush(notification.payload)).toEqual({ kind: 'notification', type: 'mark_as_replied', conversationId: '3000000000000001' });
  });

  test('other socket events are ignored', () => {
    expect(decodePush({ worker_event: 'connect' }).kind).toBe('ignored');
  });
});

import { describe, expect, test } from 'vitest';
import history from '../../../test/fixtures/shopee/history.json';
import list from '../../../test/fixtures/shopee/conversation-list.json';
import { mapConversationList, mapHistory } from './history';

describe('mapConversationList', () => {
  test("maps the shop's own conversations, newest message time and who wrote last", () => {
    const r = mapConversationList(list.body, '1000001');
    expect(r).toEqual({
      ok: true,
      conversations: [
        { platformConversationId: '3000000000000001', buyerId: '2000001', buyerName: 'khach_test_01', lastMessageAt: '2026-12-21T08:01:00.000Z', lastMessageFrom: 'buyer', unreadCount: 2, counterpart: 'buyer' },
        { platformConversationId: '3000000000000002', buyerId: '2000003', buyerName: 'khach_test_02', lastMessageAt: '2026-12-21T05:21:40.000Z', lastMessageFrom: 'seller_human', unreadCount: 0, counterpart: 'buyer' },
        { platformConversationId: '3000000000000003', buyerId: '2000004', buyerName: 'thuong_hieu_khac', lastMessageAt: '2026-12-21T02:26:40.000Z', lastMessageFrom: 'buyer', unreadCount: 1, counterpart: 'non_buyer' },
      ],
    });
  });

  test('roles we have not seen leave the counterpart unset (the store keeps treating it as a buyer)', () => {
    const odd = [{ ...list.body[0], user_role: 2, opposite_user_role: 7 }, { ...list.body[0], id: '3000000000000004', user_role: undefined, opposite_user_role: undefined }];
    const r = mapConversationList(odd, '1000001');
    expect(r.ok && r.conversations.map((c) => c.counterpart)).toEqual([undefined, undefined]);
  });

  test('an empty list is fine', () => {
    expect(mapConversationList([], '1000001')).toEqual({ ok: true, conversations: [] });
  });

  test.each([
    ['not an array', { error: 'x' }],
    ['a conversation without a buyer', [{ ...list.body[0], to_id: undefined }]],
    ['a time that is not nanoseconds', [{ ...list.body[0], last_message_time_nano: '2026-12-21' }]],
  ])('%s is a mismatch, never a guess', (_why, json) => {
    expect(mapConversationList(json, '1000001').ok).toBe(false);
  });
});

describe('mapHistory', () => {
  test("labels buyer, shop and Shopee's bot by Shopee's own rule, oldest first", () => {
    const r = mapHistory(history.body, '3000000000000001', '1000001');
    if (!r.ok) throw new Error(r.error);
    expect(r.messages.map((m) => [m.platformMessageId, m.sender, m.kind, m.text])).toEqual([
      ['90000000000000001', 'buyer', 'product_card', 'Nồi inox 3 đáy 24cm'],
      ['90000000000000002', 'platform_bot', 'text', 'Shop đang nghỉ Tết, sẽ trả lời bạn sớm ạ'],
      ['90000000000000003', 'buyer', 'text', 'Shop ơi nồi 24cm còn không ạ?'],
      ['90000000000000004', 'seller_human', 'text', 'Dạ nồi 24cm shop còn hàng ạ'],
    ]);
    expect(r.messages[0]).toMatchObject({ platformConversationId: '3000000000000001', sentAt: '2026-12-21T08:00:00.000Z', payload: { item_id: 111 } });
    expect(r.messages[2]!.payload).toBeUndefined();
  });

  test("a message's own shop_id is not what decides: the conversation's shop is (Shopee's rule)", () => {
    const other = history.body.map((m) => ({ ...m, shop_id: 1000777 }));
    const r = mapHistory(other, '3000000000000001', '1000001');
    if (!r.ok) throw new Error(r.error);
    expect(r.messages.map((m) => m.sender)).toEqual(['buyer', 'platform_bot', 'buyer', 'seller_human']);
  });

  test('a chat between two other shops counts the other shop as the counterpart', () => {
    const shopToShop = [{ ...history.body[1], from_shop_id: 1000555, to_shop_id: 1000001 }, { ...history.body[0], from_shop_id: 1000001, to_shop_id: 1000555 }];
    const r = mapHistory(shopToShop, '3000000000000001', '1000001');
    if (!r.ok) throw new Error(r.error);
    expect(r.messages.map((m) => m.sender)).toEqual(['buyer', 'seller_human']);
  });

  test('a message from another conversation, or where neither side is our shop, is a mismatch', () => {
    expect(mapHistory(history.body, '3000000000000999', '1000001').ok).toBe(false);
    const neither = mapHistory(history.body, '3000000000000001', '1000002');
    expect(neither.ok).toBe(false);
    if (!neither.ok) expect(neither.shape).toEqual({ messages: 4, conversation_matches: 4, to_shop_is_ours: 0, from_shop_is_ours: 0, to_shop_zero: 2, from_shop_zero: 2 });
  });

  test.each([
    ['not an array', null],
    ['a message without to_shop_id', [{ ...history.body[0], to_shop_id: undefined }]],
    ['a message without a time', [{ ...history.body[0], created_timestamp: 'soon' }]],
  ])('%s is a mismatch, never a guess', (_why, json) => {
    expect(mapHistory(json, '3000000000000001', '1000001').ok).toBe(false);
  });
});

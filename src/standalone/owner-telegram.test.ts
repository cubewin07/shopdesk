import { describe, expect, test, vi } from 'vitest';
import { CardStore, handleOwnerUpdate, type OwnerDeps } from './owner-telegram';

const OWNER = '111';

function setup(over: Partial<OwnerDeps> = {}) {
  const cards = new CardStore();
  const card = cards.add({ platform: 'shopee', smShopId: 'sm-1', shopName: 'Shopbepxinh', localId: 'loc-1', buyerName: 'khach_a', draft: 'Dạ shop gửi anh/chị ạ', productIds: ['222'] });
  cards.linkMessage(card.id, OWNER, 50);
  const d: OwnerDeps = {
    owners: [OWNER],
    cards,
    send: vi.fn(async () => ({ ok: true as const, platformMessageId: 'x' })),
    sendProductCards: vi.fn(async () => []),
    guard: vi.fn(() => ({ ok: true, reasons: [] as string[] })),
    answerCallback: vi.fn(async () => {}),
    reply: vi.fn(async () => {}),
    clearButtons: vi.fn(async () => {}),
    ...over,
  };
  return { d, card };
}

const tap = (data: string, chatId = OWNER) => ({ callback_query: { id: 'cb1', data, from: { id: Number(chatId) }, message: { message_id: 50, chat: { id: Number(chatId) } } } });
const replyTo = (text: string, messageId = 50, chatId = OWNER) => ({ message: { message_id: 77, text, chat: { id: Number(chatId) }, reply_to_message: { message_id: messageId } } });

describe('owner Telegram actions', () => {
  test('tapping ✅ sends the suggested reply (fresh check on), then the product cards, and confirms', async () => {
    const { d, card } = setup();
    await handleOwnerUpdate(tap(`send:${card.id}`), d);
    expect(d.send).toHaveBeenCalledWith(card, 'Dạ shop gửi anh/chị ạ', { fresh: true });
    expect(d.sendProductCards).toHaveBeenCalledWith(card);
    expect(d.answerCallback).toHaveBeenCalledWith('cb1', expect.stringContaining('Đã gửi'));
    expect(d.clearButtons).toHaveBeenCalledWith(OWNER, 50);
    expect(card.status).toBe('sent');
  });

  test('a second tap does not send twice', async () => {
    const { d, card } = setup();
    await handleOwnerUpdate(tap(`send:${card.id}`), d);
    await handleOwnerUpdate(tap(`send:${card.id}`), d);
    expect(d.send).toHaveBeenCalledOnce();
    expect(d.answerCallback).toHaveBeenLastCalledWith('cb1', expect.stringContaining('đã gửi rồi'));
  });

  test('a stale suggested reply is not sent; the owner is told why and can reply instead', async () => {
    const { d, card } = setup({ send: vi.fn(async () => ({ ok: false as const, error: 'stale_buyer_wrote' })) });
    await handleOwnerUpdate(tap(`send:${card.id}`), d);
    expect(card.status).toBe('open');
    expect(d.reply).toHaveBeenCalledWith(OWNER, 50, expect.stringContaining('Khách vừa nhắn thêm'));
  });

  test('a resend the platform refuses again says why in plain words, and the card can be tried again', async () => {
    const { d, card } = setup({ send: vi.fn(async () => ({ ok: false as const, error: 'sm_shopee_chat_reply: 90309999: Tool dispatch failed' })) });
    await handleOwnerUpdate(tap(`send:${card.id}`), d);
    expect(card.status).toBe('open');
    expect(d.reply).toHaveBeenCalledWith(OWNER, 50, expect.stringContaining('captcha'));
  });

  test('replying to the card sends the owner text to that buyer, without the freshness check', async () => {
    const { d, card } = setup();
    await handleOwnerUpdate(replyTo('Dạ shop gửi lại ảnh cho anh/chị ạ'), d);
    expect(d.send).toHaveBeenCalledWith(card, 'Dạ shop gửi lại ảnh cho anh/chị ạ', { fresh: false });
    expect(d.reply).toHaveBeenCalledWith(OWNER, 77, expect.stringContaining('Đã gửi'));
    expect(d.sendProductCards).not.toHaveBeenCalled();
  });

  test("the owner's text still goes through the content guard (no phone, Zalo, links)", async () => {
    const { d } = setup({ guard: vi.fn(() => ({ ok: false, reasons: ['phone'] })) });
    await handleOwnerUpdate(replyTo('Anh gọi 0912345678 nhé'), d);
    expect(d.send).not.toHaveBeenCalled();
    expect(d.reply).toHaveBeenCalledWith(OWNER, 77, expect.stringContaining('Không gửi'));
  });

  test('updates from chats that are not paired with the bot are ignored', async () => {
    const { d, card } = setup();
    await handleOwnerUpdate(tap(`send:${card.id}`, '999'), d);
    await handleOwnerUpdate(replyTo('x', 50, '999'), d);
    expect(d.send).not.toHaveBeenCalled();
    expect(d.reply).not.toHaveBeenCalled();
  });

  test('a message that is not a reply to a card gets a short how-to', async () => {
    const { d } = setup();
    await handleOwnerUpdate({ message: { message_id: 80, text: 'alo', chat: { id: Number(OWNER) } } }, d);
    expect(d.send).not.toHaveBeenCalled();
    expect(d.reply).toHaveBeenCalledWith(OWNER, 80, expect.stringContaining('Trả lời'));
  });

  test('the store keeps cards across a restart and forgets the oldest past its limit', () => {
    const a = new CardStore(2);
    const c1 = a.add({ platform: 'tiktok', smShopId: 's', shopName: 'n', localId: 'l1', buyerName: 'b', draft: '', productIds: [] });
    a.linkMessage(c1.id, OWNER, 9);
    const b = CardStore.fromJSON(a.toJSON(), 2);
    expect(b.byMessage(OWNER, 9)?.localId).toBe('l1');
    b.add({ platform: 'tiktok', smShopId: 's', shopName: 'n', localId: 'l2', buyerName: 'b', draft: '', productIds: [] });
    b.add({ platform: 'tiktok', smShopId: 's', shopName: 'n', localId: 'l3', buyerName: 'b', draft: '', productIds: [] });
    expect(b.byMessage(OWNER, 9)).toBeUndefined();
  });
});

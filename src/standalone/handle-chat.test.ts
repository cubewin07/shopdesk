import { describe, expect, test, vi } from 'vitest';
import type { Message } from '../connectors/types';
import { handleChat, type HandleChatDeps } from './handle-chat';

const msg = (id: string, sender: Message['sender'], text: string, at = '2026-12-13T05:00:00Z'): Message => ({ platformMessageId: id, platformConversationId: 'loc-1', sender, kind: 'text', text, sentAt: at });
const job = { platform: 'shopee' as const, shopName: 'Shopbepxinh', smShopId: 'sm-1', localId: 'loc-1', buyerName: 'khach_a' };

function deps(over: Partial<Omit<HandleChatDeps, 'telegram'>> & { thread?: Message[]; answer?: object | string } = {}) {
  const thread = over.thread ?? [msg('s0', 'seller_human', 'Dạ shop chào ạ', '2026-12-13T04:00:00Z'), msg('b1', 'buyer', 'Nồi này dùng bếp từ được không shop?')];
  const answer = over.answer ?? { action: 'reply', reply: 'Dạ tất cả sản phẩm của shop đều dùng được bếp từ anh/chị nhé 😊', reason: 'hỏi bếp từ', summary: 'hỏi bếp từ' };
  const d = {
    send: false,
    getMessages: vi.fn(async () => thread),
    sendText: vi.fn(async () => ({ ok: true as const, platformMessageId: 'x' })),
    sendCard: vi.fn(async (_id: string, _productId: string) => ({ ok: true as const, platformMessageId: 'c' })),
    runClaude: vi.fn(async () => ({ text: typeof answer === 'string' ? answer : JSON.stringify(answer), isError: false, costUsd: 0.01 })),
    log: vi.fn(),
    now: () => new Date('2026-12-13T05:01:00Z'),
    ...over,
    telegram: vi.fn(async (_text: string, _card?: unknown) => {}),
  };
  return d;
}

describe('handleChat', () => {
  test('no Claude run when the shop already answered the latest buyer message', async () => {
    const d = deps({ thread: [msg('b1', 'buyer', 'alo'), msg('s1', 'seller_human', 'Dạ', '2026-12-13T05:00:30Z')] });
    expect(await handleChat(job, d)).toMatchObject({ outcome: 'already_answered' });
    expect(d.runClaude).not.toHaveBeenCalled();
  });

  test('dry run: a routine reply goes to Telegram as a draft and is not sent', async () => {
    const d = deps();
    expect(await handleChat(job, d)).toMatchObject({ outcome: 'draft', lastBuyerMessageId: 'b1' });
    expect(d.sendText).not.toHaveBeenCalled();
    expect(d.telegram).toHaveBeenCalledWith(expect.stringContaining('NHÁP'));
    expect(d.telegram.mock.calls[0]![0]).toContain('dùng được bếp từ');
  });

  test('send mode: a routine reply is sent through ShopManager, once', async () => {
    const d = deps({ send: true });
    expect(await handleChat(job, d)).toMatchObject({ outcome: 'sent' });
    expect(d.sendText).toHaveBeenCalledWith('loc-1', 'Dạ tất cả sản phẩm của shop đều dùng được bếp từ anh/chị nhé 😊');
    expect(d.telegram).not.toHaveBeenCalled();
  });

  test('send mode: a refund question is escalated by the sensitivity gate even if Claude said reply', async () => {
    const d = deps({ send: true, thread: [msg('b1', 'buyer', 'Shop ơi hàng bị móp, em muốn hoàn tiền')] });
    expect(await handleChat(job, d)).toMatchObject({ outcome: 'escalated' });
    expect(d.sendText).not.toHaveBeenCalled();
    expect(d.telegram.mock.calls[0]![0]).toMatch(/^🔔/);
  });

  test('send mode: a reply with a banned word is blocked and escalated', async () => {
    const d = deps({ send: true, answer: { action: 'reply', reply: 'Dạ anh/chị nhắn Zalo cho shop nhé', reason: '', summary: 'hỏi' } });
    expect(await handleChat(job, d)).toMatchObject({ outcome: 'escalated' });
    expect(d.sendText).not.toHaveBeenCalled();
  });

  test('an unreadable answer from Claude is escalated, never sent', async () => {
    const d = deps({ send: true, answer: 'xin lỗi, tôi không biết' });
    expect(await handleChat(job, d)).toMatchObject({ outcome: 'escalated' });
    expect(d.sendText).not.toHaveBeenCalled();
    expect(d.telegram.mock.calls[0]![0]).toContain('Claude');
  });

  test('a send refused by ShopManager (stale thread) is only logged, not sent to Telegram', async () => {
    const d = deps({ send: true, sendText: vi.fn(async () => ({ ok: false as const, error: 'stale_shop_replied' })) });
    expect(await handleChat(job, d)).toMatchObject({ outcome: 'send_failed' });
    expect(d.telegram).not.toHaveBeenCalled();
    expect(d.log).toHaveBeenCalledWith(expect.stringContaining('stale_shop_replied'));
  });

  test.each([
    ['sm_shopee_chat_reply: 90309999: Tool dispatch failed', 'captcha'],
    ['sm_shopee_chat_reply: user_is_unauthorizedUser is unauthorized.: Tool dispatch failed', 'đăng nhập chat Shopee'],
  ])('a reply the platform refused (%s) goes to the owner with the unsent text and its cards, once', async (error, cause) => {
    const d = deps({ send: true, sendText: vi.fn(async () => ({ ok: false as const, error })), answer: { action: 'reply', reply: 'Dạ có ạ', summary: 'hỏi bếp từ', productIds: ['222'] } });
    expect(await handleChat(job, d)).toEqual({ outcome: 'send_failed', lastBuyerMessageId: 'b1' });
    expect(d.sendText).toHaveBeenCalledOnce(); // these last for hours, and Shopee is asking for a human: no blind retry
    expect(d.sendCard).not.toHaveBeenCalled();
    expect(d.telegram).toHaveBeenCalledOnce();
    const [text, card] = d.telegram.mock.calls[0]!;
    expect(text.split('\n')[0]).toBe('⚠️ CHƯA GỬI ĐƯỢC CHO KHÁCH');
    expect(text).toContain('Shopee · Shopbepxinh · khách khach_a');
    expect(text).toContain('• Nồi này dùng bếp từ được không shop?');
    expect(text).toContain(cause);
    expect(text).toContain('Dạ có ạ');
    expect(text).toContain('✅ Gửi gợi ý');
    expect(card).toEqual({ job, draft: 'Dạ có ạ', productIds: ['222'] });
  });

  test('a reply that may have gone out has no resend button, so the buyer cannot get it twice', async () => {
    const d = deps({ send: true, sendText: vi.fn(async () => ({ ok: false as const, error: 'unconfirmed' })), answer: { action: 'reply', reply: 'Dạ có ạ' } });
    expect(await handleChat(job, d)).toMatchObject({ outcome: 'send_failed' });
    const [text, card] = d.telegram.mock.calls[0]!;
    expect(text.split('\n')[0]).toBe('⚠️ CHƯA CHẮC ĐÃ GỬI CHO KHÁCH');
    expect(text).toContain('Dạ có ạ');
    expect(text).not.toContain('✅ Gửi gợi ý');
    expect(card).toMatchObject({ draft: '' });
  });

  test('ShopManager going away during the send is told to the owner too', async () => {
    const d = deps({ send: true, sendText: vi.fn(async () => Promise.reject(new Error('ShopManager unreachable: timeout'))) });
    expect(await handleChat(job, d)).toEqual({ outcome: 'send_failed', lastBuyerMessageId: 'b1' });
    expect(d.telegram.mock.calls[0]![0]).toContain('không phản hồi');
  });

  test('the buyer writing again during the send tells nobody: that message gets its own run', async () => {
    const d = deps({ send: true, sendText: vi.fn(async () => ({ ok: false as const, error: 'stale_buyer_wrote' })) });
    expect(await handleChat(job, d)).toMatchObject({ outcome: 'send_failed' });
    expect(d.telegram).not.toHaveBeenCalled();
  });

  test('the escalation message says who, what the buyer wrote, why, and the suggested reply', async () => {
    const d = deps({
      send: true,
      thread: [msg('b1', 'buyer', 'Shop ơi hàng bị móp'), msg('b2', 'buyer', 'em muốn hoàn tiền')],
      answer: { action: 'reply', reply: 'Dạ shop xin lỗi anh/chị ạ', reason: 'hàng lỗi', summary: 'Khách muốn hoàn tiền vì hàng móp' },
    });
    await handleChat(job, d);
    const text = d.telegram.mock.calls[0]![0];
    expect(text.split('\n')[0]).toBe('🔔 CẦN ANH XỬ LÝ');
    expect(text).toContain('Shopee · Shopbepxinh · khách khach_a');
    expect(text).toContain('Khách nhắn:\n• Shop ơi hàng bị móp\n• em muốn hoàn tiền');
    expect(text).toContain('Khách muốn: Khách muốn hoàn tiền vì hàng móp');
    expect(text).toMatch(/Vì sao chưa tự trả lời: .*hàng lỗi/);
    expect(text).toContain('Gợi ý trả lời (chưa gửi):\nDạ shop xin lỗi anh/chị ạ');
    expect(text).toContain('reply');
    expect(d.telegram.mock.calls[0]![1]).toEqual({ job, draft: 'Dạ shop xin lỗi anh/chị ạ', productIds: [] });
  });

  test('skip from Claude sends nothing and tells nobody', async () => {
    const d = deps({ send: true, answer: { action: 'skip', reason: 'đã xong' } });
    expect(await handleChat(job, d)).toMatchObject({ outcome: 'skipped' });
    expect(d.sendText).not.toHaveBeenCalled();
    expect(d.telegram).not.toHaveBeenCalled();
  });

  test('a buyer message already handled is not sent to Claude again', async () => {
    const d = deps({ alreadyHandled: (id) => id === 'b1' });
    expect(await handleChat(job, d)).toMatchObject({ outcome: 'already_answered' });
    expect(d.runClaude).not.toHaveBeenCalled();
  });

  test("an auto-reply bot repeating a message the shop already answered gets no Claude run and no reply", async () => {
    const bot = 'Cảm ơn bạn đã quan tâm đến sản phẩm của shop. Shop sẽ phản hồi thông tin này trong giờ làm việc sớm nhất có thể.';
    const d = deps({
      send: true,
      thread: [msg('s0', 'seller_human', 'Dạ shop chào ạ'), msg('b1', 'buyer', bot), msg('s1', 'seller_human', 'Dạ shop nhắn lại ạ'), msg('b2', 'buyer', ` ${bot} `)],
    });
    expect(await handleChat(job, d)).toMatchObject({ outcome: 'skipped', lastBuyerMessageId: 'b2' });
    expect(d.runClaude).not.toHaveBeenCalled();
    expect(d.sendText).not.toHaveBeenCalled();
  });

  test('a buyer repeating a question nobody answered yet still gets Claude', async () => {
    const d = deps({ thread: [msg('b1', 'buyer', 'còn hàng không shop'), msg('b2', 'buyer', 'còn hàng không shop')] });
    await handleChat(job, d);
    expect(d.runClaude).toHaveBeenCalledOnce();
  });

  test('send mode: product cards Claude names are sent after the text, at most 3, no duplicates', async () => {
    const d = deps({ send: true, answer: { action: 'reply', reply: 'Dạ shop gửi anh/chị thẻ sản phẩm ạ', productIds: ['222', '333', '222'] } });
    expect(await handleChat(job, d)).toMatchObject({ outcome: 'sent' });
    expect(d.sendText).toHaveBeenCalledOnce();
    expect(vi.mocked(d.sendCard!).mock.calls.map((c) => c[1])).toEqual(['222', '333']);
    expect(vi.mocked(d.sendText).mock.invocationCallOrder[0]!).toBeLessThan(vi.mocked(d.sendCard!).mock.invocationCallOrder[0]!);
  });

  test('no cards when the text was not sent', async () => {
    const d = deps({ send: true, sendText: vi.fn(async () => ({ ok: false as const, error: 'stale_shop_replied' })), answer: { action: 'reply', reply: 'Dạ', productIds: ['222'] } });
    await handleChat(job, d);
    expect(d.sendCard).not.toHaveBeenCalled();
  });

  test('a card ShopManager refuses: the reply still counts as sent, and the owner is asked to send the card by hand', async () => {
    const d = deps({ send: true, sendCard: vi.fn(async () => ({ ok: false as const, error: 'product_not_in_shop' })), answer: { action: 'reply', reply: 'Dạ', productIds: ['999'] } });
    expect(await handleChat(job, d)).toMatchObject({ outcome: 'sent' });
    expect(d.log).toHaveBeenCalledWith(expect.stringContaining('product_not_in_shop'));
    expect(d.telegram.mock.calls[0]![0]).toMatch(/thẻ sản phẩm 999/);
    expect(d.telegram.mock.calls[0]![1]).toMatchObject({ job, draft: '' });
  });

  test('an escalation names the product cards Claude suggested', async () => {
    const d = deps({ send: true, thread: [msg('b1', 'buyer', 'em muốn hoàn tiền')], answer: { action: 'escalate', reply: 'Dạ shop xin lỗi ạ', productIds: ['222'] } });
    await handleChat(job, d);
    expect(d.sendCard).not.toHaveBeenCalled();
    expect(d.telegram.mock.calls[0]![0]).toContain('thẻ sản phẩm: 222');
  });

  test('the log line shows cost, tokens and steps', async () => {
    const d = deps({ answer: { action: 'skip', reason: 'x' } });
    vi.mocked(d.runClaude).mockResolvedValueOnce({ text: JSON.stringify({ action: 'skip', reason: 'x' }), isError: false, costUsd: 0.0071, tokens: 45200, turns: 3 });
    await handleChat(job, d);
    expect(d.log).toHaveBeenCalledWith(expect.stringContaining('($0.007 · 45.2k token · 3 bước)'));
  });
});

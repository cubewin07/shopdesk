export interface SendErrorInfo {
  /** The cause, in words the owner can act on. */
  why: string;
  /** What the owner should do before trying again. */
  todo: string;
  /** The reply may have reached the buyer: look before sending it again. */
  maybeSent: boolean;
}

/**
 * Why AutoShopee could not send a reply. None of these pass by themselves in seconds (seen lasting
 * minutes to hours), so the runner tells the owner instead of sending again blindly.
 */
export function explainSendError(error: string): SendErrorInfo {
  if (error === 'unconfirmed') return { why: 'AutoShopee không báo lại là tin đã gửi hay chưa', todo: 'Mở cuộc chat xem khách đã nhận tin chưa.', maybeSent: true };
  // docs/platforms/shopee.md: "need captcha".
  if (error.includes('90309999')) return { why: 'Shopee đòi xác minh captcha', todo: 'Mở chat Shopee của shop này trong Shop Manager và làm xác minh nếu có.', maybeSent: false };
  if (error.includes('user_is_unauthorized')) return { why: 'Shop Manager đã hết hạn đăng nhập chat Shopee của shop này', todo: 'Mở chat Shopee của shop này trong Shop Manager, đăng nhập lại nếu được hỏi.', maybeSent: false };
  if (error.includes('TIKTOK_CHAT_ACTION_FAILED')) return { why: 'TikTok không nhận tin gửi từ Shop Manager', todo: 'Trả lời khách trong TikTok Shop.', maybeSent: false };
  if (error.includes('unreachable')) return { why: 'Shop Manager không phản hồi', todo: 'Kiểm tra app Shop Manager đang mở.', maybeSent: false };
  return { why: `Shop Manager báo lỗi: ${error}`, todo: 'Mở cuộc chat trong Shop Manager để kiểm tra.', maybeSent: false };
}

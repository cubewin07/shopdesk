/** Telegram bot strings (Vietnamese). */
export const tg = {
  buttons: { send: '✅ Gửi', edit: '✏️ Sửa', instruct: '🤖 Bảo Claude', ignore: '❌ Bỏ qua', remember: '📌 Ghi nhớ' },
  card: {
    buyerSaid: '💬 <b>Khách nhắn:</b>',
    noBuyerText: '(không có tin chữ)',
    draft: '🤖 <b>Claude soạn:</b>',
    noDraft: '(Claude không soạn sẵn — bấm ✏️ Sửa hoặc 🤖 Bảo Claude)',
    holdingSent: '⏳ Đã gửi tin giữ khách',
    ownerText: '<b>Nội dung:</b>',
  },
  outcome: {
    sent_draft: '✅ Đã gửi tin Claude soạn',
    sent_edited: '✏️ Đã gửi tin chủ shop sửa',
    instructed: '🤖 Đã dặn Claude',
    ignored: '❌ Đã bỏ qua',
    expired: '⌛ Hết hạn, không gửi gì',
  },
} as const;

import type { ApprovalDigest } from '../core/shadow/approval-digest';
import type { ShadowDigest } from '../core/shadow/shadow-digest';

/** The shadow week's daily Telegram summary (docs/superpowers/plans/2026-12-21-shopmanager-shadow-week.md). */
function shadowDigest(d: ShadowDigest, claude: { runs: number; usd: number } | null): string {
  const lines = ['🧪 <b>Chạy thử ShopManager — tổng kết hôm nay</b>', 'ShopDesk chưa gửi tin nào cho khách.', ''];
  if (d.buyerMessages === 0) lines.push('Hôm nay chưa có khách nhắn.');
  else {
    lines.push(`📥 ${d.buyerMessages} tin của khách trong ${d.conversations} cuộc trò chuyện`);
    lines.push(`🤖 ${d.wouldAutoSend} tin Claude sẽ tự gửi`);
    lines.push(`✅ ${d.ownerApproved} tin bạn đã duyệt (chỉ ghi lại)`);
    lines.push(`🙋 ${d.escalated} tin chuyển bạn duyệt`);
    lines.push(`📋 ${d.templates} câu trả lời mẫu`);
  }
  if (d.unmatched > 0) lines.push(`❓ ${d.unmatched} tin ShopManager không tìm thấy (thường là TikTok chưa đồng bộ)`);
  lines.push(...claudeLine(claude));
  return lines.join('\n');
}

function claudeLine(claude: { runs: number; usd: number } | null): string[] {
  return claude && claude.runs > 0 ? [`💸 ${claude.runs} lượt Claude, khoảng $${claude.usd.toFixed(2)}`] : [];
}

/** Approve-all's daily summary (docs/superpowers/plans/2026-12-21-shopmanager-approve-all.md). */
function approvalDigest(d: ApprovalDigest, claude: { runs: number; usd: number } | null): string {
  const lines = ['✅ <b>Duyệt hết — tổng kết hôm nay</b>', 'Chỉ tin bạn duyệt hoặc tự viết mới được gửi cho khách.', ''];
  const decided = d.sentAsIs + d.edited + d.ignored + d.expired;
  if (d.drafts === 0 && decided === 0 && d.waiting === 0) lines.push('Hôm nay không có nháp nào.');
  else {
    lines.push(`📝 ${d.drafts} nháp mới`);
    if (decided > 0) lines.push(`👍 ${d.sentAsIs}/${decided} nháp gửi nguyên văn`);
    if (d.edited > 0) lines.push(`✏️ ${d.edited} nháp bạn sửa rồi gửi`);
    if (d.ignored > 0) lines.push(`❌ ${d.ignored} nháp bỏ qua`);
    if (d.expired > 0) lines.push(`⌛ ${d.expired} nháp hết hạn chưa trả lời`);
    if (d.waiting > 0) lines.push(`🙋 ${d.waiting} nháp đang chờ bạn`);
  }
  lines.push(`📤 ${d.sent} tin đã gửi cho khách`);
  if (d.holdingSent > 0) lines.push(`⏳ ${d.holdingSent} tin giữ khách`);
  if (d.failed > 0) lines.push(`❗ ${d.failed} tin gửi lỗi — xem trong ShopDesk`);
  lines.push(...claudeLine(claude));
  return lines.join('\n');
}

/** Telegram bot strings (Vietnamese). */
export const tg = {
  shadowDigest,
  approvalDigest,
  buttons: { send: '✅ Gửi', edit: '✏️ Sửa', instruct: '🤖 Bảo Claude', ignore: '❌ Bỏ qua', remember: '📌 Ghi nhớ' },
  card: {
    buyerSaid: '💬 <b>Khách nhắn:</b>',
    noBuyerText: '(không có tin chữ)',
    draft: '🤖 <b>Claude soạn:</b>',
    noDraft: '(Claude không soạn sẵn — bấm ✏️ Sửa hoặc 🤖 Bảo Claude)',
    holdingSent: '⏳ Đã gửi tin giữ khách',
    holdingDue: (hhmm: string) => `⏳ Tin giữ khách lúc ${hhmm} nếu chưa duyệt`,
    ownerText: '<b>Nội dung:</b>',
  },
  pairing: {
    paired: '✅ Đã ghép nối với ShopDesk. Từ giờ các mục cần duyệt và cảnh báo sẽ gửi về đây.',
    invalid: 'Mã không đúng hoặc đã hết hạn',
    howTo: 'Mở ShopDesk → Cài đặt → Telegram, bấm "Tạo mã ghép nối", rồi gửi /start kèm mã đó cho bot này.',
  },
  noPermission: 'Không có quyền',
  help: [
    '<b>ShopDesk</b> — các lệnh:',
    '/status — tình hình các shop',
    '/pending — gửi lại các mục cần duyệt',
    '/pause — tạm dừng Claude',
    '/resume — cho Claude tiếp tục',
    '/cancel — hủy việc đang gõ',
  ].join('\n'),
  plainText: 'Gõ /help để xem các lệnh.',
  paused: '⏸ Đã tạm dừng Claude. Gửi /resume để tiếp tục.',
  resumed: '▶ Đã cho Claude tiếp tục.',
  noPending: 'Không có gì cần duyệt',
  status: {
    title: '📊 <b>ShopDesk</b>',
    paused: 'Claude: ⏸ đang tạm dừng',
    running: 'Claude: ▶ được phép trả lời',
    onDuty: 'Claude đang trực',
    offDuty: (last: string | null) => (last ? `Claude không trực (lần cuối ${last})` : 'Claude không trực'),
    counts: (pending: number, needsReply: number) => `Cần duyệt: ${pending} · Chưa trả lời: ${needsReply}`,
    noShops: 'Chưa có shop nào',
    autopilotShop: '🤖 Tự động',
  },
  actions: {
    done: { send: 'Đã gửi', edit: 'Đã gửi', instruct: 'Đã dặn Claude', ignore: 'Đã bỏ qua' },
    stale: 'Mục này đã được xử lý',
    buyerWroteAgain: 'Khách vừa nhắn thêm — xem lại thẻ mới nhất',
    blocked: (reasons: string) => `⛔ Chưa gửi: ${reasons}. Gõ lại nội dung khác, hoặc /cancel để hủy.`,
    promptEdit: (buyer: string) => `✏️ Gõ tin gửi cho ${buyer} (gửi nguyên văn). /cancel để hủy.`,
    promptInstruct: (buyer: string) => `🤖 Gõ lời dặn Claude cách trả lời ${buyer}. /cancel để hủy.`,
    cancelled: 'Đã hủy',
    nothingToRemember: 'Không có gì để ghi nhớ',
    remembered: '📌 Đã thêm vào đề xuất sổ tay — duyệt trong ShopDesk → Sổ tay',
    alreadyRemembered: 'Đã ghi nhớ rồi',
    rememberReason: 'Chủ shop trả lời qua Telegram',
    errors: { no_draft: 'Không có tin soạn sẵn để gửi', text_required: 'Vui lòng gõ nội dung' } as Record<string, string>,
  },
  reminder: (buyer: string, shop: string, minutes: number) => `⏰ Nhắc: ${buyer} (${shop}) chờ duyệt ${minutes} phút`,
  alerts: {
    logged_out: (shop: string) => `🔐 ${shop} cần đăng nhập lại — mở ShopDesk và đăng nhập`,
    verification_required: (shop: string) => `🔐 ${shop} cần xác minh — mở ShopDesk để xác minh`,
    unknown: (shop: string) => `⚠️ ${shop} không rõ trạng thái đăng nhập — mở ShopDesk để kiểm tra`,
    connector: (shop: string) => `⚠️ ${shop} đang lỗi kết nối`,
    sendFailed: (buyer: string, shop: string, cause?: string) => `❗ Gửi tin cho ${buyer} (${shop}) thất bại${cause ? `: ${cause}` : ''}`,
    /** Failure causes the owner has to act on; others keep the short alert. */
    sendFailedCause: {
      unconfirmed: 'chưa chắc đã gửi — xem trên sàn trước khi gửi lại',
      conversation_locked: 'sàn đã khóa cuộc trò chuyện này',
      verification_required: 'Shopee yêu cầu xác minh — mở shop, xác minh rồi gửi lại',
      chat_not_found: 'không tìm thấy cuộc trò chuyện trên Shopee',
      wrong_chat: 'Shopee mở nhầm cuộc trò chuyện, chưa gửi',
      text_mismatch: 'gõ tin vào Shopee không khớp, chưa gửi',
      layout_changed: 'trang chat Shopee đã thay đổi, chưa gửi',
      logged_out: 'shop chưa đăng nhập',
    } as Record<string, string>,
    dryRunRecorded: (buyer: string, shop: string) => `🧪 Chạy thử: tin cho ${buyer} (${shop}) đã được ghi lại, chưa gửi cho khách`,
    dutyStopped: (minutes: number) => `😴 Claude đã ngừng trực hơn ${minutes} phút — mở Claude Code và chạy /mcp__shopdesk__on_duty`,
    dutyBack: '✅ Claude đã trực lại',
    suspending: '💤 Máy chủ sắp ngủ — tin nhắn sẽ không được trả lời',
    onlineAgain: (since: string) => `📶 Máy chủ có mạng lại (mất mạng từ ${since})`,
    shopManagerUnmatched: (platform: string, at: string) =>
      `⚠️ ${platform}: Sapo thấy khách nhắn lúc ${at} nhưng ShopManager chưa có hội thoại này — mở ShopManager để trả lời tay`,
    shopManagerShadowEnded: '🚀 Đã tắt chạy thử ShopManager: tin đã duyệt từ giờ được gửi thật cho khách. Mọi shop ShopManager đang ở Duyệt hết, bật Tự động từng shop khi sẵn sàng.',
    shopManagerNoToken: '🔑 ShopDesk chưa có mã kết nối ShopManager — chưa đọc được chat Shopee/TikTok',
    autopilot: {
      invalid_key: '🔑 Claude tự động đã dừng: khóa API bị từ chối — mở ShopDesk → Cài đặt và dán khóa mới',
      unreachable: '⚠️ Claude tự động không kết nối được Claude API — đang thử lại, tin khách vẫn chờ',
      daily_limit: '⛔ Claude tự động đã dừng: hết số lượt trong ngày — mở ShopDesk → Cài đặt để bật lại',
      rejected: '⚠️ Claude API từ chối một yêu cầu — tin đó đã chuyển cho chủ shop',
    },
  },
  outcome: {
    sent_draft: '✅ Đã gửi tin Claude soạn',
    sent_edited: '✏️ Đã gửi tin chủ shop sửa',
    instructed: '🤖 Đã dặn Claude',
    ignored: '❌ Đã bỏ qua',
    expired: '⌛ Hết hạn, không gửi gì',
    answered: '✅ Đã trả lời trực tiếp',
  },
} as const;

import type { OrderStatus } from '../connectors/types';
import type { Platform, ShopMode, ShopStage, ShopStatus } from '../core/domain';

/** Vietnamese labels shared by the app UI and the Telegram bot. */

export const platformName = {
  shopee: 'Shopee',
  tiktok: 'TikTok Shop',
  lazada: 'Lazada',
  fake: 'Thử nghiệm',
  store: 'Tại cửa hàng',
} satisfies Record<Platform, string>;

export const platformBadge = {
  shopee: '🟠',
  tiktok: '⚫',
  lazada: '🔵',
  fake: '🧪',
  store: '🏠',
} satisfies Record<Platform, string>;

/** The rollout stage the owner picks in Cài đặt; the same words everywhere, Telegram included. */
export const shopStageName = {
  shadow: 'Chạy thử',
  approve_all: 'Duyệt hết',
  auto: 'Tự động',
  off: 'Tắt',
} satisfies Record<ShopStage, string>;

export const shopMode = {
  auto: 'Tự động',
  draft_only: 'Duyệt hết',
  off: 'Tắt',
} satisfies Record<ShopMode, string>;

export const shopStatus = {
  active: 'Đang hoạt động',
  needs_login: 'Cần đăng nhập',
  degraded: 'Có lỗi',
  paused: 'Tạm dừng',
} satisfies Record<ShopStatus, string>;

/** A shop whose platform has no data connector yet: the seller site works, nothing is read. */
export const webOnlyLabel = 'Chỉ xem web';

export const orderStatus = {
  unpaid: 'Chờ thanh toán',
  to_confirm: 'Chờ xác nhận',
  to_ship: 'Chờ lấy hàng',
  shipping: 'Đang giao',
  delivered: 'Đã giao',
  completed: 'Hoàn thành',
  cancelled: 'Đã hủy',
  cancel_requested: 'Yêu cầu hủy',
  return_refund: 'Trả hàng/Hoàn tiền',
  other: 'Khác',
} satisfies Record<OrderStatus, string>;

export const escalationCategories: Record<string, string> = {
  returns: 'Đổi trả/Hoàn tiền',
  complaints: 'Khiếu nại',
  reputation: 'Uy tín',
  discounts: 'Giảm giá',
  cancellations: 'Hủy đơn',
  guard_blocked: 'Bị chặn',
  draft_only: 'Chờ duyệt',
  order_status: 'Đơn có vấn đề',
  low_confidence: 'Claude chưa chắc',
  already_waiting_owner: 'Đang chờ chủ shop',
  autopilot_unsure: 'Claude tự động chưa chắc',
  owner_decides: 'Chủ shop quyết',
  urgent: 'Khách bức xúc',
  cut_short: 'Tin gửi dở',
};

/** Gate and guard reason codes. */
export const escalationReasons: Record<string, string> = {
  draft_only: 'Shop đang ở chế độ Duyệt hết',
  sensitive_topic: 'Khách nhắc chủ đề nhạy cảm',
  order_status: 'Đơn của khách đang đổi trả/hủy',
  low_confidence: 'Claude chưa chắc câu trả lời',
  already_waiting_owner: 'Đang chờ chủ shop',
  cut_short: 'Claude dừng giữa chừng vì có người gõ tin',
  phone: 'Có số điện thoại',
  url: 'Có đường link',
  email: 'Có email',
  banned_word: 'Có từ bị sàn cấm',
  too_long: 'Tin quá dài',
  consecutive_limit: 'Nhắn quá nhiều tin liên tiếp',
  reply_window: 'Quá thời hạn trả lời',
  refused: 'Claude từ chối trả lời tin này',
  invalid_output: 'Claude trả lời sai định dạng',
  api_rejected: 'Claude API từ chối yêu cầu',
  template: 'Soạn từ mẫu trả lời nhanh',
  urgent: 'Khách bức xúc',
  complaints: 'Khiếu nại',
  returns: 'Đổi trả/Hoàn tiền',
  reputation: 'Uy tín',
  owner_decides: 'Chủ shop quyết',
};

export const categoryLabel = (category: string): string =>
  category.startsWith('template:') ? `Mẫu trả lời nhanh /${category.slice('template:'.length)}` : (escalationCategories[category] ?? category);

/** Comma-separated reason codes → Vietnamese, unknown codes kept as-is. */
export const reasonLabels = (reason: string): string =>
  reason
    .split(',')
    .map((r) => r.trim())
    .filter(Boolean)
    .map((r) => escalationReasons[r] ?? r)
    .join(', ');

/** Why a reply failed; an unknown platform code reads as a generic refusal. */
export const sendFailureCauses: Record<string, string> = {
  conversation_locked: 'sàn đã khóa cuộc trò chuyện này',
  stale: 'khách vừa nhắn thêm, đọc lại rồi gửi',
  interrupted: 'ShopDesk tắt giữa chừng, khách có thể đã nhận, xem trên sàn trước khi gửi lại',
  shop_removed: 'shop đã bị xóa khỏi ShopDesk',
  send_failed: 'sàn không nhận tin',
  dry_run: 'chạy thử, chưa gửi cho khách',
  unconfirmed: 'chưa chắc đã gửi — xem trên sàn trước khi gửi lại',
  verification_required: 'Shopee yêu cầu xác minh — mở shop, xác minh rồi gửi lại',
  chat_not_found: 'không tìm thấy cuộc trò chuyện trên Shopee',
  wrong_chat: 'Shopee mở nhầm cuộc trò chuyện, chưa gửi',
  text_mismatch: 'gõ tin vào Shopee không khớp, chưa gửi',
  layout_changed: 'trang chat Shopee đã thay đổi, chưa gửi',
  logged_out: 'shop chưa đăng nhập',
};
export const unknownSendFailure = 'sàn không nhận tin';

const plus = (names: string, more: number, what: string) => (more > 0 ? `${names} và ${more} ${what} khác` : names);

/** What the owner is told (owner-alerts design): on the Mac now, on the iPhone later. The first line is the title. */
export const alertText = {
  unnamedBuyer: 'Khách',
  named: plus,
  draft: {
    one: (shop: string, buyer: string) => [`${shop}: tin cần duyệt`, `Claude đã soạn câu trả lời cho ${buyer}.`],
    many: (n: number, buyers: string[], more: number) => [`${n} tin cần duyệt`, plus(buyers.join(', '), more, 'khách')],
  },
  waiting: {
    one: (shop: string, buyer: string, minutes: number) => [`${shop}: ${buyer}`, `Khách chờ quá ${minutes} phút mà chưa có ai trả lời.`],
    many: (n: number, minutes: number, buyers: string[], more: number) => [`${n} khách chờ quá ${minutes} phút`, plus(buyers.join(', '), more, 'khách')],
  },
  failed: {
    one: (shop: string, buyer: string, cause: string) => [`${shop}: chưa gửi được tin`, `Tin cho ${buyer}: ${cause}.`],
    many: (n: number, buyers: string[], more: number) => [`${n} tin chưa gửi được`, plus(buyers.join(', '), more, 'khách')],
  },
  return: {
    one: (left: string, order: string, shop: string) => [`Còn ${left} để trả lời đơn trả hàng`, `Đơn #${order} (${shop}).`],
    many: (n: number, left: string, order: string, shop: string) => [`${n} đơn trả hàng sắp hết hạn trả lời`, `Gấp nhất là đơn #${order} (${shop}), còn ${left}.`],
  },
  order: {
    one: (shop: string, reasons: string, order: string, details: string) => [`${shop}: ${reasons}`, `Đơn #${order}: ${details}`],
    /** `shop` is null when they are from several. */
    many: (shop: string | null, n: number, counted: string) => [`${shop === null ? '' : `${shop}: `}${n} đơn bất thường`, counted],
  },
  stock: {
    title: (n: number) => (n === 1 ? 'Vừa hết hàng' : `Vừa hết ${n} mã hàng`),
    body: (names: string[], more: number, listings: number) => `${plus(names.join(', '), more, 'mã')}. Còn ${listings} sản phẩm trên sàn cần chỉnh về 0.`,
  },
  shop: {
    state: { logged_out: 'cần đăng nhập lại', verification_required: 'cần xác minh', connection: 'đang lỗi kết nối' },
    one: { logged_out: 'Mở shop để đăng nhập. Chưa đăng nhập thì tin và đơn mới không về ShopDesk.', verification_required: 'Mở shop để xác minh. Chưa xác minh thì tin và đơn mới không về ShopDesk.', connection: 'Tin nhắn và đơn hàng có thể chưa đủ.' },
    many: (n: number) => `${n} shop cần xem lại`,
  },
  claude: {
    off_duty: ['Claude đã ngừng trực', 'Khách nhắn sẽ không được trả lời. Mở Claude và bắt đầu trực lại.'],
    invalid_key: ['Claude tự động đã dừng', 'Khóa API bị từ chối. Mở Cài đặt và dán khóa mới.'],
    unreachable: ['Claude tự động không kết nối được', 'ShopDesk đang thử lại, tin của khách vẫn chờ.'],
    daily_limit: ['Claude tự động đã dừng', 'Đã hết số lượt trong ngày. Mở Cài đặt để bật lại.'],
    rejected: ['Claude không trả lời được một tin', 'Tin đó đã chuyển sang Cần duyệt.'],
  },
  hours: (n: number) => `${n} giờ`,
  minutes: (n: number) => `${n} phút`,
  morning: {
    title: 'Việc hôm nay',
    none: 'Không còn việc gì đang chờ.',
    parts: {
      claude: 'Claude đang ngừng',
      shop: (n: number) => `${n} shop cần xem lại`,
      draft: (n: number) => `${n} tin cần duyệt`,
      waiting: (n: number) => `${n} khách chờ quá lâu`,
      failed: (n: number) => `${n} tin chưa gửi được`,
      return: (n: number) => `${n} đơn trả hàng phải trả lời trong 24 giờ`,
      cancelRequested: (n: number) => `${n} yêu cầu hủy`,
      toConfirm: (n: number) => `${n} đơn chờ xác nhận`,
      toShip: (n: number) => `${n} đơn chờ lấy hàng`,
      soldOut: (n: number) => `${n} mã hết hàng còn treo bán`,
      low: (n: number) => `${n} mã sắp hết hàng`,
      rated: (n: number) => `${n} sản phẩm bị chấm sao thấp`,
    },
  },
  evening: {
    title: (orders: string, money: string) => `Hôm nay: ${orders} đơn, ${money}`,
    noOrders: 'Hôm nay chưa có đơn',
    unread: 'Hôm nay: chưa đọc được đơn hàng',
    cancelled: (n: number) => `${n} đơn hủy.`,
    partial: 'Một số shop chưa đọc đủ đơn.',
    returns: (n: number, order: string, shop: string, by: string) => (n === 1 ? `Đơn trả hàng #${order} (${shop}) hết hạn trả lời lúc ${by}.` : `${n} đơn trả hàng hết hạn trước khi kịp trả lời sáng mai, gấp nhất là #${order} (${shop}) lúc ${by}.`),
    calm: 'Không có đơn trả hàng nào hết hạn trong đêm.',
  },
};

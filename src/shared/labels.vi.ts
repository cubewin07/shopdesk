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

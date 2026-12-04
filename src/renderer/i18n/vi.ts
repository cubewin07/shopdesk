import type { Platform, ShopMode, ShopStatus } from '../../core/domain';

/** All UI strings (Vietnamese). */
export const vi = {
  appName: 'ShopDesk',
  tabs: {
    inbox: 'Hộp thư',
    orders: 'Đơn hàng',
    approvals: 'Cần duyệt',
    handbooks: 'Sổ tay',
    activity: 'Nhật ký',
    settings: 'Cài đặt',
  },
  comingSoon: 'Sắp có',
  noShops: 'Chưa có shop nào. Bấm “+ Thêm shop” để bắt đầu.',
  pickShop: 'Chọn một shop bên trái để mở Kênh Người Bán.',
  addShop: {
    open: '+ Thêm shop',
    title: 'Thêm shop',
    platform: 'Sàn',
    name: 'Tên shop',
    proxyToggle: 'Proxy (không bắt buộc)',
    scheme: 'Loại',
    host: 'Máy chủ',
    port: 'Cổng',
    username: 'Tài khoản',
    password: 'Mật khẩu',
    submit: 'Thêm shop',
    cancel: 'Hủy',
    nameRequired: 'Vui lòng nhập tên shop',
    proxyIncomplete: 'Proxy cần có máy chủ và cổng (1–65535)',
    unexpected: 'Có lỗi xảy ra, vui lòng thử lại',
  },
  removeShop: {
    button: 'Xóa',
    title: (name: string) => `Xóa shop “${name}”?`,
    body: 'Đăng nhập của shop này sẽ bị xóa khỏi máy. Lịch sử tin nhắn và đơn hàng được giữ lại.',
    deleteData: 'Xóa luôn lịch sử tin nhắn và đơn hàng',
    confirm: 'Xóa shop',
    cancel: 'Hủy',
  },
  settings: {
    shopsTitle: 'Các shop',
    mode: 'Chế độ Claude',
  },
  platform: {
    shopee: 'Shopee',
    tiktok: 'TikTok Shop',
    lazada: 'Lazada',
    fake: 'Thử nghiệm',
  } satisfies Record<Platform, string>,
  platformBadge: {
    shopee: '🟠',
    tiktok: '⚫',
    lazada: '🔵',
    fake: '🧪',
  } satisfies Record<Platform, string>,
  mode: {
    auto: 'Tự động',
    draft_only: 'Chỉ soạn nháp',
    off: 'Tắt',
  } satisfies Record<ShopMode, string>,
  status: {
    active: 'Đang hoạt động',
    needs_login: 'Cần đăng nhập',
    degraded: 'Có lỗi',
    paused: 'Tạm dừng',
  } satisfies Record<ShopStatus, string>,
} as const;

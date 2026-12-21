# TikTok Shop (Vietnam) recon notes

Phase 11 recon, 2026-12-21. Recorded with the in-page probe only (`SHOPDESK_CHAT_PROBE`, shapes only, no
debugger). Real captures stay in `spikes/tiktok-recon/captures/` (git-ignored).

## Hosts

| What | Host |
|---|---|
| Seller center | `seller-vn.tiktok.com` (home: `/homepage?shop_region=VN`) |
| Buyer chat (seller side) | opens as its own window, "TikTok — Trò chuyện của cửa hàng", from the headset icon at the top right |
| Live channel | WebSocket `wss://frontier.byteoversea.com/ws/v2` |

## Login and identity

- `POST /api/v1/seller/workbench/get_all_sellers`: the logged-in global seller (id, name, region, status).
- `GET /api/v1/proxy/seller/helpdesk/user/get`: the helpdesk user id.
- Every seller-center call carries `oec_seller_id`, `aid`, `fp` (device fingerprint) and browser details in the
  query, plus an `X-Tt-Oec-Region` header.
- TikTok runs a session-replay recorder in the seller center (`/api/recording/<id>/create`,
  `/api/v1/session_replay/get_auth_token`). Anything automated in a shop page may be replayed by TikTok.

## Chat

- The chat window uses ByteDance's IM service. The message calls are **binary (protobuf)** both ways:
  `POST /v2/message/get_by_user_init`, `POST /v1/conversation/get_group_list`, `POST /v1/message/get_by_user`.
  Their headers are only `Accept` and `Content-Type`; any token travels inside the protobuf body.
- The WebSocket only carried 2-byte text heartbeats while the inbox was empty. Messages are expected as binary
  frames (to be confirmed in Task 3).
- JSON side calls (`/api/v1/shop_im/shop/...`, all with `fp` and `im_req_timestamp`):
  - `conversation/get_wait_user_count` → `shop_wait_user_count`, `unresponsive_conversation_count`
  - `user/get_shop_live_metrics` → per shop `unread_count`, `queue_length`
  - `user/get_customer_service`, `config/get_shop_config`, `user/quick_reply/list_for_search`
  - `user/set_customer_service` is written by the page itself (e.g. marking its tips as seen).
- The shop's chat inbox is empty (no open conversations; filters Cấp bách / Quá hạn / Sắp hết hạn / Chưa trả lời
  / Chưa đọc all 0). TikTok's own chatbot is switched on for this shop ("Cho phép chatbot xử lý các đoạn chat với
  khách hàng"), so TikTok may answer buyers itself.

## Orders and products

- Orders: `POST /api/fulfillment/order/list` (offset, count, total, has_more; no orders in this shop yet) and
  `POST /api/fulfillment/order/search_count` (`count_map` per status code). `GET /api/v1/seller/shop_limit_status/get`
  has `today_order_count`.
- Products: `GET /api/v1/product/tab/count/get` (count per tab). The shop has 0 live products ("Trên kệ 0") and
  66 under "Cần chú ý", so the product list call was not seen with data.

## Signing (not settled)

The probe saw no signature parameters (`X-Bogus`, `msToken`, `_signature`) and no signature headers. That is
**not proof**: the probe wraps `fetch`/`XMLHttpRequest` at dom-ready, and TikTok's security script may add
parameters after the app's call reaches our wrapper. Settle it in Task 3/4 before any design relies on it.

## Test shop state (2026-12-22)

- FIVESTAR (shop code VNLCKVWL6R) is the owner's test seller account. It has **no linked TikTok account**
  (Cài đặt → Tài khoản TikTok được liên kết offers "Kết nối tài khoản TikTok của bạn") and **no live product**,
  so a buyer has no way to open a chat with it. Buyer-message recon (Task 3) needs one of the two first.
- Repeated automated navigation in the seller center (plus the probe, and a TikTok login from the same
  machine) brought up TikTok's slider check "Xác minh để tiếp tục". The owner completed it. TikTok checks for
  automation in the seller center, like Shopee.
- Products were suspended ("Nền tảng đã đình chỉ") because the seller was inactive for over 30 days. To reopen
  one, the editor (Chỉnh sửa) needs the now-mandatory attributes: country of origin and the responsible
  organisation's name and address (one value each; a comma splits a value in two). On 2026-12-22 product
  1731122748696529877 ("Bộ nồi inox 430 … 3 đáy") was resubmitted with stock 1 per variant and is in review.

## Paused (2026-12-22)

Phase 11 is paused at Task 3 (buyer messages), by the owner's choice. What blocks it:
- TikTok Vietnam's web shop (shop.tiktok.com/vn) has **no buyer chat and no web checkout**: the product page
  only offers "Buy now", which shows a QR code to continue in the app. Buyer-to-shop chat exists only in the app.
- The product was approved, then deactivated on 2026-12-22 at the owner's request so nobody can order it while
  Phase 11 is paused. With no live product and no linked TikTok account, no buyer can open FIVESTAR's chat.
- A local Android emulator (Pixel 7, Android 15 with Google Play, AVD `shopdesk_buyer`, SDK in
  `/opt/homebrew/share/android-commandlinetools`) runs the global TikTok app (`com.zhiliaoapp.musically`);
  the Asia build (`com.ss.android.ugc.trill`) isn't offered in the Play account's country. The buyer account
  was not logged in to the app yet. The account's region may also keep it out of TikTok Shop Vietnam.

To resume: reactivate the product in Sản phẩm → Đã vô hiệu hóa (it may go through review again), log the buyer account in to the TikTok app (emulator or a phone), open
`https://shop.tiktok.com/vn/pdp/1731122748696529877`, tap chat, send the test messages while ShopDesk runs with
`SHOPDESK_CHAT_PROBE_DIR=spikes/tiktok-recon/captures SHOPDESK_CHAT_PROBE=TikTok`.

## Open

- How a buyer message arrives (binary frame? which JSON call refreshes?), and how the shop's own replies come back.
- The send call, and whether it is signed.
- Order details and product list once the shop has any.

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

## Orders, read by ShopDesk (2026-12-30)

Seen on the order page of a real shop with 22 old orders, reading field names and codes only.

- Order page: `/order?tab=<tab>&selected_sort=6` (6: newest first). Tabs: `all`, `to_ship`, `shipped`, `completed`,
  `pending`, `cancellation`, `fail_delivery`. 20 orders a page; the address takes no page size or page number.
- Order detail: `/order/detail?order_no=<id>&shop_region=VN`.
- Logged out: the page goes to `/account/login` or `/account/register`.
- The first `POST /api/fulfillment/order/list` leaves before the page is ready, so a wrapper installed then
  would miss it. Nothing needs wrapping: the drawn table keeps its orders. From any `tr[data-log_order_status]`,
  the React fibre a few levels up has `memoizedProps.data` (the orders) and, higher, `memoizedProps.pagination`
  (`current`, `size`, `total`).
- One order: `mainOrderId`, `createTime` (seconds, as text), `totalFee.price`, `orderStatus.skuDisplayStatus`,
  `fulfillUnitList[].deliveryInfo.trackingNumber` and `skuList[]`: `productName`, `skuName` (the size),
  `sellerSkuName` (the shop's own SKU), `quantity`, `price.price` (one piece), `totalPrice.price` (the line),
  `orderStatus.skuDisplayStatus`. `price × quantity = totalPrice` in all 23 lines.
- `totalFee` includes the buyer's delivery fee, and the line prices of such an order add up to it too, so the page
  doesn't say what the goods alone sold for (2026-12-30). Revenue counts that fee. TikTok's own discounts are
  already off, so Sapo, which gets the price before them, shows more.
- `skuDisplayStatus` uses TikTok Shop's published order states: 100 unpaid, 105 on hold, 111 awaiting shipment,
  112 awaiting collection, 114 partially shipping, 121 in transit, 122 delivered, 130 completed, 140 cancelled.
  111, 121, 122, 130 and 140 were seen on real orders and agree with Shop Manager's status for them.
- `reverseInfo` (returns and cancellations) has `reverseType` 3 and 4 and `isPartialReverse`. What a finished
  return looks like is not settled, so returns are not read yet.
- **The slider check came on the second page load**, four minutes after the first, in a page driven by Shop
  Manager. Not solved, not retried. ShopDesk loads one page per read, rarely, and stops at a check.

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

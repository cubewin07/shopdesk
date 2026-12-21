# Phase 9: Shopee connector, reading

Roadmap row 9. Kimcook stays in **Chạy thử**, and nothing is sent: `sendText` refuses until Phase 10. Read `docs/platforms/shopee.md` first. It has the recon findings, the bot-detection finding and the Phase 9/10 decision.

**Goal:** the Kimcook shop the owner already added shows live buyer chats in Hộp thư and products in replies. Its session health raises the existing logged-out alerts. All of it runs in Kimcook's own logged-in session in the hidden **worker view**, with **no DevTools, no preload, no synthetic input**, only `PageHandle.executeJavaScript`.

## What the recon and Shopee's public scripts settle

- **Live chat.** Seller Center's chat SDK (`/chateasy/minichat.js`) talks to a `SharedWorker` at `/chateasy/worker.js?v=<ver>`. The worker's `connect` handler (in its public source) keeps every connected `MessagePort` and forwards each socket.io `"message"` event to **all** of them as `{...payload, receiveTime}`. So a page port gets live events with no handshake.
  - The worker derives its socket host and region from its name, `<region>_<env>_<host>`. The recorded URL `seller-push-ws.shopee.vn?region=vn` fits only `vn_live_seller-push-ws`.
  - **Our script never posts to the worker.** Unknown events are re-broadcast to the other ports, and `connect`/`emit` would act on Shopee's socket.
- **In-page API calls.** Seller Center appends `SPC_CDS=<cookie SPC_CDS>&SPC_CDS_VER=2` to every `banhang.shopee.vn/api/…` call. `SPC_CDS` is a script-readable cookie, a random UUID. Our in-page `fetch` does the same, and the value never leaves the page: it is never returned, logged or stored.
- **Session.** `GET /api/selleraccount/shop_info/` returns `{code, data{shop_id, name, …}}` when logged in. When logged out, the API redirects to `accounts.shopee.vn/seller/login` or answers 401/403.
- **Products.** `GET /api/v3/opt/mpsku/list/v2/get_product_list?page_number&page_size&list_type=all` returns `data{page_info{total}, products[{id, name, price_detail, stock_detail, model_list[{id, name, is_default, price_detail{origin_price, promotion_price}, stock_detail{total_available_stock}}]}]}`. Prices are VND strings like `"1045000.00"`.
- **Orders.** List and counts endpoints are known; the order fields aren't, because Kimcook has no orders.

## Decisions

- **Price (owner, 2026-12-21):** store the **current selling price**. That's `promotion_price` while a discount runs (non-empty and > 0), else `origin_price`. Claude still never mentions the discount.
- **Sending:** the Shopee connector can't send in Phase 9. Its shops may only be in Chạy thử or Tắt, like web-only shops, until Phase 10 proves sending on the buyer account.
- **Backfill:** history and conversation-list calls aren't known (Q4). Hộp thư fills from messages that arrive after ShopDesk connects. Older chats stay in Seller Center. If the tap shows the worker's `emit` responses, Task 8 records their shapes for a later backfill.
- **Orders:** `listOrders` calls the list endpoint. If it returns entries, ShopDesk logs **field names only** (no values) once, so the first real order can be mapped. It returns `[]` until then. Counts aren't stored.
- **Unknown message `type`:** kind `other`, text `null`, and the raw content goes in `payload`. That isn't a payload mismatch. A mismatch is a required field missing or of the wrong type: it emits `connector.error` and marks the shop degraded.

## Outcome (2026-12-21)

- Live buyer messages reach Hộp thư; session alerts work (the old "test" shop shows needs login); Kimcook's 82 products sync at the current selling price.
- **Orders changed from the plan:** the order list call carries Shopee's anti-bot signatures and answers 403 without them. ShopDesk never forges those, so it reads per-tab counts only. Order details wait for another source.
- No `emit` response shapes were seen through the tap. Backfill of older chats is still open.

## Tasks

### Task 1: Push payload schemas and mapping
- [x] `src/connectors/shopee/schema.ts`: zod for the frame `{message_type, message_content: string}`, plus the decoded chat message (only the fields we use: `id`, `conversation_id`, `from_id`, `to_id`, `from_shop_id`, `to_shop_id`, `from_user_name`, `to_user_name`, `type`, `content`, `created_timestamp`, `send_by_yourself`, `chat_bot_info?`, `is_chatbot_session?`, `faq_info?`) and a notification (`type`, `conversation_id`). Use `passthrough`; ignore unknown fields.
- [x] `src/connectors/shopee/map.ts`:
  - `type` → kind: `text`, `product`→`product_card`, `sticker`, `image`, `video`, `order`→`order_card`, else `other`.
  - Sender: `send_by_yourself` → `seller_human`; `chat_bot_info.triggerd_by_server` or `is_chatbot_session` or `faq_info.is_faq_reply` → `platform_bot`; else `buyer`.
  - Text: `content.text` for text; product name for a card; else `null`.
  - `sentAt` from `created_timestamp` (seconds).
  - The buyer is the non-shop side.
  - Conversation: `{platformConversationId, buyerId, buyerName, lastMessageAt, lastMessageFrom, unreadCount}`.
- [x] Tests on `test/fixtures/shopee/push-*.json`: each kind, `send_by_yourself`, the chatbot marker, an unknown type, a missing `id` (mismatch), and a notification (no message).

### Task 2: In-page API helper
- [x] `src/connectors/shopee/page-api.ts`: `pageFetch(worker, {method, path, query?, body?})` builds one self-contained script. The script reads `SPC_CDS` from `document.cookie`, calls `fetch('/api/…?' + query + SPC_CDS params, {credentials: 'include'})`, and returns only `{status, redirected, finalUrl, json}`. It refuses paths outside `/api/` and any absolute URL.
- [x] Tests: run the generated script in `vm` with a fake `document`/`fetch`. Check that the cookie is attached, that the result never contains the cookie, and that bad paths are refused.

### Task 3: Session and identity
- [x] `getSessionState()`:
  - `shop_info` 200 with `code === 0` and a `shop_id` → `ok`
  - a redirect to `accounts.shopee.vn`, or 401/403 → `logged_out`
  - a verification redirect (`/verify`, `captcha`) → `verification_required`
  - anything else → `unknown`
- [x] `getShopIdentity()` → `{platformShopId: String(shop_id), name}`.
- [x] A session check every 5 minutes that emits `session.changed` only when the state changes. The existing host, notification and Telegram alerts do the rest.
- [x] Tests with a fake `PageHandle`. (A logged-out API call redirects to another origin, which an in-page `fetch` can't follow, so `pageFetch` uses `redirect: 'manual'` and reports it.)

### Task 4: Products
- [x] `listProducts({limit})` pages `get_product_list` 48 at a time up to the limit. It maps a product → `{platformProductId, name, variants}`:
  - each `model_list` entry → `{name: model.name || 'Mặc định', sku?, price: selling price, stock: total_available_stock}`
  - a product with no models gets one variant from the product-level details
- [x] Tests on a sanitized fixture `test/fixtures/shopee/product-list.json`, written from the recorded shape with invented values. Cover: promotion vs original price, the default model, paging stops at total.

### Task 5: Live tap in the worker view
- [x] `PageHandle` gains `onDomReady(cb): () => void`; `ElectronViewHost` implements it with `wc.on('dom-ready')`. Update the fake page handles in tests.
- [x] `src/connectors/shopee/tap-script.ts`: an idempotent in-page script installed at every dom-ready, buffering into a capped buffer (500, oldest dropped).
  - It wraps `window.SharedWorker` so that, when Seller Center creates the chat worker (URL contains `/chateasy/worker.js`), it **adds a passive `message` listener to that same port**. The wrapper calls the original constructor unchanged and returns its result.
  - It records the worker URL and name for the fallback.
  - A drain function returns and clears the buffer.
  - Fallback: if no chat worker was seen within 20 s of dom-ready, it opens its **own** port to the last recorded URL with name `vn_live_seller-push-ws`, listens only, and never posts.
  - If neither works within 60 s, the connector emits `connector.error` ("không đọc được tin Shopee").
- [x] The connector drains every 1.5 s through `executeJavaScript`. For each `message` frame it maps (Task 1) and emits `message.received` (buyer or bot) or `message.sent` (shop), plus `conversation.updated`. Notifications are ignored for now.
- [x] Tests: the script in `vm` with a fake `SharedWorker`/`MessagePort`. Check passive listening, that nothing is ever posted, the buffer cap, idempotent install, and the fallback name and URL. Connector tests: drained frames → events; a mismatch → `connector.error`.

### Task 6: Orders (built, not yet verified)
- [x] `listOrders()` calls `search_order_list_index` (tab all, page size 40). Empty → `[]`. Entries → log their key names once per launch ("shopee orders present, not mapped yet") and return `[]`.
- [x] `getOrder()` → `NotImplementedError`.
- [x] Tests for both paths, checking the log has keys only.

### Task 7: Register the connector, can't send yet
- [x] `connectorFor('shopee')` returns `ShopeeConnector`. Its `urls.home` is `https://banhang.shopee.vn/` (the worker view loads it, which loads the chat SDK). `sendText` returns `{ok: false, error: 'not_supported_yet'}`.
- [x] `hasDataConnector` is true for native Shopee shops. A new `canSend(shop)` is false for native Shopee shops. `setStage` and the Settings stage buttons allow only Chạy thử/Tắt when `!canSend`, with the hint "Shopee: ShopDesk đang đọc tin, chưa gửi — chỉ Chạy thử." The outbox already blocks sends for dry-run shops.
- [x] The "Chỉ xem web" badge goes away for native Shopee shops; the stage badge shows instead.
- [x] Tests: domain, setStage, Settings rendering.

### Task 8: Real check on Kimcook (buyer account only)
- [x] Restart ShopDesk normally (no recon). Kimcook in Chạy thử.
- [x] Session: Kimcook shows logged in. The old logged-out "test" shop raises the logged-out state.
- [x] Products: Kimcook's products (about 104) appear in product lookup with prices.
- [x] From our buyer account in Chrome, send a text, a product card and a sticker to Kimcook. They appear in Hộp thư within seconds with the right kinds. Claude's draft is recorded as a dry run, and nothing reaches the buyer.
- [x] No verification dialog appears in Kimcook's workspace. If one does, stop the tap and record it in `docs/platforms/shopee.md`.
- [x] Note any `emit` response shapes seen through the tap in `docs/platforms/shopee.md`, as field names only.

### Task 9: Checks, docs, push
- [x] `pnpm lint && pnpm typecheck && pnpm test`, plus `pnpm e2e`.
- [x] Update `docs/platforms/shopee.md` and the roadmap row status. Push and update PR #16.

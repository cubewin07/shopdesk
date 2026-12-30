# Shopee Seller Center (VN): recon notes

Phase 8 (`docs/superpowers/plans/2026-12-21-phase-8-shopee-recon.md`). These notes come from recordings of Kimcook's own logged-in ShopDesk views made by the dev-only recorder (`src/main/recon/`). They give **field names and meanings only**, never real values. Raw captures stay in the git-ignored `spikes/shopee-recon/captures/`.

Status: Q1, Q2, Q3 and Q5 answered from messages sent by our own buyer account to Kimcook on 2026-12-21. Q4 and Q11 (list and history) answered on 2026-12-22. Q6, Q7 (send request), Q8 detail and Q9 remain open; see **Open questions**. Kimcook is in **holiday mode** ("On Vacation") and has **no orders**.

## Hosts

- `banhang.shopee.vn`: Seller Center pages and most `api/…` calls.
- `seller.shopee.sg`, `*.shopee.com`, `report.chatbot.shopee.sg`: regional infrastructure Seller Center VN also calls (telemetry, router info, TSP init).
- `chatbot.shopee.vn`, `chatbot.seller.shopee.vn`: Shopee's own chatbot (config, templates, "is chat enabled").
- `seller-push-ws.shopee.vn`: the live-message WebSocket (see Q3).
- `deo.shopeemobile.com`: static translation bundles (`vi.colNNNN.json`).

Every `banhang.shopee.vn/api/…` call carries a `SPC_CDS` query parameter, a per-session UUID. Treat it as session data: never log it outside captures, and never put it in fixtures.

## Q1: Login state

- `GET /api/selleraccount/shop_info/`: `{ code, message, data: { shop_id, shop_region, name, … } }`. `code === 0` with `data.shop_id` means logged in, and gives the shop's own ID and name.
- `GET /api/selleraccount/user_info/`: `{ code, data: { user_id, user_name, … } }`, the seller account. It also carries `phone` and `portrait`; never store or log those.
- `GET /api/miscellaneous/window/user_check/`: `{ code, data: bool }`.
- Logged out: Shopee redirects to `accounts.shopee.vn/seller/login?next=…`. This was seen in the old Shopee shop named "test", which **is logged out**.
- Still open: the response shape when the session has expired but the page hasn't redirected yet, and what verification-required looks like.

## Q2: Chat page

- Seller Center's floating chat panel (bottom-right bubble) has a **Webchat** link that opens `https://banhang.shopee.vn/new-webchat/conversations` as a **pop-up window** (ShopDesk's pop-up policy opens it on the shop's own session).
- **Chat runs in a shared worker**: `https://banhang.shopee.vn/chateasy/worker.js?v=…` (type `shared_worker`), shared by the floating panel and Webchat. A page's own DevTools session cannot see its traffic. The recorder reaches it only through a browser-level DevTools connection, which is dev-only.
  - Consequence for Phase 9: a production connector can't rely on a DevTools port. It will need to read chat either through the page↔worker `MessagePort` messages, through the worker's HTTP API called from a page, or from the UI. This is decided once Q3/Q4 show the message shapes.

## Q3: Live messages

- Two shared workers carry chat: `chateasy/worker.js` (the floating panel on every Seller Center page) and `webchat/worker.js` (the full Webchat page). Both open `wss://seller-push-ws.shopee.vn/socket.io/?region=vn&_v=new&EIO=3&transport=websocket`, which is **socket.io on Engine.IO v3**.
  - Handshake: `0{sid, upgrades, pingInterval, pingTimeout}` → `40`. The client emits `420["login",{token, account…}]`, where the token is a per-session value that the recorder redacts; the server acks with `430[...]`. Heartbeats are `42["heartbeat","scminichat|0|0"]` every minute, plus Engine.IO `2`/`3` ping/pong.
- **Every new event arrives as `42["message", {ack, message_id, message_type, request_id, message_content}]`**, where `message_content` is a **JSON string**.
  - `message_type: "message"` is a chat message. Its `message_content` has:
    - `id` (numeric string, the message ID), `conversation_id` (string), `request_id`
    - `from_id`, `to_id` (user IDs), `from_shop_id`, `to_shop_id` (Kimcook's shop ID for buyer→shop), `from_user_name`, `to_user_name`
    - `type` (the message kind, see Q5), `content` (shape depends on `type`)
    - `created_timestamp` (Unix seconds), `created_timestamp_nano`, `created_at`, `stored_time`
    - `send_by_yourself` (false for the buyer's messages; this is the flag for "sent by the shop", see Q6), `source_type` (e.g. `shop_page`), `entry_point`
    - `chat_bot_info.triggerd_by_server`, `is_chatbot_session`, `faq_info`, `msg_tag`: Shopee's chatbot and FAQ markers, which map to `platform_bot`
    - `quoted_msg`, `warning`, `raw_content`, `custom_preview_text.text`
  - `message_type: "notification"` covers conversation state. Seen right after each buyer message: `type: "del_msg_box"`, `type: "mark_as_replied"` with `content.conversation_filter_type` `manually_replied` then `auto_replied`, and `type: "chat_update_msg_status"` (delivered/read).
- The socket carries the **full message**, so live detection does not need any extra HTTP call.

## Q5: Message kinds (buyer → shop)

| `type` | `content` fields | Seen |
|---|---|---|
| `text` | `text` | yes |
| `product` | `shop_id`, `product_id`, `product_name`, `title.text`, `item_card_v2` {`item_id`, `name.text`, `display_price` {`discount_price`, `price_before_discount`, `origin_price`, `currency`}, `stock`, `status`, `thumb_url`, `sold_count`, `has_variations`} | yes (the buyer's product picker) |
| `sticker` | `sticker_id`, `sticker_package_id`, `sticker_name` | yes |
| `image` | `url` (whole link), `thumb_url` (a name beside `url`, not a link), `thumb_width`, `thumb_height`, `url_hash`, `file_server_id`, `unknown_qr_code` | yes, 47 stored messages, 2026-12-29 |
| video, order card | not recorded yet | needs a file upload / an order |

Every photo seen is on `https://img.sp.mms.shopee.sg`. It opens without cookies or a login, nine months later too (checked 2026-12-29).

The Webchat thread header also shows **"Người mua đang trao đổi với bạn về sản phẩm này"**, the product the buyer came from, with a price and a "Mời đặt hàng" button.

Locked and non-buyer conversations: Kimcook's list labels some chats "Đã bị khóa" (locked), and many entries are other shops' promotions and Shopee notices. Their payload shape is not recorded yet.

## Bot detection (important)

- Opening the buyer's conversation in Kimcook's Webchat **with synthetic input through the DevTools protocol** (`Input.dispatchMouseEvent`, with the recorder's DevTools connection attached) immediately raised Shopee's verification dialog: **"Please Try Again Later — Verification can't be completed"**. We stopped at once, without retrying or getting around it, and nothing was sent.
- Seller Center constantly posts to `df.infra.sz.shopee.vn/v2/shpsec/web/report` (anti-fraud telemetry) and `patronus.idata.shopeemobile.com/.../signature`.
- Consequence: **no automated clicking or typing in Seller Center**, and no DevTools connection in production. A recorder attached only for recon is tolerable, but the owner should not keep it running.

## Q8: Orders (partial)

- `POST /api/v3/order/search_order_list_index`: body `{order_list_tab, entity_type, pagination{from_page_number, page_number, page_size: 40}, filter{…}, sort{sort_type, ascending}}`; response `{code, data{index_list[], pagination{total, page_number, page_size}}}`. `index_list` was empty because Kimcook has no orders.
- `POST /api/v3/order/get_order_list_meta_v2`: body `{shop_list[{shop_id, region_id}], current_time}`; response `data.OrderListTabMeta[]` per shop (`shop_id`, `region_id`): `all_tab_meta`, `unpaid_tab_meta`, `to_ship_tab_meta`, `shipping_tab_meta`, `completed_tab_meta`, each with an integer `l1_meta` (tab count) and, for most tabs, `order.l2_*` sub-counts (e.g. `to_ship_tab_meta.order.l2_to_process`).
- `GET /api/mydata/v2/homepage/key-metrics/?order_type=confirmed`: the home page's key metrics. Response `{code, data{sales, orders, uv, pv, conversion_rate, …, *_pct_diff}}`. Shopee's own label: real-time data for **today**, changes compared with **yesterday**. Seller Center's request has `af-ac-enc-*` headers but no `x-sap-*`; it **answers without them** (checked live 2026-12-22: today's `orders` and `uv` for a shop with no orders). The unit of `sales` is **unconfirmed**: every recorded value was 0. ShopDesk uses `orders` and `uv` only.
- Not seen yet: the call that turns `index_list` entries into order cards, order detail, status values, and the push event for a new order.

## Decision (for Phases 9 and 10)

1. **Reading chats (Phase 9):** listen to the push socket's `"message"` events. They carry the complete message (Q3/Q5), so the connector maps `type` → our message kinds, `send_by_yourself` → shop vs buyer, and the chatbot/FAQ markers → `platform_bot`.
   - **How to get the events without DevTools:** in the shop's **worker view** (never the workspace), run a small script in the page that connects to the same `SharedWorker` (`new SharedWorker('/chateasy/worker.js?v=…')`) or listens on the page↔worker `MessagePort`, and forward decoded events to the main process.
   - Phase 9 starts with a spike to confirm the worker's port messages carry the same payload. **Fallback:** read the Webchat DOM in the worker view, read-only.
2. **Backfill and history:** not seen yet, because the verification dialog interrupted it. Phase 9's spike records the conversation-list and history calls from the in-page side.
3. **Orders:** detect them by re-reading `get_order_list_meta_v2` counts and `search_order_list_index` (both known), using any push notification only as a hint to re-check sooner. Map order detail and status values from the first real order, which ShopDesk will record when it arrives. Until then, orders show as "not verified".
4. **Sending (Phase 10):** **no UI automation**, because of the bot-detection finding. The candidate is the same request Shopee's own Webchat makes, called from inside the page with its own session. It is not recorded yet: the owner sends one reply to the buyer account by hand, while recording, at the start of Phase 10. Send-and-confirm uses the push socket's own echo (`send_by_yourself: true`) for the same `conversation_id`.
5. **Risks:**
   - bot detection, which rules out automated input
   - holiday mode may auto-reply (`auto_replied`)
   - the worker URL version (`?v=0.0.28`) changes
   - the `SPC_CDS` session parameter on every API call

## Phase 9 findings (2026-12-21)

- **Chat worker protocol** (from Shopee's public `/chateasy/worker.js`): the worker is named `<region>_<env>_<host>` (VN: `vn_live_seller-push-ws`) and derives its socket host from that name. On `connect` it keeps the port. Every socket `"message"` event goes to **all** ports as `{...payload, receiveTime}`. Port messages `{event, payload}` drive it (`connect`, `emit`, `close`, `heartbeat`, `calcConnections`, …), and unknown events are re-broadcast to the other ports. ShopDesk listens on the page's own port and posts nothing, except `calcConnections` in the fallback, which is answered to that port alone.
- **Session parameter:** `SPC_CDS` is a script-readable cookie (a random UUID that Seller Center creates). Every API call appends `SPC_CDS=…&SPC_CDS_VER=2`.
- **Products (Q9):** `GET /api/v3/opt/mpsku/list/v2/get_product_list?page_number&page_size&list_type=all` returns `data.page_info.total` and `data.products[]` (`id`, `name`, `tag.unlist`, `price_detail`, `stock_detail.total_available_stock`, `model_list[]` with `id`, `name`, `price_detail{origin_price, promotion_price}`, `stock_detail`). Prices are VND strings (`"1045000.00"`). It needs no signed headers. Kimcook lists 82 products (unlisted ones excluded).
- **Orders (Q8):** `search_order_list_index` is sent with Shopee's anti-bot signatures (`x-sap-sec`, `x-sap-ri`, `af-ac-enc-sz-token`) and answers **403** without them. **ShopDesk never forges these.** `get_order_list_meta_v2` (per-tab counts) needs no signature, so ShopDesk reads counts only. Reading order details needs another source (the order page DOM, or a push event), to be decided when the first real order exists.
- **Session:** a logged-out session's API calls redirect off-origin. ShopDesk's in-page fetch uses `redirect: 'manual'` and treats that as logged out. The old "test" shop shows as needs login.
- **Live reading works:** a buyer-account message reached ShopDesk's inbox within seconds, with no DevTools, no synthetic input, and no verification prompt.

## Phase 10 findings (2026-12-21)

- **Sending is plain chat HTTP, not signed.** Shopee's public chat SDK sends through `/webchat/api/v1.2/…` with `Authorization: Bearer <chat session token>` (kept in the page's `mini-session` storage), the `x-shop-region` header, and `csrf_token` / `SPC_CDS_CHAT` / `_uid` / `_v` / `_api_source=sc` query parameters. There are no `x-sap-*` signatures. A `90309999` error means Shopee wants a captcha ("need captcha"). The same API serves the conversation list and history.
- **The verification prompt follows the debugger, not the input method.** Opening the "cubewin" chat with *real* OS mouse clicks still showed "Please Try Again Later – Verification can't be completed" while the recorder had a DevTools debugger attached to Kimcook's page. The Phase 8 prompt also happened with the debugger attached. **Recording with a debugger attached is unusable for chat.** Recon of sending has to observe from inside the page (as the Phase 9 tap does) or from the pushed copy of the shop's own message.
- The owner's own hand-sent reply did not get through while the recorder was attached (nothing reached the buyer; nothing was pushed).
- **Without the debugger it works:** with ShopDesk in normal mode, the "cubewin" chat opened with no prompt, and a reply typed in Seller Center's chat panel was delivered to the buyer account.
- **The shop's own replies are pushed back** through the chat worker within seconds (`send_by_yourself: true`), with Shopee's message ID. ShopDesk's Phase 9 listener stored it as `seller_human`. This is how ShopDesk sees the owner answering from the phone or Seller Center, and it's the natural **send confirmation**: after sending, wait for the pushed copy of our own message.

### The send request (captured in-page, 2026-12-21)

Captured by the dev-only in-page chat probe (`SHOPDESK_CHAT_PROBE`, shapes only, no debugger) while a reply was sent to our buyer account from Seller Center's chat panel:

- `POST /webchat/api/v1.2/mini/messages`, query `_uid, _v, csrf_token, SPC_CDS_CHAT, x-shop-region, _api_source, uuid`.
- Headers: `Authorization`, `x-shop-region`, **`af-ac-enc-dat`, `x-sz-sdk-version`, `x-sap-ri`, `x-sap-sec`, `af-ac-enc-sz-token`**.
- Body: `request_id, to_id, type:"text", content{text, uid}, shop_id, chat_send_option{force_send_cancel_order_warning, comply_cancel_order_warning}, source_content{}, entry_point, choice_info{real_shop_id}, biz_id, conversation_id, source:"minichat", re_policy{dfp_access_f}`.
- Response 200: `id, request_id, to_id, type, content{text, vid}, conversation_id, created_timestamp, created_at, source_content, source_type, message_option, to_id_status, msg_tag{…}, waring_tip_types` (fixture: `test/fixtures/shopee/send-response.json`).

**So sending is signed** with Shopee's anti-bot headers and a device fingerprint, like the order list. Shopee's chat module adds these through its own signing fetcher. ShopDesk never forges them. Reading calls (`conversations`, `conversations/<id>/messages`, `conversation/open`, `user/sync`) are **not** signed; only `messages`, `chat_preview/detail` and `conversation/top_banner` are.

### Chat layout (read-only snapshot, 2026-12-21)

Shopee's class names are hashed (CSS modules) and change between builds, so ShopDesk finds elements by **placeholder text, buyer-name text and a few library class names** (`shopee-react-*`, `ReactVirtualized__*`):

| Element | Seller Center chat panel | Full Webchat page (`/new-webchat/conversations`) |
|---|---|---|
| Search box | `input[placeholder="Tìm theo tên khách hàng"]` | `input[placeholder="Tìm kiếm"]` |
| Conversation in the list | element whose own text equals the buyer name, inside `.ReactVirtualized__List` | same |
| Open chat's buyer (header) | element whose own text equals the buyer name, inside `.shopee-react-dropdown` | same |
| Message box | `textarea[placeholder="Nhập nội dung tin nhắn"]` | same |

The Webchat page reopens the last chat. Sending (Phase 10) uses the full Webchat page in the shop's hidden worker page, so the chat is always open and no floating button is needed.

### Real sends (Task 5, 2026-12-21)

Checked on Kimcook in Duyệt hết, to our own buyer account only:

- A hand reply from Hộp thư and an approved template draft each reached the buyer **once**, were confirmed by
  Shopee's pushed copy within about 10 s, and were stored with Shopee's message id (one attempt each).
- The freshness check refused a draft written for an older question ("khách vừa nhắn thêm"); the next press,
  after the owner had seen the new messages, sent it. As designed.
- **The sender page must paint.** Webchat only draws its chat list after the page renders frames. A detached
  view, a view placed outside the window, or `capturePage` on either gives nothing: the search box is there,
  the conversation never appears (`chat_not_found`). A view inside the window covers ShopDesk. What works: a
  hidden `BrowserWindow` with **offscreen rendering** (`offscreen: true`, 1280×800, 10 fps). Shopee showed no
  verification with it.
- **A slow send opened a race.** Approving resolves the draft at once, but the reply lands ~10 s later. In
  between, the buyer's message was still the latest with no draft pending, so the template layer drafted the
  same answer again (and Claude could have been woken). Templates and the feed now skip a conversation while
  a reply to it is still in the outbox.
- After a restart, ShopDesk only knew chats seen since connecting: replying to an older chat failed with
  `chat_not_found` until the buyer wrote again. Fixed on 2026-12-22 (see Q4 / Q11).

## Q4 / Q11: Conversation list and history (2026-12-22)

Recorded in-page (no debugger) while opening only the cubewin chat; values never recorded, only shapes
and paging settings. Both calls are **unsigned**: just `Authorization: Bearer <token>` and
`x-shop-region`, unlike sends and the order list.

- **Session:** Seller Center's chat keeps `{ token, user: { uid, type } }` in `localStorage['mini-session']`
  (written by its own `POST /webchat/api/coreapi/v1.2/mini/login/sc`). Every chat call adds `_uid`,
  `csrf_token` (cookie `CTOKEN`), `SPC_CDS_CHAT` (cookie), `x-shop-region=VN`, `_api_source=sc`.
  ShopDesk reads these inside the page (`chat-api.ts`) and never returns them; it never logs the chat in.
- **List:** `POST /webchat/api/v1.2/mini/conversations`, body
  `{ next_timestamp_nano: '', direction: 'older', biz_id: 0, on_message_received: true }`. Answer: an
  array (`id, to_id, to_name, to_shop_id, shop_id, unread_count, latest_message_from_id,
  last_message_time_nano, next_timestamp_nano, official_chat, …`). Kimcook's first page had 20.
- **History:** `GET /webchat/api/v1.2/mini/conversations/<id>/messages?shop_id&offset=0&limit=20&direction=older&biz_id=0&on_message_received=true`.
  Answer: an array of messages, newest first, with no `send_by_yourself`.
- **Who sent it:** Shopee's chat code counts a message as the shop's when `to_shop_id` differs from the
  conversation's shop (ours). A message's own `shop_id` is **not** reliable for this: on Kimcook, a check
  that required it to equal our shop failed on real history.
- **Never called by ShopDesk:** `conversation/open`, `conversation/enter`, `conversation/exit`, `read`,
  `login` (they change state on Shopee). `chat-api.ts` refuses those paths.
- **Real check (2026-12-22):** after a restart, ShopDesk listed 20 Kimcook conversations and stored 101
  history messages. The cubewin chat gained the 4 messages ShopDesk had never seen (test 1, test 2,
  product card, sticker), all as the buyer; the shop's replies as the shop's.
- **Not known yet:** `offset` paging past 20 messages and `next_timestamp_nano` paging past the first page;
  how a Shopee holiday auto-reply looks in history (only `faq_info.is_faq_reply` /
  `msg_tag.is_chatbot_session` mark the bot today); whether `to_shop_id` on a listed conversation reliably
  tells another shop from a buyer (see below).
- **Reply after restart (2026-12-22):** the connector now knows the chat, but the chat-box sender failed
  twice with `chat_not_found`. Cause: Seller Center's chat page changed. The default "Đang Phục Vụ Hôm
  Nay" list is grouped ("Đã trả lời", "Khách hỏi chưa mua") and search results show under "Khách Hàng";
  neither is inside `.ReactVirtualized__List` any more (only the "Tất cả cuộc trò chuyện" tab still is).
  The sender now also accepts the exact buyer name in the search box's column, below it. Header
  (`.shopee-react-dropdown`) and message box (placeholder "Nhập nội dung tin nhắn") are unchanged.
  Checked read-only in the visible Kimcook window, then a real reply to cubewin after restart went out
  once and was confirmed by Shopee's pushed copy (2026-12-22).
- **Reply refused with `layout_changed` (2026-12-29):** the first reply sent from the installed app.
  The page's own cached files date the steps: buyer searched at 11:25:06.8, chat opened at 07.6, refused at
  08.5, so only the message box was not found. Webchat's `input-field` module draws the box with **no
  placeholder** while the assistant serves the buyer (`chatbotServingToggle` = `show_paused`), under the notice
  "Trợ lý Chat AI đang hỗ trợ phản hồi Người mua. Shop phản hồi trực tiếp để tiếp quản cuộc trò chuyện nhé."
  This is the likely cause: that the assistant was serving this very chat was not seen on screen. A box drawn
  late would fail the same way, as the sender looked only once. It now takes the one unnamed box when that
  notice shows, waits up to 8 s for the box, and logs the step it stopped at. Not yet checked with a real send.
- **Search box placeholder:** "Tìm kiếm" only with the default filter and region; otherwise Webchat uses the
  filter's name ("Tìm kiếm khách hàng", …) or "Tìm kiếm <region>". The hidden page stays on the defaults.
- **Other shops in the list:** Kimcook's list includes other brands' shops (promotions). The connector
  doesn't mark any chat `non_buyer` yet, so they count as buyers waiting for a reply (also true for live
  pushes). Backfilled chats never wake Claude (only live messages do).

## Open questions

- Q4: answered (see Q4 / Q11).
- Q6: does a reply sent from the Seller phone app arrive as `send_by_yourself: true`?
- Q7: answered (signed; replies are typed into the chat box, see Phase 10 findings).
- Q11: answered for the first page of chats and 20 messages each (see Q4 / Q11); deeper paging open.
- Q13 (answered 2026-12-22): the conversation list's `user_role` / `opposite_user_role`. A census of Kimcook's
  20 chats (dev probe, ids and small status fields only) had every buyer chat at 2 / 1 (we sell, they buy) and
  every other shop's promotion, voucher or rating card, and every growth-service spam chat at 0 / 0. ShopDesk
  marks 0 / 0 as `non_buyer` (handled, never answered); any other pair stays a buyer's chat. Checked on
  Kimcook: 16 non-buyer, 4 buyer chats. Live pushes don't carry roles, so a push from a chat ShopDesk
  hasn't seen is held until one list read labels it (delivered as a buyer's if the list can't be read).
- Q12: multi-line replies through the chat box (Enter sends; a line break needs Shift+Enter, untested).
- Q8: order details (the list is signed; see Phase 9 findings). Q9: answered.
- Q10: limits and warnings.
- Q14: key-metrics answers an unsigned request (2026-12-22). Still open: is `sales` in đồng? Needs a shop with real sales today.

## Orders, read by ShopDesk (2026-12-29)

From Seller Center's public scripts (`order-list` module, `sc-external-package`) and one order read through Shop Manager's read-only call:

- **Shopee's list of signed calls** (`policyurl` in `sc-external-package`) has `order/search_order_list_index` and `order/get_order_list_card_list`, but **not** `order/get_one_order`. `settings/reply_shop_rating` is on it; reading ratings is not.
- **`GET /api/v3/order/get_one_order`** has everything ShopDesk shows: `order_sn`, `create_time` (seconds), `total_price` (VND string, not multiplied), `order_items[]` (`amount`, `order_price`, `product.name`, `item_model.name`, `item_model.sku`), `buyer_user.user_id` (the id chats use as `to_id`), `list_type`, `logistics_status`, `status_info.status` (the label Seller Center shows). No tracking number.
- **`list_type`** has names in Shopee's own chat scripts: 3 COMPLETED, 4 CANCELLED, 7 TOSHIP, 8 TORECEIVE, 9 TOPAY, 10 TOSHIP_UNPROCESSED, 11 TOSHIP_PROCESSED, 12 RETURN. `logistics_status` 5 is LOGISTICS_DELIVERY_DONE.
- **The order page** (`/portal/sale/order`, `?type=unpaid|toship|shipping|completed|cancelled`) draws each order as `<a data-testid="order-item" href="/portal/sale/order/<order id>">`, 40 to a page. An empty tab shows `.empty-order-wrapper`; so does a server error, with `.server-error` inside it. So the order numbers are plain links: no signature, no listening to the page's calls.
- **Sorting:** `?sortBy=create_date_desc` (or `_asc`) wins over the last sort chosen in that session, which Seller Center remembers, and over its default for Vietnam (confirmation date). ShopDesk always passes it. The page number is not in the address, so ShopDesk reads a long tab from both ends: up to 80 orders. Beyond that the ones in the middle are not read.
- **Checked on real shops (2026-12-29 and 30):** in ShopDesk's own window `get_one_order` answers without a signature and the hidden page draws the cards. 22 orders ShopDesk read itself were compared with Shop Manager's: every order number and every quantity was the same.
- **`status_info` is left out** of nearly every order in `list_type` 7 (to ship) and 4 (cancelled), about 450 of the 1,134 orders of December. `list_type` alone says the status, so its label is optional.
- **SKU:** `item_model.sku` is the size's own. `product.sku` is the whole product's, so it says which goods were sold only where `item_model.name` is empty. A third or so of the lines have neither.
- **Totals:** `total_price` is what the buyer pays after the shop's vouchers, before and after payout. Shop Manager shows the same until an order is paid out, then the price before vouchers. So finished orders read by ShopDesk itself can show a lower total than they did through Shop Manager.
- **Sales** (2026-12-30): `total_price` also leaves out Shopee's own vouchers, which Shopee pays the shop for, and includes the buyer's delivery fee. The lines, `order_price` × `amount`, add up to Shopee's `merchant_subtotal`: the same to the đồng over 151 orders. That is an order's `sales`, and revenue, profit and payout checks use it. The shop's own voucher is not in this answer, so it is not taken off.

## What Shopee takes off an order (2026-12-30)

From Seller Center's public `finance` module and about 55 orders of three real shops (paid out, on their way, cancelled, returned):

- **`POST /api/v4/accounting/pc/seller_income/income_detail/get_order_income_components`** is what the order page's "Doanh thu đơn hàng" box asks. Body: `order_id` (number) or `order_sn` (the code buyers see), and `components`: 2 is the shop's income, 5 its later adjustments. It isn't on Shopee's list of signed calls, and answers without a signature.
- **Amounts** are đồng × 100,000, negative when taken from the shop.
- **`order_info.order_id`** is the number the order's detail call asks for, so an order stored without it can be read again in full.
- **`order_info.released_time`** (seconds) is when Shopee paid. 0: not yet, and the amounts are Shopee's forecast.
- **`seller_income_breakdown.breakdown[]`** are groups with a `field_name`, each with its lines in `sub_breakdown[]`. The lines add up to their group, and the groups to `ESCROW_AMOUNT`, what Shopee pays. That held for every order that was paid out; one order still on its way back didn't add up.

| Group | Lines seen |
|---|---|
| `MERCHANDISE_SUBTOTAL` | `PRODUCT_PRICE`, `REFUND_AMOUNT` |
| `SHIPPING_SUBTOTAL` | `SHIPPING_FEE_PAID_BY_BUYER`, `ACTUAL_SHIPPING_FEE`, `SHIPPING_REBATE_FROM_SHOPEE`, `REVERSE_SHIPPING_FEE`, `RETURN_TO_SELLER_SHIPPING_FEE`, `RSF_SELLER_PROTECTION_FEE_CLAIM_AMOUNT` (PiShip pays the return) |
| `REBATE_AND_VOUCHER` | `VOUCHER_DISCOUNT_FROM_SELLER` (the shop's own voucher) |
| `FEES_AND_CHARGES` | `COMMISSION_FEE`, `SERVICE_FEE`, `TRANSACTION_FEE`, `AMS_COMMISSION_FEE` (affiliates), `SELLER_PROTECTION_FEE` (PiShip) |
| `TAX_SUBTOTAL` | `VAT_WHT_AMOUNT`, `PIT_WHT_AMOUNT` |
| `VALUE_ADDED_SERVICES_SUBTOTAL` | none |

- **`adjustment_info.components[]`** are changes after the payment, such as a return: `date`, `adj_complete_date` (seconds, as text), `adjustment_amount` and `adjustment_breakdown[]`, the same lines without groups. They add up too. How one that isn't complete looks hasn't been seen.
- An order code that doesn't exist answers `code` 30000.
- **The older `income_transaction_history_detail`** has the same fees, but its tax fields are 0 where the shop was charged tax.

## Returns and failed deliveries (2026-12-30)

From Seller Center's public return module and view-only reads of real shops. Order status hides returns: a returned order reads as completed or cancelled.

- **`POST /api/v4/seller_center/return/return_list/get_exceptional_case_list`** fills "Trả hàng/Hoàn tiền/Hủy" (`/portal/sale/returnrefundcancel`). It answers without a signature. Body: `language`, `platform_type` `sc`, `flow_tab` 1, `case_tab`, `sorting_field`, `is_reverse_sorting_order`, `page_number` (from 1), `page_size` (the page asks for 40).
- **`case_tab`** 1: returns (`entity_type` 2). 2: cancelled orders (1). 3: failed deliveries (3). **`sorting_field`** 1: by deadline, those that wait for the shop first. 2: by request date, newest first. 3: by refund.
- **`error`** 0 is success. Rows are in `data.exceptional_case_list[]`, the number of all of them in `data.total`.
- **A row:** `order_sn`; `return_id` and `return_sn` (0 and empty for a failed delivery); `product_items[]` with `amount` and `returned_amount`, and `model.name`, empty for a product without sizes and missing (`model` is `{}`) for a size that is no longer in the listing; `display_refund_amount` in đồng as text (`"150000.00"`); `display_compensation_amount` (`"-"` when none); `request_reason_text`, `request_solution_text`; `seller_action_due_date` (seconds, 0 when none). When the return was asked for isn't in it.
- **The stage** is `header.status_text_key`, always `return_status_text-v2-seller_request_status-seller_request_status_` and one of: `return` (the buyer is sending it), `validation` (the shop has to check the goods), `seller_review`, `dispute`, `shopee_review`, `request_refunded`, `request_cancelled`, `request_period_ended`, `request_rejected`, `dispute_rejected`, `dispute_aprroved` (Shopee's spelling), `claim_under_review`, `claim_approved`, `claim_rejected`, `compensation_credited`.
- **`forward_logistics_info` and `reverse_logistics_info`:** `aggregated_logistics_status` 0 none, 4 delivered, 5 delivery failed, 6 pick-up failed, with `latest_logistics_status_update_time` (seconds). Reverse 4 means that the carrier says the shop has the goods.
- **One order can have two rows**, such as a return and a failed delivery.
- **Deadlines seen:** about 48 hours after the goods are back for a return, about 7 days for a failed delivery.
- **Wallet and income pages** ask for the shop's password. ShopDesk never enters it or goes around it.

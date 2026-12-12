# Sapo inbox (Chat OmniAI): layout and transport recon

- **Date:** 2026-12-12
- **Scope:** read-only recon of the Sapo web inbox for the Sapo inbox autopilot (`feat/sapo-autopilot`). Nothing was sent, tagged or assigned. Only the conversation in the opening link was viewed; no other conversation was opened.
- **Evidence levels** used below:
  - **[seen]** checked visually in the logged-in Chrome session (screenshots)
  - **[bundle]** read from Sapo's public JS bundle, not yet confirmed on live traffic
  - **[open]** not known yet
- **Screenshots:** `spikes/sapo-recon/captures/*.png|jpg`. They show real buyers, so that folder is git-ignored (`spikes/**/captures/`) and stays on this Mac. File names are listed in §8.

## 1. Where the inbox lives

| | |
|---|---|
| Admin URL [seen] | `https://<store>.mysapo.net/admin/apps/social-channel/social/all?conversationId=<id>&tenant=<store>.mysapo.net` |
| Admin shell [seen] | Sapo admin (React). Left menu → **Chat OmniAI**. The shell only hosts the app. |
| The real app [seen] | A **cross-origin iframe** `iframe[name="app-iframe"]` with origin **`https://sapo-socials.sapoapps.vn`**, path `/social/all`, query `conversationId, hmac, store, embedded=1, tenant, beta, timestamp`. The admin gets the session from `POST /admin/apps/2156/generate_session_token.json` (app id 2156). |
| Top-level guard [seen] | Opening the iframe URL as a top-level page redirects back into the admin shell, so the app only runs inside the iframe. |
| App stack [bundle] | React + Redux, with jQuery/Bootstrap 4 widgets around it. Bundles: `https://social.dktcdn.net/fpage/static/js/social-vendor.bundle.js` and `social-main.bundle.js` (`?v=<build>`), CSS `social-styles.css`. The bundles are public (CORS allows fetching them). |
| REST base [bundle] | `https://sapo-socials.sapoapps.vn/api` (staging: `sapo-socials-staging.sapoapps.vn/api`) |

**What this means for the extension**
- Content scripts must match `https://sapo-socials.sapoapps.vn/*` with `all_frames: true`. The admin frame has no chat DOM.
- To hook the live feed, a `world: "MAIN"` script must run at `document_start` in that frame, before the app creates its socket.
- Browser-automation tools that only see the top frame (Claude in Chrome's `read_page`, `javascript_tool` and network log) **cannot see inside the iframe**. That is the main limit of this recon (§7).

## 2. Screen layout [seen]

```
┌ top nav: Chat OmniAI | Hội thoại (badge) | Đơn hàng | Công cụ AI | Bài viết | Báo cáo | Cấu hình | Hỗ trợ | ⚡ | [page picker "Đã chọn N trang"] ┐
├ icon rail ┬ conversation list ──────┬ chat pane ───────────────────────────┬ right panel ─────────────┤
│ (inbox,   │ [Tìm kiếm] [Lọc nhãn ▾] │ header: buyer · "Đã xem bởi …" · tools│ Thông tin|Sản phẩm|Voucher│
│ mail,     │ ⇅  ✓✓                   │ "Tin nhắn trên: <shop logo> SHOP"    │ buyer, phone (masked)     │
│ comments, │ [Tất cả]          funnel│ message thread                        │ Ghi chú (notes)           │
│ calls, …) │ rows …                  │ tag bar                               │ Địa chỉ (masked)          │
│           │                         │ composer                              │ Đơn hàng (order cards)    │
└───────────┴─────────────────────────┴───────────────────────────────────────┴───────────────────────────┘
```

### 2.1 Page (shop) picker: "Đã chọn N trang"
- Opens a "Chọn trang hiển thị" panel with search ("Tìm kiếm theo tên, ID"), platform chips (**Facebook, Zalo, Tiktok, Shopee, Tiktok Shop**), "Chọn tất cả", and one row per connected page: checkbox, logo with a platform badge, page name, page ID or handle, and an unread count.
- This store has 9 connected pages. **5 are selected**: 3 Shopee shops and 2 TikTok shops. The other 4 (Facebook pages and one Zalo account) are not selected.
- **The list only shows conversations of the selected pages.** The extension will only see those pages, so the shop set it covers is chosen here.

### 2.2 Conversation list
- **Pinned system row** "Sapo - Cập nhật mới" at the top. It is not a customer, so ignore it.
- **Row content:**
  - avatar with a **platform badge** at the bottom right (Shopee: orange bag; TikTok: black note)
  - line 1: **shop logo chip** › buyer username
  - line 2: snippet. When the shop sent the last message, it starts with ↩ `SHOP NAME:`. Non-text messages show as `[Ảnh]`, `[product]`, `[Thông tin khuyến mãi]`, `[Không xác định]`.
  - right side: time (`HH:MM` today, `DD/MM` older), and a small chat-bubble icon
- **Unread:** light-blue row background plus a **red dot** on the avatar's top right.
- **Selected:** grey background and a blue bar on the left edge.
- **Bubble icon colour:** orange or grey. It probably means "waiting for a shop reply" versus seen or replied **[open]**.
- **Live updates:** new rows moved to the top while I watched, with no reload.
- **Controls:** search, **Lọc nhãn** (filter by tag), sort ⇅, mark all read ✓✓, **Tất cả** tab, filter funnel.

### 2.3 Chat pane
- **Header:** buyer name, "Đã xem bởi <staff> - <date time>" (opening a chat marks it seen by the logged-in staff member), link, history and cake icons, and action buttons (assign, task list with a badge, mail, more).
- **"Tin nhắn trên: <logo> SHOP NAME"** names the shop this conversation belongs to. It is the reliable **shop** label for the open chat.
- **Thread:**
  - **Buyer messages:** left-aligned white bubbles with the buyer's avatar.
  - **Shop messages:** right-aligned blue bubbles, with a footer "Được gửi bởi: SHOP NAME" (or the staff member's name).
  - **Platform/system cards:**
    - "Chat với Người bán" (chat start)
    - "Lịch sử Hỏi - Đáp", Shopee's FAQ card, marked "Nội dung do Shopee gửi — chỉ xem". These are platform-bot content, not the buyer.
    - the shop's auto-greeting (a blue bubble)
    - **product cards** (image, name, price range "Giá: 100,000đ - 220,000đ")
- **Tag bar** above the composer: **Quan tâm, Tư vấn, Đã chốt, Gửi hàng, AI, AI gợi ý, NV phản hồi, (+)**. These tag the conversation, so the extension must never click them.
- **Composer:**
  - placeholder **"Nhập tin nhắn, /câu trả lời mẫu, @gửi ảnh"**: `/` opens quick replies (câu trả lời mẫu), `@` sends an image
  - left: ⊕ more, 📎 attach, 🖼 image library; right: sticker, emoji, and a quick-reply/AI icon
  - **No visible send button.** Enter probably sends and Shift+Enter makes a new line **[open, must verify]**.

### 2.4 Right panel
- Tabs: **Thông tin** (info), **Sản phẩm** (products), **Voucher**.
- Buyer: name and phone ("Số điện …", masked).
- **Ghi chú (n)** notes, with the F6 shortcut.
- **Địa chỉ:** the masked shipping address.
- **Đơn hàng** (with a "Cập nhật" refresh button). Each order card has:
  - the order code (for example `2612…`), date and time, and a **status badge** such as "Chờ lấy hàng (Chưa xử lý)" or "Đơn hủy"
  - Tổng tiền, Đã thanh toán, Còn phải trả
  - a "Gửi chi tiết đơn" button (sends order details to the buyer: **never click it**)
- **Ảnh/Video (n).**

This is where `order_info` can be read when it is visible.

## 3. Realtime feed: how new messages arrive [bundle]

Sapo pushes updates over **Socket.IO** (client v3/v4 protocol, from `social-vendor.bundle.js`).

- **Creation:** Redux middleware creates the socket on app start with `io(<url>, { path, reconnection: true, reconnectionDelay: 1000, secure: true, query: { tabId } })`. `tabId` comes from `sessionStorage["social_socket_tab_id"]`. The socket is kept at Redux `state.live.socket`.
  - The server URL and path are minified constants that I couldn't resolve statically **[open]**.
- **Auth:** after connecting, the client emits `update_socket_auth_info` with `{pages:[{id, facebookPageName, channelPageId, facebookPageId}], tenant:{alias}, user:{id}, token}`. The server answers `update_socket_auth_info_succeeded`.
- **Main server → client event:** `social_notification`. Its payload is a **JSON string** (or the literal `"Welcome"`), parsed and dispatched on `type`. The types that matter here:

  | `type` | Meaning |
  |---|---|
  | **`new_update_inbox_msg`** | **New inbox message(s).** This is what we need to detect. |
  | `post_inbox_msg` | Result or echo of a message the shop sent (`id_fake`, `message_id`, `status`, `conversation_id`, `message`, `date`, `admin_reply`, `facebook_exception_message`). Use it to **confirm delivery** of our send. |
  | `update_conversation` | Conversation metadata changed. |
  | `update_order`, `update_detail_order` | Order changes. |
  | `update_customer_info` | Phone or customer info. |
  | `sapobot_message` | Sapo's own bot message. |
  | `conversation` | Assign or unassign. |
  | others | `broadcast_message`, `update_comment`, `new_update_comment`, `hide_comment`, `upload_file_success`, `reload_message_success`, `private_reply_success`, `post_inbox_file`, `comment_export_excel`, … (ignored) |

- **Other server events:** `notification_typing`, `clear_notification_typing`, `notification_watched`, `notification_note`, `notification_order`, `order_updated`, `order_cancellation`, `receive_order_transaction`, `notification_update_tag`, `notification_delete_tag`, `notification_delete_phone`, `social_free`, `debug_mode`.
- **Client → server emits:** `typing`, `watched`, `on_screen`, `note`, `updateTag`, `deleteTag`, `createOrder`, `update_socket_auth_info`, `feLoaded`, `debug_log`.
  - Our hook must be **passive**: read incoming frames only and never emit.
- **`new_update_inbox_msg` payload shape.** These are the fields the app's handler reads; the values aren't confirmed yet.

  ```jsonc
  {
    "type": "new_update_inbox_msg",
    "conversation": {
      "id": "<sapo conversation id>",           // = conversationId in the URL
      "page_id": "<sapo page id>",              // which connected shop/page
      "facebook_page_id": "<channel page id>",  // legacy name, used for every channel
      "facebook_user_id": "<buyer id>",
      "facebook_user_name": "<buyer name>",
      "account_name": "<page/shop name>",
      "channel_type": "shopee | tiktok_shop | tiktok | lazada | zalo | facebook | …",
      "unread": true, "unread_count": 1, "replied": false,
      "has_orders": false, "has_phone_numbers": false,
      "modified_on": 0
    },
    "extra_data": { "tags": [], "facebook_profile_picture": "…" },
    "messages": [{
      "id": "…", "content": "<text>", "type": "text | call | referral | …",
      "facebook_sender_id": "…",               // == conversation.facebook_page_id → sent by the shop
      "facebook_message_id": "…", "facebook_conversation_id": "…",
      "facebook_created_on": 0, "channel_created_on": 0,
      "attachments_raw_json": "…", "status": "…", "channel_type": "…", "reactions": []
    }],
    "message_metadata": { "total": 0, "session": "…" }
  }
  ```

  - **Shop or buyer:** Sapo computes `is_page_message = message.facebook_sender_id === conversation.facebook_page_id`.
  - Sapo drops events for pages outside the user's "role scope" and for unselected pages.
- **Ignore:** the bundle also contains a Facebook MQTT-over-WebSocket client (`wss://edge-chat.facebook.com/chat`), used only for Facebook personal accounts. Sapo's support widget opens an unrelated SSE stream (`realtime.cloud.gist.build`).

## 4. Sending a reply

- **[bundle]** The text-send action that posts `SEND_MESSAGE_TEXT` via `window.top.postMessage` is only for Sapo's own "Sapo GO" Chrome extension (Facebook personal). It is **not** the Shopee/TikTok path.
- **[bundle]** REST paths that look like send endpoints: `/api/messages`, `/api/conversations/messages`, `/api/conversations/{id}/messages`, `/api/message_systems`.
- **[open]** I haven't captured the real request sent when a staff member presses Enter on a Shopee or TikTok conversation. It needs live capture inside the iframe (§7).
- **Our approach doesn't depend on it.** The extension types into the composer and presses Enter, like a person. Delivery is then confirmed by the `post_inbox_msg` echo (or a new right-aligned bubble) for that `conversation_id`.

## 5. Selectors

The bundle uses almost **no `data-*` or `aria-*` attributes** on chat elements. It has `data-tip`/`data-for` tooltips and Bootstrap `data-toggle`, and that's all. Class names are hand-written and readable, not hashed (no CSS modules), so they are reasonably stable.

The class names below appear in the bundle near the chat code. **None is verified against the live DOM yet [open]**:

| Purpose | Candidate classes from the bundle |
|---|---|
| conversation list | `conversation-list-v2` |
| chat box | `chat_box_header`, `chat_box_body`, `chat_box_content` |
| message | `message-div`, `message-content`, `message-time`, `sender`, `sender-avatar`, `page-message-text`, `seller-reply`, `reply-message`, `reply-message-content`, `message-error` |
| customer | `customer-name`, `customer-avatar`, `customer-info` |
| composer / send | `send-icon-wrapper`, `content-input-wrapper`, `input-wrapper` |
| typing indicator | `typing-load-conv` |

Text anchors are stable and visible: the composer placeholder "Nhập tin nhắn, /câu trả lời mẫu, @gửi ảnh", "Tin nhắn trên:", "Được gửi bởi:", and the right-panel headings "Đơn hàng" and "Địa chỉ". They make good **fallback locators** and **sanity checks** (for example, refuse to type if the header shop name ≠ the target shop).

## 6. Behaviour notes that affect the design

- **Opening a conversation marks it seen** ("Đã xem bởi <staff>", plus a `watched` emit). Detection must come from the socket feed, **not** from clicking through chats. The extension should only open a chat to send an approved reply.
- **Sapo has its own AI and automation:** "Công cụ AI", the "AI" and "AI gợi ý" tags, the "NV phản hồi" tag, shop auto-greetings, and Sapo bot (`sapobot_message`). If any Sapo auto-reply is on, it can double-reply alongside us. Check **Cấu hình → auto-reply** before going live **[open]**.
- **Shopee FAQ cards and greetings** are platform or system content and must not count as buyer messages. This maps to ShopDesk's existing `platform_bot` sender.
- **Shop identity:** in events, `conversation.page_id` / `account_name` / `channel_type`; in the DOM, the "Tin nhắn trên:" line. Two pages can have the **same display name** on different platforms (for example a Shopee and a TikTok shop with the same name), so key on `page_id`, never on the name.

## 7. Limits of this recon and how to close them

The Claude in Chrome tools only reach the **top admin frame**. The chat app is a cross-origin iframe, so its DOM, console and network (including the Socket.IO frames and the send request) were **not observable**. Everything in §3–§5 marked [bundle] still needs checking against live data.

To close the gap without sending anything, either:

1. **A read-only recon extension** in `spikes/sapo-recon/` (throwaway, like `spikes/shopee-recon`):
   - MV3, a content script in `sapo-socials.sapoapps.vn` frames
   - wraps `WebSocket` in the page to **log** incoming Socket.IO frames, and outlines the chat DOM (tags, classes, text anchors)
   - writes to a local recorder on `127.0.0.1` into `captures/` (git-ignored)
   - it emits nothing and clicks nothing
   - you load it once with **chrome://extensions → Developer mode → Load unpacked**. The real extension needs the same step later.
2. **A separate recon browser** (Electron or Playwright with its own profile, like `spikes/shopee-recon`) that records CDP network and WebSocket frames, including out-of-process iframes. You would log in to Sapo once in that window.

The send request (§4) can only be captured when a human sends a message. Optionally, have the recorder running while you send one normal reply yourself.

## 8. Screenshot index (local only, `spikes/sapo-recon/captures/`)

| File | Shows |
|---|---|
| `00-admin-shell-loading.jpg` | Admin shell before the iframe renders |
| `01-inbox-full.jpg` | Whole inbox: list, open chat, right panel |
| `02-top-nav.png` | Top navigation |
| `03-conversation-list.png` | Rows: unread, selected, platform badges, shop chip |
| `04-chat-header.png` | Chat header and "Tin nhắn trên:" shop line |
| `05-tags-and-composer.png` | Tag bar and composer |
| `06-shop-picker-open.jpg`, `07-shop-picker-list.png` | Page (shop) picker with platform chips |
| `08-message-thread.png` | Buyer and shop bubbles, FAQ card, product card |
| `09-right-panel.png` | Buyer info, address, order cards with status |

## 9. Open questions

1. Live `new_update_inbox_msg` frames: confirm field names, `channel_type` values for Shopee and TikTok Shop, and how images, product cards and order cards appear in `messages[]`.
2. The Socket.IO server URL and path, and whether the socket lives in the iframe (expected) or in a worker.
3. The real DOM: selectors for the composer (textarea or contenteditable?), the send trigger (Enter or an icon), the active conversation id, message bubbles, and order cards.
4. The send request and its echo for Shopee and TikTok Shop, and any per-platform send restriction Sapo shows (for example Shopee's reply window).
5. What the orange or grey bubble icon in the list means.
6. Whether any Sapo auto-reply or AI-reply feature is on for these pages.

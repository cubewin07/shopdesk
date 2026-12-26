# Shopee: load older chats (follow-up to Phase 10)

**Goal:** After ShopDesk starts, Hộp thư shows Kimcook's existing conversations with their recent
history, and a reply to an older chat works (no more `chat_not_found` until the buyer writes again).

**Why it's possible:** Seller Center's chat panel loads the list and history with two plain chat API
calls (recorded 2026-12-22, `docs/platforms/shopee.md` → Q4). Unlike sending and the order list,
they carry no anti-bot signature, only the chat login token Seller Center keeps in the page.

## Facts this builds on (from the recording and Shopee's own chat code)

- **Conversation list:** `POST /webchat/api/v1.2/mini/conversations`, body
  `{ next_timestamp_nano: '', direction: 'older', biz_id: 0, on_message_received: true }`.
  Answer: an array of conversations (`id`, `to_id`, `to_name`, `shop_id`, `unread_count`,
  `latest_message_from_id`, `last_message_time_nano`, …).
- **History:** `GET /webchat/api/v1.2/mini/conversations/<id>/messages` with
  `shop_id, offset=0, limit=20, direction=older, biz_id=0, on_message_received=true`. Answer: an array
  of messages (`id`, `conversation_id`, `shop_id`, `from_id`, `to_id`, `to_shop_id`, `type`,
  `content`, `created_timestamp`, `faq_info`, `msg_tag`, …). There is no `send_by_yourself`.
- **Who sent a history message:** Shopee's chat code treats a message as the shop's own when
  `to_shop_id !== shop_id` (the conversation's shop). ShopDesk uses the same rule.
- **Every chat call** adds `_uid` (from the page's `mini-session`), `csrf_token` (cookie `CTOKEN`),
  `SPC_CDS_CHAT` (cookie), `x-shop-region`, `_api_source=sc` to the query, and the headers
  `Authorization: Bearer <mini-session token>` and `x-shop-region`.
- **Never called:** `conversation/open`, `conversation/enter`, `read`, `login`. Those change state on
  Shopee (opened / read). ShopDesk only reads.

## Tasks

- [x] **1. In-page chat fetch** (`src/connectors/shopee/chat-api.ts`): one self-contained script that
  reads the token and session values inside the page and returns only `{ status, json }` or
  `{ error }`. Paths limited to `/webchat/api/v1.2/mini/...`. No session in the page → `no_chat_session`,
  never a login. Tests: token and cookies never come back; bad paths refused; missing session reported.
- [x] **2. Mappers** (`src/connectors/shopee/history.ts`) with sanitized fixtures
  (`test/fixtures/shopee/conversation-list.json`, `history.json`): conversation list → `Conversation`,
  history → `Message` (buyer / seller / Shopee bot by the rule above). Anything missing a field we rely
  on → mismatch, never a guess.
- [x] **3. Wire into `ShopeeConnector`:** `listConversations` asks Shopee (one page, own shop only) and
  merges with what pushes delivered; `getMessages` asks for one page of history (≤ 20), paced, and
  merges by message ID. A mismatch emits `connector.error`; a missing chat session or network failure
  falls back to what pushes delivered and logs once. Fetched conversations are remembered, so
  `sendText` finds older chats.
- [x] **4. Real check on Kimcook (2026-12-22):** after a restart, 20 conversations and 101 history
  messages loaded; cubewin gained the 4 messages ShopDesk had never seen, labelled correctly. The first
  run failed safely (a message's own `shop_id` isn't our shop; fixed to Shopee's rule, shop marked
  degraded until then). A reply to cubewin right after the restart got past the connector (the chat was
  known) but **the chat-box step failed twice with `chat_not_found`**: searching "cubewin" in the hidden
  Seller Center chat page showed no result ShopDesk recognises. That step worked in Phase 10 and isn't
  touched here; it's a follow-up. Nothing reached the buyer; Kimcook is back in Chạy thử.
- [x] **5. Docs and checks:** `docs/platforms/shopee.md` Q4/Q11 answered; lint, typecheck, 1147 unit
  tests, 12/12 e2e.

## Not in this step

- Paging further back than one page of conversations and 20 messages per chat (`offset` paging is not
  recorded yet).
- Telling Shopee's holiday auto-reply apart from a human reply in history (only `faq_info` /
  `msg_tag.is_chatbot_session` mark a bot today).

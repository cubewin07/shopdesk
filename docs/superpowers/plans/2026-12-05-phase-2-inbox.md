# Phase 2: Inbox and Outbox Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (chosen by the user) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Every buyer message from every shop lands in one unified inbox. A person can reply from that inbox, and every reply goes through the outbox pipeline: content guard, freshness check, pacing, then send and confirm. Everything runs against the `fake` connector.

**Architecture:**
- **Pure core modules** (Electron-free):
  - `core/policy`: config plus the content guard
  - `core/inbox`: store, ingest and queries
  - `core/outbox`: freshness check, queue and processor
- **Main process:** a `ConnectorHost` attaches one connector per shop. It routes connector events into the inbox, routes outbox sends to the right connector, and turns `session.changed` into shop status.
- **Renderer:** the Inbox tab talks to main through typed IPC.

**Tech Stack:** as in Phase 1, plus `yaml` (policy config).

**Spec:** `docs/superpowers/specs/2026-12-05-shopdesk-design.md` §6.2 (events), §6.3 (data rules), §6.4 steps 2–5, §6.8 (Inbox), §6.9 (notifications)

## Global Constraints

- Phase 1 constraints still apply: no Electron in `src/core`, strict TypeScript, zod at every boundary, Vietnamese UI strings in `vi.ts`, and small commits (one or more per task).
- **Nothing calls `connector.sendText` except `OutboxProcessor`.**
- The guard **blocks and never rewrites** text. Blocked reasons are machine codes (`phone`, `url`, `email`, `banned_word`, `too_long`, `consecutive_limit`, `reply_window`), each with a Vietnamese label for the UI.
- Policy values live in `config/policy/platforms.yaml` and `config/policy/banned-words.yaml`. They are loaded with `?raw` and validated with zod, never hard-coded in TypeScript.
- Starting values, from third-party sources (to be verified in Phase 7):
  - Shopee: `maxLength: 600`, `maxConsecutiveSellerMessages: 5`, `replyWindowDays: 7`
  - TikTok Shop and Lazada: `maxLength: 1000`, `maxConsecutiveSellerMessages: 5`, `replyWindowDays: 7`
  - fake: same as Shopee
- `platform_bot` and `system` messages don't count as the shop replying (spec §6.3). `needs_reply` is true when the last non-bot, non-system message is from the buyer and the state is `open`.
- Pacing per shop: gap = random in `[minGapMs, maxGapMs]` (defaults 3000–8000) plus a typing delay of `40 ms × text length` (capped at 6000 ms). Time and randomness are injected so they can be tested.
- **Phase 2 rulings:**
  - The sensitivity gate is Phase 4 (Claude only).
  - Human replies from the inbox go through the guard, freshness check and pacing.
  - A blocked human reply is shown as an error in the composer, not escalated.

## Review Focus

1. **Duplicate events:** the same `message.received` delivered twice (backfill plus live) must create exactly one row. Tested in Task 2.
2. **A buyer writes while the operator is typing:** sending with an old `basedOnMessageId` returns `stale` and nothing is sent. Tested in Task 3.
3. **Phone numbers hidden with spaces or dots** (`0 9 0 1. 234. 567`) are blocked. A price like `129.000đ` or an order number like `#2781` is **not** blocked. Tested in Task 1.
4. **The connector fails to send:** retry up to 3 attempts with backoff, then mark `failed` and emit `outbox.failed`. Never mark it `sent`. Tested in Task 3.
5. **Removing a shop with queued messages:** its queue is dropped (marked `failed`, reason `shop_removed`) and nothing is sent afterwards. Tested in Task 4.

---

### Task 1: Policy config and content guard

**Files:**
- Create: `config/policy/platforms.yaml`, `config/policy/banned-words.yaml`, `src/core/policy/config.ts`, `src/core/policy/guard.ts`, `src/core/policy/normalize.ts`
- Test: `src/core/policy/guard.test.ts`

**Interfaces:**
- Produces:
  - `PlatformPolicy = { maxLength: number; maxConsecutiveSellerMessages: number; replyWindowDays: number; minGapMs: number; maxGapMs: number }`
  - `loadPolicy(): { platforms: Record<Platform, PlatformPolicy>; bannedWords: { common: string[]; byPlatform: Partial<Record<Platform, string[]>> } }`
  - `normalizeVi(s: string): string`: lowercase, strip diacritics (đ → d), collapse whitespace
  - `GuardReason = 'phone' | 'url' | 'email' | 'banned_word' | 'too_long' | 'consecutive_limit' | 'reply_window'`
  - `checkContent(input: { platform: Platform; text: string; sellerMessagesSinceBuyer: number; lastBuyerMessageAt: string | null; now: Date }): { ok: true } | { ok: false; reasons: GuardReason[]; matches: string[] }`

- [ ] **Step 1:** Write the failing tests:
  - **Blocks:** `0901234567`, `090 123 4567`, `0 9 0 1. 234. 567`, `+84 901 234 567`, `84901234567`, `https://x.vn`, `www.abc.com`, `shopabc.com`, `a@b.vn`, `nhắn zalo nhé`, `Zalo`, `inbox FB em`, `facebook.com/x`. Each case checks the expected reason.
  - **Allows:** `Dạ áo giá 129.000đ ạ`, `Đơn #2781 đang giao ạ`, `size 29 còn 5 cái ạ`, `Dạ em cảm ơn ạ`.
  - **Length:** `too_long` at 601 characters for Shopee; 600 is OK.
  - **Consecutive limit:** `consecutive_limit` when `sellerMessagesSinceBuyer` is 5 for Shopee; 4 is OK.
  - **Reply window:** `reply_window` when the last buyer message was 8 days ago, and when `lastBuyerMessageAt` is null; 6 days is OK.
  - Several reasons are all reported together.
- [ ] **Step 2:** Run `pnpm test src/core/policy`. Expected: FAIL.
- [ ] **Step 3:** Implement. Phone rule: after removing `[\s.\-()]` between digits, find `(\+?84|0)[35789]\d{8}`. Banned words are matched on `normalizeVi(text)` with word boundaries.
- [ ] **Step 4:** Run. Expected: PASS. Commit: `feat(core): policy config and content guard`.

### Task 2: Inbox store

**Files:**
- Create: `src/core/inbox/inbox-store.ts`
- Test: `src/core/inbox/inbox-store.test.ts`

**Interfaces:**
- Consumes: the Phase 1 tables `conversations` and `messages`; connector `Message` and `Conversation` types.
- Produces:
  - `class InboxStore { constructor(db) }` with:
    - `ingestConversation(shopId, c: Conversation): string` (returns the internal conversation ID; upsert by `(shop_id, platform_conversation_id)`)
    - `ingestMessage(shopId, m: Message, opts?: { origin?: 'observed' | 'sent_by_app' }): { conversationId: string; inserted: boolean }`
    - `markRead(conversationId)`
    - `setSender(shopId, platformMessageId, sender)`
    - `list(filter: InboxFilter): InboxItem[]`
    - `messages(conversationId, limit?): StoredMessage[]`
    - `get(conversationId): InboxItem | null`
    - `stats(conversationId): { lastBuyerMessageAt: string | null; sellerMessagesSinceBuyer: number; latestBuyerMessageId: string | null; latestMessageId: string | null }`
  - `InboxFilter = { view: 'all' | 'unread' | 'needs_reply'; shopId?: string; limit?: number }`
  - `InboxItem = { id; shopId; platformConversationId; buyerName; lastMessageAt; lastMessageFrom; lastText: string | null; unreadCount; needsReply; state }`
  - `StoredMessage = { id; platformMessageId; sender; kind; text; sentAt; origin }`
- `ingestMessage` creates the conversation if it's missing (buyer name defaults to the buyer ID). It updates `last_message_at`/`last_message_from` only if the message is newer, increments `unread_count` for buyer messages, and recomputes `needs_reply`.

- [ ] **Step 1:** Write the failing tests:
  - Ingesting the same message twice gives one row and `inserted: false` the second time. **(Review Focus 1.)**
  - A buyer message sets `needsReply` and `unreadCount` 1. A later `seller_human` message clears `needsReply`.
  - A later `platform_bot` message keeps `needsReply: true`.
  - An older message arriving late doesn't overwrite `lastMessageAt`.
  - `markRead` zeroes `unreadCount`.
  - `list({ view: 'needs_reply' })` and `list({ view: 'unread' })` filter, with the newest first. Shops are filtered by `shopId`, and soft-deleted shops are excluded.
  - `stats` counts seller messages since the last buyer message.
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement. **Step 4:** Run. Expected: PASS. Commit: `feat(core): inbox store with dedupe and needs_reply`.

### Task 3: Freshness check and outbox

**Files:**
- Create: `src/core/outbox/freshness.ts`, `src/core/outbox/outbox.ts`, `src/core/outbox/processor.ts`
- Test: `src/core/outbox/outbox.test.ts`, `src/core/outbox/processor.test.ts`

**Interfaces:**
- Consumes: `InboxStore.stats/get`, `checkContent`, `loadPolicy`, `EventBus`, `AuditLog`.
- Produces:
  - `isFresh(stats, basedOnMessageId: string | null): boolean`. It's fresh when `basedOnMessageId` equals `stats.latestMessageId` (nothing at all arrived since). If the conversation has no messages, null is fresh.
  - `class Outbox { constructor(deps: { db; inbox: InboxStore; bus: EventBus; audit: AuditLog; platformOf: (shopId) => Platform | null; now?: () => Date }); enqueue(req: { conversationId: string; text: string; origin: OutboxOrigin; basedOnMessageId: string | null }): EnqueueResult; next(shopId): OutboxItem | null; markSending(id); markSent(id, platformMessageId); markRetry(id, error); markFailed(id, reason); dropShop(shopId, reason) }`
  - `EnqueueResult = { status: 'queued'; id } | { status: 'blocked'; reasons: GuardReason[] } | { status: 'stale' } | { status: 'invalid'; error: string }`
  - `class OutboxProcessor { constructor(deps: { outbox; inbox; send: (shopId, platformConversationId, text) => Promise<SendResult>; policyFor: (shopId) => PlatformPolicy; sleep: (ms) => Promise<void>; random: () => number; maxAttempts?: number /* 3 */ }); kick(shopId): Promise<void> /* drains that shop's queue sequentially; concurrent kicks for one shop share one drain */ }`
  - `AppEvent` gains `{ type: 'inbox.updated'; conversationId: string; shopId: string }`, `{ type: 'outbox.sent'; id; conversationId }` and `{ type: 'outbox.failed'; id; conversationId; reason: string }`.
- `enqueue`:
  1. empty text → `invalid`
  2. guard check (using `stats`) → `blocked`, stored as a `blocked` row with `guard_result_json`
  3. `isFresh` false → `stale`, with no row
  4. otherwise `queued`

  Then audit `outbox.enqueue`.
- The processor runs a loop per item:
  1. `sleep(gap + typing)`
  2. **re-check freshness:** if a new buyer message arrived during the wait, mark failed with `stale`
  3. `send`
  4. if ok, `markSent` and `inbox.setSender(shop, platformMessageId, origin === 'human_app' || origin === 'owner_telegram' ? 'seller_human' : 'seller_ai')`
  5. otherwise retry with `sleep(2000 * attempt)` up to `maxAttempts`, then `markFailed`

- [ ] **Step 1:** Write the failing tests:
  - Enqueue with a phone number → `blocked`, with a row stored as `blocked`.
  - Enqueue with an outdated `basedOnMessageId` → `stale`, with no row. **(Review Focus 2.)**
  - A valid enqueue → `queued`.
  - The processor sends once, emits `outbox.sent` and marks the row `sent`. Its sleep durations are within `[minGap + typing, maxGap + typing]`.
  - The send fails twice then succeeds → sent after 3 attempts.
  - It always fails → `failed` after 3 attempts, `outbox.failed` is emitted, and the row is never `sent`. **(Review Focus 4.)**
  - A buyer message arriving during the pacing sleep → `failed`, reason `stale`, and `send` is never called.
  - Two kicks at once send each item exactly once, in order.
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement. **Step 4:** Run. Expected: PASS. Commit (two commits): `feat(core): freshness check and outbox queue`, then `feat(core): paced outbox processor with retries`.

### Task 4: ConnectorHost (main)

**Files:**
- Create: `src/main/connectors/connector-host.ts`
- Modify: `src/main/shops/shop-manager.ts` (an optional `onShopReady(shop)` / `onShopRemoved(shopId)` hook in the deps), `src/main/main.ts` (wiring)
- Test: `src/main/connectors/connector-host.test.ts`

**Interfaces:**
- Consumes: `connectorFor`, `ViewHost.workerPage`, `InboxStore`, `Outbox`, `OutboxProcessor`, `ShopsRepo`, `EventBus`.
- Produces:
  - `class ConnectorHost { constructor(deps: { repo; inbox; outbox; bus; views: Pick<ViewHost,'workerPage'>; connectorFor?: (p: Platform) => PlatformConnector; sleep?; random? }); attach(shop: Shop): Promise<void>; detach(shopId: string): Promise<void>; send(req: { conversationId; text; origin; basedOnMessageId }): EnqueueResult /* enqueue + kick */; connectorOf(shopId): PlatformConnector | null }`
- On `attach`:
  1. call `connector.attach(ctx)`
  2. **backfill:** `listConversations({ limit: 50 })`, then `getMessages(id, { limit: 30 })` for each, ingesting them
  3. a `NotImplementedError` during backfill is ignored for stub platforms (logged once)
- **Live events:**
  - `message.received`/`message.sent` → ingest, then emit `inbox.updated`
  - `session.changed` → `repo.update(status: ok ? 'active' : 'needs_login')`, then emit `shop.updated` and `session.changed`
  - `connector.error` → status `degraded`
- On `detach`: call `outbox.dropShop(shopId, 'shop_removed')` and `connector.detach()`.

- [ ] **Step 1:** Write the failing tests, using a `FakeConnector` and an in-memory DB:
  - Attaching backfills the 2 seeded conversations.
  - `simulateBuyerMessage` → `inbox.updated` is emitted and the item has `needsReply`.
  - `send(...)` → the fake connector receives the text, the stored message has sender `seller_human` and origin `sent_by_app`, and `needsReply` becomes false.
  - `session.changed` with `logged_out` → the shop status becomes `needs_login`.
  - Detaching with a queued item → the item is `failed` with reason `shop_removed`, and the fake connector never receives it. **(Review Focus 5.)**
  - Attaching a `shopee` stub shop doesn't throw.
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement and wire it in `main.ts`. `ShopManager` calls the hooks after views are created and after removal. **Step 4:** Run. Expected: PASS. Commit: `feat(main): connector host routes events to inbox and outbox`.

### Task 5: IPC for inbox and outbox

**Files:**
- Modify: `src/shared/ipc.ts`, `src/main/ipc.ts`, `src/preload/preload.ts`
- Test: `src/main/ipc.test.ts` (extend)

**Interfaces:**
- Produces:
  - `ShopDeskApi.inbox = { list(filter: InboxFilter): Promise<InboxItem[]>; messages(conversationId): Promise<StoredMessage[]>; markRead(conversationId): Promise<void>; send(req: { conversationId: string; text: string; basedOnMessageId: string | null }): Promise<EnqueueResult> }`. The origin is always `human_app` from the renderer.
  - `ShopDeskApi.dev = { simulateBuyerMessage(shopId: string, text: string, conversationId?: string): Promise<void> }`. It only works for `fake` shops and otherwise rejects.
  - Channels: `inbox:list`, `inbox:messages`, `inbox:markRead`, `inbox:send`, `dev:simulateBuyer`.
- `registerIpc` gains the deps `inbox` and `host` (passed in an options object).

- [ ] **Step 1:** Write the failing tests:
  - `inbox:send` with a phone number → `{ status: 'blocked', reasons: ['phone'] }`.
  - An invalid payload → `{ status: 'invalid' }`.
  - `dev:simulateBuyer` on a `shopee` shop rejects.
  - The renderer can't set `origin` (a payload with `origin: 'ai_auto'` is still recorded as `human_app`).
- [ ] **Step 2–4:** Fail, implement, pass. Commit: `feat: inbox and outbox ipc`.

### Task 6: Inbox UI

**Files:**
- Create: `src/renderer/components/inbox/InboxView.tsx`, `ConversationList.tsx`, `Thread.tsx`, `Composer.tsx`, `BuyerPanel.tsx`; `src/renderer/state/useInbox.ts`
- Modify: `src/renderer/App.tsx` (the Hộp thư tab renders `InboxView`), `src/renderer/i18n/vi.ts`
- Test: `src/renderer/components/inbox/Composer.test.tsx`, `src/renderer/components/inbox/ConversationList.test.tsx`

**Interfaces:**
- **Layout** (spec §6.8):
  - **Conversation list:** filters **Tất cả / Chưa đọc / Chưa trả lời**; each item shows the shop colour and name, the buyer, the last text, relative time and an unread badge.
  - **Thread:** messages labelled 👤 / 🤖 / platform bot.
  - **Composer:** a text area and a **Gửi** button.
  - **Buyer panel:** buyer name and shop. Orders arrive in Phase 3.
- Opening a conversation calls `markRead`.
- The composer sends with `basedOnMessageId` = the latest message ID it rendered. Results are shown as:
  - `blocked` → a Vietnamese list of reasons: `phone` → "Có số điện thoại", `url` → "Có đường link", `email` → "Có email", `banned_word` → "Có từ bị sàn cấm (zalo, facebook…)", `too_long` → "Tin quá dài", `consecutive_limit` → "Đã nhắn quá nhiều tin liên tiếp, chờ khách trả lời", `reply_window` → "Đã quá thời hạn trả lời tin này"
  - `stale` → "Khách vừa nhắn thêm, vui lòng đọc lại trước khi gửi"
  - `queued` → the text clears
- `useInbox` refreshes on the `inbox.updated`, `outbox.sent` and `outbox.failed` events.
- For a fake shop in the buyer panel, a **"🧪 Giả lập khách nhắn"** button sends a canned buyer message to that conversation (development aid).

- [ ] **Step 1:** Write the failing tests:
  - Composer shows the Vietnamese reason for `blocked: ['phone']`.
  - Composer shows the stale message for `stale`.
  - Composer clears on `queued` and passes the latest message ID.
  - ConversationList filter buttons call `onFilter('needs_reply')`.
- [ ] **Step 2–4:** Fail, implement, pass. Commit: `feat(ui): unified inbox`.

### Task 7: Notifications and end-to-end test

**Files:**
- Create: `src/main/notifications.ts`
- Modify: `src/main/main.ts`
- Test: `src/main/notifications.test.ts`, and extend `test/e2e/shops.e2e.ts` (new test `inbox.e2e.ts`)

**Interfaces:**
- `startNotifications(bus: EventBus, deps: { inbox: InboxStore; repo: ShopsRepo; notify: (title: string, body: string) => void; isFocused: () => boolean }): () => void`
  - On `inbox.updated`, if the conversation's last message is from the buyer and was received **live** (not backfill: the event carries `live: true`), notify `"<shop name>: <buyer>"` with the text truncated to 80 characters.
  - Skipped when the app window is focused **and** that conversation is open (keep it simple: skip only when focused).
  - Session `needs_login` → notify "Shop <name> cần đăng nhập lại".
- e2e `inbox.e2e.ts`:
  1. Add a fake shop, open **Hộp thư**, and assert that 2 conversations are listed.
  2. Simulate a buyer message (via the 🧪 button). Assert it appears, with a **Chưa trả lời** count.
  3. Reply "Dạ còn ạ" and wait for it to show as sent (pacing defaults are lowered by the `SHOPDESK_FAST_PACING=1` env, which sets the gap to 0–50 ms and no typing delay).
  4. Reply "zalo 0901234567" and assert the block message is shown.

- [ ] **Step 1:** Write the failing notification test (`live` buyer message → notify called once; backfill → not called; focused → not called) and the e2e test. **Step 2:** Fail. **Step 3:** Implement. Add `live: boolean` to the `inbox.updated` event, and the `SHOPDESK_FAST_PACING` env in main. **Step 4:** Run `pnpm lint && pnpm typecheck && pnpm test && pnpm e2e`. Expected: all pass. Commit: `feat: new-message notifications and inbox e2e`.

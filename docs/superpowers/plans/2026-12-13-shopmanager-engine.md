# ShopManager Engine (Step 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Shopee and TikTok buyers are read, looked up and answered through AutoShopee ShopManager's MCP. Sapo is used only to detect new buyer messages. Sending stays dry-run.

**Architecture:**
- A small MCP-over-HTTP client lets ShopDesk call ShopManager directly, at 0 tokens.
- A `ShopManagerConnector` (one per ShopManager shop) implements `PlatformConnector`. It polls ShopManager as the backup detector, and it can be poked to re-read one conversation.
- The Sapo hub gets a detect-only mode. A buyer frame becomes a `Detection`, and a `DetectionRouter` debounces it and pokes the matching connector.
- Zalo and other unsupported channels are dropped.

**Tech Stack:** TypeScript strict, zod, vitest, better-sqlite3 (migration), Electron main wiring. No new dependencies; the client uses `fetch`.

**Spec:**
- `docs/2026-12-13-chat-autopilot-discovery.md` §5–6
- the owner's decisions of 2026-12-13: Sapo = detect only; ShopManager is the only source for Shopee/TikTok; Zalo out
- the spec `docs/superpowers/specs/2026-12-05-shopdesk-design.md` §6.2 (connectors), §6.4 (outbox)

## Global Constraints

- **Dry run by default.**
  - `shopmanager.local.json` `dryRun` defaults to `true`.
  - While it is on, `sendText` never calls `sm_shopee_chat_reply` or `sm_tiktok_chat_reply`; it returns `{ ok: false, error: 'dry_run' }` and audits `shopmanager.dry_run_send`.
  - New ShopManager shops are created in `draft_only` mode.
- **Only `OutboxProcessor` reaches `sendText`** (AGENTS.md hard rule).
- **Allowed ShopManager tools.** The client may call only these:
  - `sm_system_context`, `sm_system_health`
  - `sm_shopee_chat_search`, `sm_tiktok_chat_search`
  - `sm_shopee_chat_message_list`, `sm_tiktok_chat_message_list`
  - `sm_shopee_order_search`, `sm_tiktok_order_search`, `sm_shopee_product_search`
  - `sm_shopee_chat_reply`, `sm_tiktok_chat_reply`
  
  Any other name throws `ShopManagerError('tool_not_allowed')`. Never call `mark_read`, `mark_all_read`, `auto_reply_set`, `seller_call` or the webview/browser tools.
- **Credentials.** The ShopManager bearer token lives in `SecretStore` under `secretKeys.shopManagerToken`. It is imported once from `~/.claude.json` (`mcpServers.shopmanager.headers.Authorization`) when missing. It is never logged or audited.
- **Untrusted text.** Buyer text from ShopManager and Sapo is untrusted data. It is parsed by zod and stored, never interpreted.
- **Sapo IDs.**
  - Sapo `conversation.facebook_page_id` = the ShopManager Shopee `sellerId`.
  - Sapo `conversation.channel_conversation_id` = the ShopManager `conversationId` (verified 8/8 on Shopee).
  - Sapo `channel_type` values: `SHOPEE`, `TIKTOK_SHOP`, `ZALO_PS` (live frames are uppercase).
- **Timing values.**
  - debounce 20 s per conversation
  - TikTok not found: retry after 120 s and 300 s, then `onUnmatched`
  - poll every 90 s
  - health check every 60 s
- **Repo rules.** Commits are conventional and < ~300 lines, and each keeps `pnpm lint && pnpm typecheck && pnpm test` green. Test fixtures use fake names and IDs only.

## Review Focus

1. **ShopManager is closed or its token is wrong.** The connector reports `session.changed: logged_out` and no event floods. When health is back, it reports `ok` again. Test: Task 5 `health failure reports logged_out once, recovery reports ok`.
2. **TikTok conversation not yet synced in ShopManager.** It retries twice, then calls `onUnmatched` exactly once. Test: Task 6 `tiktok miss retries then reports unmatched once`.
3. **The buyer sends 3 messages in 10 s.** This must be one poke, not three. Test: Task 6 `bursts within debounce poke once`.
4. **Shop-side or system messages in a Sapo frame** (our own echo, a TikTok `notification`) never count as a detection. Test: Task 2 `shop and system frames produce no detection`.
5. **Polling sees the same buyer message twice.** It must emit `message.received` only once per message id. Test: Task 4 `poll emits each message once`.

---

### Task 1: ShopManager MCP client

**Files:**
- Create: `src/connectors/shopmanager/client.ts`, `src/connectors/shopmanager/client.test.ts`

**Interfaces:**
- Produces:
  - `class ShopManagerError extends Error { code: string }`
  - `interface ShopManagerClientOptions { url: string; token: string; fetch?: typeof fetch; timeoutMs?: number }`
  - `class ShopManagerClient { call<T>(tool: AllowedTool, args: Record<string, unknown>, schema: z.ZodType<T>): Promise<T>; health(): Promise<boolean> }`
  - `type AllowedTool` (the union of the allowed names in Global Constraints)

- [ ] **Step 1: Failing tests** (fake `fetch`):
  - `initializes once and reuses the session id`: two `call`s → exactly one `initialize` + one `notifications/initialized` + two `tools/call`, and both calls carry the `Mcp-Session-Id` header returned by `initialize`
  - `parses an SSE body and a JSON body`: the `data:` lines are joined, and `result.content[0].text` is JSON-parsed and run through the schema
  - `re-initializes once after a 404 session error`
  - `401 throws ShopManagerError code unauthorized`; `result.isError` throws `code tool_error` with the text truncated to 300 chars
  - `refuses a tool outside the allow-list`: `call('sm_shopee_chat_mark_all_read' as never, …)` throws `tool_not_allowed`, and no fetch is made
  - `health() is false when fetch rejects`
  - `Authorization header is never part of thrown messages`
- [ ] **Step 2:** `pnpm test src/connectors/shopmanager/client.test.ts` → FAIL (module missing).
- [ ] **Step 3: Implement.** JSON-RPC 2.0 over POST with headers `Content-Type: application/json`, `Accept: application/json, text/event-stream` and `Authorization: Bearer <token>`. `protocolVersion: '2025-06-18'`, `clientInfo {name:'shopdesk', version:'1'}`. Default timeout 30 s via `AbortSignal.timeout`.
- [ ] **Step 4:** tests PASS. **Step 5:** commit `feat(shopmanager): MCP client with tool allow-list`.

### Task 2: Sapo detect-only mode

**Files:**
- Modify: `src/connectors/sapo/schema.ts` (`conversation.channel_conversation_id: id.nullish()`)
- Modify: `src/connectors/sapo/parse.ts` (add to the `inbox` event: `channelPageId: string` = `facebook_page_id`, `channelConversationId: string | null`)
- Modify: `src/connectors/sapo/hub.ts`
- Create: `src/connectors/sapo/detection.ts`
- Test: `src/connectors/sapo/hub.test.ts`, `src/connectors/sapo/parse.test.ts`

**Interfaces:**
- Produces:
  - `interface Detection { platform: 'shopee' | 'tiktok'; channelPageId: string; channelConversationId: string; messageId: string; at: string }`
  - `toDetections(e: inbox SapoEvent): Detection[]`: one per **buyer** message; none when `platform` is null or not shopee/tiktok, or `channelConversationId` is null
  - `SapoHubOptions.detectOnly?: (d: Detection) => void`: when set, inbox events go only to this callback, `onPage` is never called and no shop is created; `requestSend` returns `{ ok:false, error:'sapo_detect_only' }` for every page
- [ ] **Step 1: Failing tests:**
  - `detect-only hub calls detectOnly for a SHOPEE buyer frame and never onPage`
  - `ZALO_PS frames are dropped` (no callback, no `onPage`)
  - `shop and system frames produce no detection` (`facebook_sender_id == facebook_page_id`)
  - `TIKTOK_SHOP maps to platform tiktok with channelConversationId`
  - `requestSend in detect-only returns sapo_detect_only`
  - The existing hub tests still pass without `detectOnly`
- [ ] **Steps 2–4:** run (FAIL), implement, run (PASS). **Step 5:** commit `feat(sapo): detect-only mode that emits buyer detections`.

### Task 3: ShopManager payload schemas and mapping

**Files:**
- Create: `src/connectors/shopmanager/schema.ts`, `src/connectors/shopmanager/map.ts`, `src/connectors/shopmanager/map.test.ts`
- Create: `test/fixtures/shopmanager/*.json`. These are sanitized and use the shapes seen on 2026-12-13:
  - search row keys: `_id, conversationId, count, lastMsg, shopId|shopDoc, shopName, timeLasted, username`
  - Shopee message keys: `_id, sendBy, senderRole, text, timeChat, type`
  - TikTok message keys: `_id, sendBy, text, timeChat, type`

**Interfaces:**
- Produces:
  - zod `SmSearchResultSchema` (`items[]`, `total`, `hasMore?`), `SmMessageListSchema` (`items[]`, `total?`), `SmContextSellersSchema` (`data.sellers.items[] {id,name,platform,sellerId,connected}`), `SmOrderSearchSchema`, `SmProductSearchSchema`
  - `toConversation(row): Conversation`, with `platformConversationId` = ShopManager `_id`
  - `toMessage(platform: 'shopee'|'tiktok', conversationLocalId: string, m): Message`, where the sender is `senderRole ?? sendBy`: `customer→buyer`, `shop→seller_human`, `system→platform_bot`, anything else → `system`. Kind: `text, image, video, sticker`; `product→product_card`; `order→order_card`; otherwise `other`. `platformMessageId` = `_id`.
  - `toOrder(platform, row): Order`, with the status map Shopee `statusLog` / TikTok `orderStatus`:
    - `*_WAITING_APRROVAL→unpaid` (Shopee) or `to_ship` (TikTok)
    - `*_PENDING→to_ship`, `*_APPROVAL→to_ship`, `*_SHIPPING→shipping`, `*_COMPLETED→completed`
    - `CANCELED*→cancelled`, `RETURN*→return_refund`
    - otherwise `other`
  - `toProduct(row): Product`
- [ ] **Step 1: Failing tests:**
  - `shopee customer message maps to buyer text`
  - `tiktok system invite card maps to platform_bot other`
  - `product message maps to product_card`
  - `order status map covers both platforms' misspelled WAITING_APRROVAL`
  - `schema rejects a search row without conversationId`
- [ ] **Steps 2–4**, then **Step 5:** commit `feat(shopmanager): payload schemas and mapping to connector types`.

### Task 4: ShopManagerConnector: chat read, poll, detect, dry-run send

**Files:**
- Create: `src/connectors/shopmanager/shopmanager-connector.ts`, `src/connectors/shopmanager/shopmanager-connector.test.ts`

**Interfaces:**
- Consumes: Task 1 `ShopManagerClient` (a fake implementing `call` in tests), Task 3 mappers.
- Produces:
  - `interface SmShopRef { platform: 'shopee'|'tiktok'; smShopId: string; sellerId: string | null }`
  - `new ShopManagerConnector(client: Pick<ShopManagerClient,'call'|'health'>, shop: SmShopRef, opts: { dryRun: boolean; onDryRun?: (c: { conversationId: string; chars: number }) => void; pollMs?: number; every?: (fn: () => void, ms: number) => () => void })`
  - `findByPlatformConversationId(cid: string): Promise<string | null>`: pages `*_chat_search sort=time` (20 per page, up to 10 pages), filters to this shop, and caches the result
  - `detect(platformConversationId: string): Promise<boolean>`: finds the row, re-reads the thread and emits new messages; `false` when not found
  - `refresh(): Promise<void>`: one poll pass (`sort=unReply`, limit 20, this shop only, rows whose `timeLasted` changed since the last pass)
- Behaviour:
  - `getMessages`:
    - Shopee: call `message_list` once to read `total`, then again with `offset = max(0,total-limit)`
    - TikTok: `limit ≤ 20, offset 0` (this is a live refresh in ShopManager)
  - Emitting: each `platformMessageId` produces at most one event, `message.received` for a buyer and `message.sent` otherwise.
  - `sendText`, with dry run off:
    - Shopee: `sm_shopee_chat_reply {shopId: smShopId, conversationId: <platform conversationId of the row>, text}`
    - TikTok: `sm_tiktok_chat_reply {id, shopId: smShopId, text}`
    - After `ok`, call `detect` to pick up the real echo. `platformMessageId` is `sm-send:<timestamp>`.
  - `getSessionState`: `ok` when `health()` is true, otherwise `logged_out`.
- [ ] **Step 1: Failing tests:**
  - `listConversations returns only this shop's rows`
  - `getMessages reads the newest page for shopee`
  - `poll emits each message once` (two `refresh()` calls over the same data → 1 event)
  - `detect finds a conversation by platform id and emits its new buyer message`
  - `detect returns false when the conversation is unknown`
  - `dry run never calls a reply tool and returns dry_run`
  - `live send calls sm_shopee_chat_reply with the platform conversation id`
  - `tiktok live send calls sm_tiktok_chat_reply with the local id`
  - `getSessionState is logged_out when health fails`
- [ ] **Steps 2–4**, then **Step 5:** commit `feat(shopmanager): chat connector with poll, detect and dry-run send`.

### Task 5: Orders, products and health on the connector

**Files:**
- Modify: `src/connectors/shopmanager/shopmanager-connector.ts`
- Test: `src/connectors/shopmanager/shopmanager-connector.test.ts`

**Interfaces:**
- Produces:
  - `listOrders({since, limit})`: `*_order_search` with `filter.shopDoc = smShopId` and `filter.timeOrder.$gte = since`, `limit ≤ 100`
  - `getOrder(id)`: search with `filter.orderId`
  - `listProducts({query, limit})`:
    - Shopee: `sm_shopee_product_search` with `filter.shopDoc` and `name.$like`
    - TikTok: throws `NotImplementedError`, since ShopManager has no local TikTok product search
  - `attach` starts a health check every 60 s. On a change it emits `session.changed`: `logged_out` once when health fails, `ok` once when it is back.
- [ ] **Step 1: Failing tests:**
  - `listOrders filters by this shop and maps status`
  - `getOrder throws when no row matches`
  - `shopee listProducts passes a $like name filter`
  - `tiktok listProducts throws NotImplementedError`
  - `health failure reports logged_out once, recovery reports ok`
- [ ] **Steps 2–4**, then **Step 5:** commit `feat(shopmanager): orders, products and health on the connector`.

### Task 6: DetectionRouter

**Files:**
- Create: `src/main/shopmanager/router.ts`, `src/main/shopmanager/router.test.ts`

**Interfaces:**
- Consumes: Task 2 `Detection`, Task 4 `ShopManagerConnector.detect`
- Produces:
  - `new DetectionRouter({ targets: () => { shopId: string; platform: 'shopee'|'tiktok'; sellerId: string | null; connector: Pick<ShopManagerConnector,'detect'> }[]; debounceMs?: number; retryDelaysMs?: number[]; setTimer?: (fn: () => void, ms: number) => () => void; onUnmatched: (d: Detection) => void; log?: (msg: string, details?: unknown) => void })`
  - `route(d: Detection): void`
  - `dispose(): void`
- Behaviour:
  - Debounce is keyed by `platform:channelConversationId`.
  - Shopee goes to the target whose `sellerId === channelPageId`.
  - TikTok tries the cached `channelPageId → shopId` first, then every TikTok target in turn, and caches the first hit.
  - With no hit, it retries after each `retryDelaysMs` (default `[120_000, 300_000]`), then calls `onUnmatched` once.
- [ ] **Step 1: Failing tests** (fake timers):
  - `bursts within debounce poke once`
  - `shopee routes by sellerId`
  - `tiktok tries each tiktok target and caches the hit`
  - `tiktok miss retries then reports unmatched once`
  - `shopee page with no matching shop reports unmatched without retries`
  - `dispose cancels pending timers`
- [ ] **Steps 2–4**, then **Step 5:** commit `feat(shopmanager): debounce and route Sapo detections to ShopManager shops`.

### Task 7: Store, config, wiring

**Files:**
- Create: `src/core/store/migrations/012_shopmanager.sql`:
  ```sql
  ALTER TABLE shops ADD COLUMN shopmanager_id TEXT;
  CREATE UNIQUE INDEX shops_shopmanager ON shops (shopmanager_id) WHERE shopmanager_id IS NOT NULL;
  ```
- Modify:
  - `src/core/domain.ts` (`Shop.shopManagerId: string | null`)
  - `src/core/store/shops-repo.ts` (`byShopManagerId`, `upsertShopManagerShop({ smShopId, platform, name, sellerId }) → { shop, created }`, `draft_only`, `platform_shop_id = sellerId`)
  - `src/core/secrets.ts` (`shopManagerToken: 'shopmanager-token'`)
- Create:
  - `src/main/shopmanager/local-config.ts`: `shopmanager.local.json` `{ enabled: true, url: 'http://127.0.0.1:23090/mcp', dryRun: true, pollMs: 90000, allowShops?: string[] }`, same pattern as `sapo/local-config.ts`
  - `src/main/shopmanager/token.ts`: `importTokenFromClaudeConfig(homeDir, secrets): boolean`
  - `src/main/shopmanager/wiring.ts`: `wireShopManager(d) → { connectorFor(shop): PlatformConnector | null; router: DetectionRouter; start(): Promise<void>; stop(): Promise<void> }`
- Modify:
  - `src/main/sapo/wiring.ts` (accepts `detectOnly?: (d: Detection) => void` and passes it to the hub)
  - `src/main/shops/shop-manager.ts` (rename `adoptSapoShop` to `adoptExternalShop(shop, source: 'sapo'|'shopmanager')`, same body; it also opens the Sapo workspace)
  - `src/main/main.ts` (wire ShopManager before Sapo; `connectorFor` tries ShopManager, then Sapo, then the default; Sapo gets `detectOnly: (d) => sm.router.route(d)` when ShopManager is enabled; `onUnmatched` → `notifier.alert(...)` with Vietnamese copy in `src/telegram/i18n` style + audit `shopmanager.unmatched`)
- Test: `shops-repo.test.ts` (`upsertShopManagerShop keys on smShopId`), `local-config.test.ts` (defaults to dry run; bad JSON falls back to dry run), `token.test.ts` (imports a Bearer token, no-op when already set, no-op when the file is missing, never throws on bad JSON), `wiring.test.ts` with a fake client (`start creates draft_only shops for connected shopee and tiktok sellers only, skipping lazada`)
- [ ] **Steps 1–4:** TDD for the repo + migration, then commit `feat(store): ShopManager-backed shops`.
- [ ] **Steps 5–8:** TDD for config + token import, then commit `feat(shopmanager): local config and one-time token import`.
- [ ] **Steps 9–12:** TDD for the wiring, then wire main + Sapo detect-only, then commit `feat(shopmanager): wire engine and Sapo detection into the app`.
- [ ] **Step 13:** `pnpm lint && pnpm typecheck && pnpm test` → all green. Update the README with a short "ShopManager engine" section (enable, dry run, where the token comes from) and commit `docs: ShopManager engine`.

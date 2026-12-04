# Phase 3: Orders and Products Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Orders from every shop in one **Đơn hàng** table, each buyer's orders in the inbox's buyer panel, and a product lookup (price and stock), all read-only and fed by connectors.

**Architecture:**
- Connectors already expose `listOrders` / `getOrder` / `listProducts` and emit `order.updated`. New pure stores (`OrdersStore`, `ProductsStore`) persist them in the existing `orders` and `products` tables.
- `ConnectorHost` backfills both on attach and applies live `order.updated` events.
- IPC exposes read queries. The renderer adds the Orders tab and extends the buyer panel.
- Orders link to conversations by `(shop_id, buyer_id)`.

**Tech Stack:** TypeScript, better-sqlite3, React 19, Tailwind 4, vitest, Playwright `_electron`.

**Spec:** `docs/superpowers/specs/2026-12-05-shopdesk-design.md`:
- G4 (orders read-only, linked to the buyer's conversation)
- G5 (products read-only: name, variants, price, stock)
- §6.2 (connector interface, `order.updated`, fake connector)
- §6.3 (`orders` and `products` tables)
- §6.8 (Orders tab: cross-shop table, filters by shop, status, date; buyer panel shows the buyer's orders)
- §6.9 (startup resync of recent orders)

## Global Constraints

- **Read-only:** nothing in this phase changes an order or product on a platform.
- `src/core` stays Electron-free. Every IPC payload is validated with zod.
- UI strings are Vietnamese, in `src/renderer/i18n/vi.ts`.
- Money is shown as Vietnamese đồng with `Intl.NumberFormat('vi-VN', { style: 'currency', currency })`, for example `129.000 ₫`.
- Order status labels (Vietnamese, used everywhere):

  | Status | Label |
  |---|---|
  | `unpaid` | Chờ thanh toán |
  | `to_ship` | Chờ lấy hàng |
  | `shipping` | Đang giao |
  | `delivered` | Đã giao |
  | `completed` | Hoàn thành |
  | `cancelled` | Đã hủy |
  | `cancel_requested` | Yêu cầu hủy |
  | `return_refund` | Trả hàng/Hoàn tiền |
  | `other` | Khác |

  `cancel_requested` and `return_refund` are shown in red. They are the statuses the Phase 4 sensitivity gate escalates.
- Real platforms are untouched. Stub connectors throw `NotImplementedError`, which backfill ignores.
- Commit at least once per task; every commit leaves `pnpm lint && pnpm typecheck && pnpm test` green.

## Review Focus

1. **Order updates arriving out of order** (an older `updatedAt` after a newer one) never move an order back to an old status. Tested in Task 2.
2. **The same order ID in two shops** stays two orders. Tested in Task 2.
3. **Searching products without diacritics** (`ao thun`) finds `ÁO THUN BASIC`. Searching is case-insensitive. Tested in Task 2.
4. **A removed shop's orders and products** don't appear in the Orders tab or the lookup. Tested in Task 2.
5. **A buyer's orders** never include another shop's orders for the same `buyer_id`. A conversation with no `buyer_id` shows an empty list without errors. Tested in Task 2.

---

### Task 1: Fake orders

**Files:**
- Modify: `src/connectors/fake/fake-connector.ts`, `src/connectors/contract.ts`, `src/connectors/fake/fake-connector.test.ts`

**Interfaces:**
- Produces:
  - Seeded fake orders, `createdAt` relative to now:
    - `2781` for `buyer_1`: `shipping`, 1× ÁO THUN BASIC M at 129000, tracking `SPX0001`
    - `2779` for `buyer_1`: `completed`, 2× NÓN LƯỠI TRAI Đen at 79000
    - `2790` for `buyer_2`: `return_refund`, 1× QUẦN JEAN ỐNG SUÔNG 29 at 289000
    - `2795` for `buyer_9` (no conversation): `unpaid`, 1× ÁO THUN BASIC M at 129000
  - All in currency `VND`, with `platformStatus` equal to the English status text.
  - `FakeConnector.simulateOrderUpdate(platformOrderId: string, status: OrderStatus): Promise<void>` sets the status and `updatedAt = now`, then emits `order.updated`.
  - `listOrders` honours `since` (by `updatedAt`), `status` and `limit`, newest `updatedAt` first.
- New contract tests in `runConnectorContract`. They are skipped for connectors whose `listOrders` rejects with `NotImplementedError`:
  - every order from `listOrders` has `items.length > 0` and `total >= 0`
  - `getOrder(id)` of a listed order returns the same `platformOrderId`
  - `listProducts({ query })` only returns products whose name contains the query (case-insensitive)

- [ ] **Step 1:** Write the tests:
  - The contract tests above.
  - In `fake-connector.test.ts`:
    - 4 seeded orders.
    - `listOrders({ status: 'return_refund' })` returns only `2790`.
    - `simulateOrderUpdate('2781', 'delivered')` emits exactly one `order.updated` with status `delivered`.
    - `listOrders({ since })` with `since` after the seeds returns only the updated order.
- [ ] **Step 2:** Run `pnpm test src/connectors`. Expected: FAIL. **Step 3:** Implement. **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(fake): seeded orders and simulated order updates`.

### Task 2: OrdersStore and ProductsStore

**Files:**
- Create:
  - `src/core/store/migrations/004_orders_products.sql`
  - `src/core/orders/orders-store.ts`, `src/core/orders/orders-store.test.ts`
  - `src/core/orders/products-store.ts`, `src/core/orders/products-store.test.ts`

**Interfaces:**
- Migration 004:
  - `ALTER TABLE products ADD COLUMN name_norm TEXT`
  - indexes `orders(shop_id, buyer_id)`, `orders(created_at)` and `products(shop_id, name_norm)`
- Produces:
  - `interface StoredOrder extends Order { shopId: string }`
  - `interface OrderFilter { shopId?: string; status?: OrderStatus; buyerId?: string; from?: string; to?: string; limit?: number }`. `from` and `to` are ISO dates compared with `created_at`; `to` is inclusive of that whole day.
  - `class OrdersStore(db)`:
    - `upsert(shopId: string, o: Order): 'inserted' | 'updated' | 'ignored'`: `ignored` when the stored `updatedAt` is newer than the incoming one; it stores `raw_json` = `JSON.stringify(o)`.
    - `get(shopId, platformOrderId): StoredOrder | null`
    - `list(filter: OrderFilter): StoredOrder[]`: only shops with `deleted_at IS NULL`, newest `created_at` first, default limit 200.
    - `forConversation(conversationId: string): StoredOrder[]`: same shop and `buyer_id = conversations.buyer_id`; `[]` when `buyer_id` is null.
  - `interface StoredProduct extends Product { shopId: string; updatedAt: string }`
  - `class ProductsStore(db, now?: () => Date)`:
    - `upsert(shopId, p: Product): void`, which sets `name_norm = normalizeVi(name)` (from `src/core/policy/normalize.ts`)
    - `search(q: { shopId?: string; query: string; limit?: number }): StoredProduct[]`: normalized substring match (`name_norm LIKE %norm(query)%`); an empty query lists all; non-deleted shops only; ordered by name; default limit 50.
    - `get(shopId, platformProductId): StoredProduct | null`

- [ ] **Step 1:** Write `orders-store.test.ts`:
  - The first upsert returns `inserted`. The same order with a newer `updatedAt` and status `delivered` returns `updated`.
  - An older `updatedAt` with status `to_ship` returns `ignored`, and the status stays `delivered` **(Review Focus 1)**.
  - Order `2781` in shops A and B gives two rows, and `get` returns each with its own status **(Review Focus 2)**.
  - `list` filters by status, shop, and a `from`/`to` date range. `to: '2026-12-05'` includes an order created at `2026-12-05T23:00:00Z`.
  - A soft-deleted shop's orders are excluded **(Review Focus 4)**.
  - `forConversation` returns shop A's `buyer_1` orders but not shop B's `buyer_1` orders. A conversation without `buyer_id` returns `[]` **(Review Focus 5)**.
- [ ] **Step 2:** Write `products-store.test.ts`:
  - `search({ query: 'ao thun' })` finds `ÁO THUN BASIC`; `'ÁO THUN'` and `'basic'` too **(Review Focus 3)**.
  - An empty query lists all, sorted by name.
  - `shopId` scopes the results.
  - A soft-deleted shop's products are excluded **(Review Focus 4)**.
  - Upserting the same product replaces its variants.
- [ ] **Step 3:** Run them. Expected: FAIL. **Step 4:** Implement. **Step 5:** Run `pnpm test`. Expected: PASS.
- [ ] **Step 6:** Commit (2 commits): `feat(core): orders store`, then `feat(core): products store with accent-insensitive search`.

### Task 3: Sync orders and products in ConnectorHost

**Files:**
- Modify: `src/main/connectors/connector-host.ts`, `src/main/connectors/connector-host.test.ts`, `src/core/events.ts`, `src/main/main.ts`

**Interfaces:**
- Consumes: `OrdersStore`, `ProductsStore` (Task 2), `FakeConnector.simulateOrderUpdate` (Task 1).
- Produces:
  - `ConnectorHostDeps` gains `orders: OrdersStore` and `products: ProductsStore`.
  - On attach, after the message backfill:
    - `listOrders({ since: now − 30 days, limit: 200 })` → upsert each
    - `listProducts({ limit: 500 })` → upsert each
    - Each part is caught separately: `NotImplementedError` is logged and ignored; other errors mark the shop `degraded`, as for messages.
  - Live `order.updated` → `orders.upsert`. Unless the result is `ignored`, emit AppEvent `{ type: 'order.updated'; shopId: string; platformOrderId: string; status: OrderStatus }`.
  - `AppEvent` adds `{ type: 'orders.synced'; shopId: string }` after the backfill, so the UI can refresh once.

- [ ] **Step 1:** Extend `connector-host.test.ts`:
  - Attaching the fake shop stores 4 orders and 3 products, and emits `orders.synced`.
  - `simulateOrderUpdate('2790', 'completed')` updates the stored status and emits `order.updated`.
  - A stale event (built by hand with an older `updatedAt`) emits nothing.
  - Attaching a `shopee` stub still resolves with 0 orders.
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement and wire the stores in `main.ts`. **Step 4:** Run `pnpm lint && pnpm typecheck && pnpm test`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(main): sync orders and products from connectors`.

### Task 4: Orders and products IPC

**Files:**
- Modify: `src/shared/ipc.ts`, `src/main/ipc.ts`, `src/preload/preload.ts`, `src/main/ipc.test.ts`, `src/main/main.ts`, `src/renderer/App.test.tsx` (mock)

**Interfaces:**
- Produces: `ShopDeskApi` gains:
  - `orders`:
    - `list(filter: OrderFilter): Promise<StoredOrder[]>`
    - `forConversation(conversationId: string): Promise<StoredOrder[]>`
  - `products`: `search(q: { shopId?: string; query: string }): Promise<StoredProduct[]>`
  - `dev.simulateOrderUpdate(shopId: string, platformOrderId: string, status: OrderStatus): Promise<void>` (fake shops only)
- Channels: `orders:list`, `orders:forConversation`, `products:search`, `dev:simulateOrderUpdate`.
- `registerIpc` deps gain `orders` and `products`.
- Zod validation:
  - `status` must be an `OrderStatus`.
  - `from` and `to` must match `^\d{4}-\d{2}-\d{2}`.
  - `query` is at most 100 characters.
  - `limit` is between 1 and 500.

- [ ] **Step 1:** Extend `ipc.test.ts`:
  - `orders:list` with `{ status: 'return_refund' }` returns `2790` after adding a fake shop (poll for the background sync).
  - `{ status: 'lost' }` rejects; `{ from: 'yesterday' }` rejects.
  - `orders:forConversation` for Khách Hà's conversation returns `2781` and `2779`.
  - `products:search` `{ query: 'ao thun' }` returns `ÁO THUN BASIC`.
  - `dev:simulateOrderUpdate` rejects for a `shopee` shop.
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement. **Step 4:** Run `pnpm lint && pnpm typecheck && pnpm test`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat: orders and products ipc`.

### Task 5: Đơn hàng tab

**Files:**
- Create:
  - `src/renderer/components/orders/OrdersView.tsx`, `src/renderer/components/orders/OrdersTable.tsx`, `src/renderer/components/orders/OrdersTable.test.tsx`
  - `src/renderer/components/orders/format.ts`, `src/renderer/components/orders/format.test.ts`
  - `src/renderer/state/useOrders.ts`
- Modify: `src/renderer/App.tsx` (the `orders` tab renders `OrdersView`; a row click can open a conversation in Hộp thư), `src/renderer/components/inbox/InboxView.tsx` (accept `initialConversationId?: string`), `src/renderer/i18n/vi.ts`

**Interfaces:**
- Produces:
  - `formatMoney(amount: number, currency: string): string`
  - `orderStatusLabel` (the table in Global Constraints)
  - `isAlertStatus(s: OrderStatus): boolean`, true for `cancel_requested` and `return_refund`
  - `useOrders(filter: OrderFilter)` refreshes on `order.updated` and `orders.synced` events, latest-wins.
  - `OrdersTable({ orders, shops, onOpenConversation })`. Columns: **Shop** (colour bar and name), **Mã đơn**, **Khách**, **Sản phẩm**, **Tổng**, **Trạng thái**, **Ngày đặt** (`dd/MM/yyyy HH:mm` in vi-VN). Row test ID: `order-<platformOrderId>`.
    - Sản phẩm shows the first item `name (variant) ×qty`, plus `+N sản phẩm` when there are more.
    - The buyer cell is a button when a conversation exists for `(shopId, buyerId)`; clicking it calls `onOpenConversation(conversationId)`.
    - To know which conversations exist, `OrdersView` loads `inbox.list({ view: 'all' })` once and maps `shopId|buyerId → conversationId`. This needs `InboxItem` to expose `buyerId: string | null`; add it in `inbox-store.ts` and its test.
  - Filters (labels): **Shop** (`Tất cả shop` plus each shop), **Trạng thái** (`Tất cả trạng thái` plus the labels), **Từ ngày** / **Đến ngày** (`<input type="date">`). An empty list shows `Không có đơn hàng nào`.

- [ ] **Step 1:** Write `format.test.ts`:
  - `formatMoney(129000, 'VND')` is `129.000 ₫`; compare after replacing ` ` with a space.
  - `isAlertStatus('return_refund')` is true, and `isAlertStatus('shipping')` is false.
- [ ] **Step 2:** Write `OrdersTable.test.tsx`:
  - The row for `2790` shows `Trả hàng/Hoàn tiền` with the red style class `text-red-700`.
  - A two-item order shows `+1 sản phẩm`.
  - Clicking the buyer of `2781` calls `onOpenConversation('c1')` when a mapping exists.
  - The buyer cell of `2795` is plain text with no button.
- [ ] **Step 3:** Run. Expected: FAIL. **Step 4:** Implement, and add `buyerId` to `InboxItem` with a test assertion. **Step 5:** Run `pnpm lint && pnpm typecheck && pnpm test`. Expected: PASS.
- [ ] **Step 6:** Commit: `feat(ui): orders tab across shops`.

### Task 6: Buyer orders and product lookup in the inbox, then e2e

**Files:**
- Create: `src/renderer/components/inbox/BuyerOrders.tsx`, `src/renderer/components/inbox/ProductLookup.tsx`, `src/renderer/components/inbox/ProductLookup.test.tsx`, `test/e2e/orders.e2e.ts`
- Modify: `src/renderer/components/inbox/BuyerPanel.tsx`, `src/renderer/i18n/vi.ts`

**Interfaces:**
- `BuyerOrders({ conversationId })` loads `orders.forConversation` and refreshes on `order.updated` for the same shop. It lists each order: `#id`, status label (red for alerts), total, first item, tracking. Empty: `Khách chưa có đơn hàng`.
- `ProductLookup({ shopId })`: a search input (`product-search`, placeholder `Tìm sản phẩm (giá, tồn kho)…`), debounced 200 ms, calling `products.search({ shopId, query })`. Results list each product with its variants: `M · 129.000 ₫ · còn 12`, or `L · 129.000 ₫ · hết hàng` when stock is 0.
- `BuyerPanel` replaces the "orders coming soon" line with `BuyerOrders`, then `ProductLookup`. For fake shops, a dev button `🧪 Giả lập đơn đổi trạng thái` calls `dev.simulateOrderUpdate(shopId, <newest order of this buyer>, 'delivered')`.

- [ ] **Step 1:** Write `ProductLookup.test.tsx` with a mocked api and fake timers:
  - Typing `ao thun` calls `search` once after 200 ms with `{ shopId: 's1', query: 'ao thun' }`.
  - Results show `M · 129.000 ₫ · còn 12` and `L · 129.000 ₫ · hết hàng` (normalize ` `).
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement. **Step 4:** Run `pnpm lint && pnpm typecheck && pnpm test`. Expected: PASS.
- [ ] **Step 5:** Write `orders.e2e.ts` (fake shop):
  1. Open **Đơn hàng** and expect rows `2781`, `2779`, `2790` and `2795`. Filter **Trạng thái** = `Trả hàng/Hoàn tiền` and expect only `2790`.
  2. Click the buyer of `2781`. Hộp thư opens with Khách Hà's thread.
  3. The buyer panel lists `#2781 · Đang giao`. Click the 🧪 order button; it becomes `Đã giao`.
  4. Type `ao thun` in the product lookup and expect `còn 12`.
  5. Save screenshots `6-orders.png` and `7-buyer-orders.png`.
- [ ] **Step 6:** Run `pnpm e2e`. Expected: all pass.
- [ ] **Step 7:** Commit (2 commits): `feat(ui): buyer orders and product lookup in the inbox`, then `test(e2e): orders flow`.

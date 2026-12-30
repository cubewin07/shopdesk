# ShopDesk reads Shopee orders itself

**Goal:** Đơn hàng shows every Shopee order, with its buyer, without Shop Manager.

**Spec:** `docs/superpowers/specs/2026-12-05-shopdesk-design.md` (§6.2, decision log 2026-12-21 and 2026-12-29). Findings: `docs/platforms/shopee.md` → "Orders, read by ShopDesk".

**Approach:** Shopee signs the order *list*, not the order *detail*. ShopDesk opens Seller Center's own order page in a hidden window, reads the order numbers from its links, and asks for each order's detail with the same in-page fetch as products.

## Constraints

- Never forge a signature, attach a debugger, or patch the page. No clicks on the order page.
- A captcha or an unknown layout stops the reading. Nothing is guessed: an unknown status is `other`.
- Detail requests go one at a time, 400 ms apart.
- Shop Manager stays the source until the live check (Task 5) passes; then it is only the spare (Task 6).
- Fixtures are invented (fake ids, names, products).

## What a person would notice if it went wrong

1. An order cancelled or delivered after it was read keeps its old status → open orders are read again (Task 3).
2. More than 40 new orders between two reads → "đủ từ" shows the real start, never more (Task 3).
3. The page loads its cards in batches, so half a list looks complete → the count must hold still (Task 2).
4. One odd order hides all the others → it is skipped, logged, and the read is reported as incomplete (Task 3).
5. A tracking number known from Shop Manager disappears → kept when the new read has none (Task 1).

## Task 1: One order's detail

`src/connectors/shopee/orders.ts`, `test/fixtures/shopee/order-detail.json`, `src/core/orders/orders-store.ts`

- [x] `orderDetailRequest(orderId): PageRequest` → `GET /api/v3/order/get_one_order?order_id=…`
- [x] `toShopeeOrder(json, readAt): Order`: id = `order_sn` (the code Shop Manager uses too), buyer = `buyer_user.user_id` (the id chats use), `total_price`, items, `create_time`; `updatedAt` = `readAt`
- [x] Status from `list_type`, by Shopee's own names: 9 unpaid; 7, 10, 11 to ship; 8 shipping, or delivered when `logistics_status` is 5; 3 completed; 4 cancelled; 12 return; anything else `other`
- [x] `OrdersStore.upsert` keeps a known tracking number when the new read has none

## Task 2: Order numbers from the order page

`src/connectors/shopee/order-page.ts`

- [x] `readOrderIds(page, tab, deps): Promise<{ ids: string[]; more: boolean }>` for `all`, `unpaid`, `toship`, `shipping`; `more` when the page is full (40)
- [x] Waits until the number of cards holds still; an empty shop is recognised by Shopee's empty state only
- [x] Throws `OrderPageError('verification' | 'signed_out' | 'layout')`

## Task 3: Reading the list

`src/connectors/shopee/order-reader.ts`; `onTruncated(completeFrom?)` in `src/connectors/types.ts`; `connector-host.ts`

- [x] First read, then every 6 hours: all four tabs, a long one from both ends. In between: the `all` tab, plus every known order that is not finished: unpaid and to-ship each time, the rest hourly
- [x] Completed orders are asked for again once a day for 30 days (returns); cancelled ones never

## Task 4: Hidden page and wiring

`electron-view-host.ts`, `view-host.ts`, `connector-host.ts`, `shopee-connector.ts`

- [x] `ordersPage(shopId): ClosablePage`: like the sender page, but its own window and closed after each read, so it never disturbs a reply being typed
- [x] `ShopeeConnector.listOrders` uses it when Shop Manager isn't the source; `ordersUnreadable` only where there is no such page
- [x] After a captcha: no more reading until the next login or restart; Tổng quan and Đơn hàng say since when

## Review before merging (2026-12-29)

- [x] The page is opened by order date; a server error or a hang is never "no orders"
- [x] One failing order is skipped; three in a row, or a refusal, stop the read and keep what came
- [x] Shopee's own number is stored with each order, so unfinished ones are asked for again after a restart
- [x] Orders stored as to-ship or shipping that Shopee no longer lists become `other`, only when every tab was read in full and Shopee's own counts agree
- [x] Orders and products load in the background; an unknown format marks the shop until it can be read again
- [x] Tổng quan warns when a shop's orders are more than 30 minutes old

## Task 5: Live check

- [x] ShopDesk read 105 orders of three real shops by itself (2026-12-29), without a captcha
- [x] 22 of them compared with Shop Manager: order numbers and quantities match; totals differ only where Shop Manager drops the vouchers after payout (`docs/platforms/shopee.md`)
- [x] It stopped at the first three orders without `status_info`. The label is optional now
- [ ] The installed app reads every shop for a day without a captcha, and chats keep arriving meanwhile

## Task 6: ShopDesk first, Shop Manager as the spare (2026-12-30)

Shop Manager names one product per order, without size, SKU or price, so its orders can't lower the right stock.

- [x] `ShopeeConnector.listOrders` reads the order page itself; Shop Manager is asked only when that fails
- [x] What the spare says is stamped with the time it was asked, or an order ShopDesk had read before would never change again
- [x] An order keeps its `sourceId` when the spare answers for it

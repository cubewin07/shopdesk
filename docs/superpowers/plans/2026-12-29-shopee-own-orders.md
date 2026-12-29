# ShopDesk reads Shopee orders itself

**Goal:** Đơn hàng shows every Shopee order, with its buyer, without Shop Manager.

**Spec:** `docs/superpowers/specs/2026-12-05-shopdesk-design.md` (§6.2, decision log 2026-12-21 and 2026-12-29). Findings: `docs/platforms/shopee.md` → "Orders, read by ShopDesk".

**Approach:** Shopee signs the order *list*, not the order *detail*. ShopDesk opens Seller Center's own order page in a hidden window, reads the order numbers from its links, and asks for each order's detail with the same in-page fetch as products.

## Constraints

- Never forge a signature, attach a debugger, or patch the page. No clicks on the order page.
- A captcha or an unknown layout stops the reading. Nothing is guessed: an unknown status is `other`.
- Detail requests go one at a time, 400 ms apart.
- Until the live check (Task 5) passes, this branch is not merged, and Shop Manager stays the source where it is switched on.
- Fixtures are invented (fake ids, names, products).

## What a person would notice if it went wrong

1. An order cancelled or delivered after it was read keeps its old status → open orders are read again (Task 3).
2. More than 40 new orders between two reads → "đủ từ" shows the real start, never more (Task 3).
3. The page loads its cards in batches, so half a list looks complete → the count must hold still (Task 2).
4. One odd order hides all the others → it is skipped, logged, and the read is reported as incomplete (Task 3).
5. A tracking number known from Shop Manager disappears → kept when the new read has none (Task 1).

## Task 1: One order's detail

`src/connectors/shopee/orders.ts`, `test/fixtures/shopee/order-detail.json`, `src/core/orders/orders-store.ts`

- [ ] `orderDetailRequest(orderId): PageRequest` → `GET /api/v3/order/get_one_order?order_id=…`
- [ ] `toShopeeOrder(json, readAt): Order`: id = `order_sn` (the code Shop Manager uses too), buyer = `buyer_user.user_id` (the id chats use), `total_price`, items, `create_time`; `updatedAt` = `readAt`
- [ ] Status from `list_type`, by Shopee's own names: 9 unpaid; 7, 10, 11 to ship; 8 shipping, or delivered when `logistics_status` is 5; 3 completed; 4 cancelled; 12 return; anything else `other`
- [ ] `OrdersStore.upsert` keeps a known tracking number when the new read has none

## Task 2: Order numbers from the order page

`src/connectors/shopee/order-page.ts`

- [ ] `readOrderIds(page, tab, deps): Promise<{ ids: string[]; more: boolean }>` for `all`, `unpaid`, `toship`, `shipping`; `more` when the page is full (40)
- [ ] Waits until the number of cards holds still; an empty shop is recognised by Shopee's empty state only
- [ ] Throws `OrderPageError('verification' | 'signed_out' | 'layout')`

## Task 3: Reading the list

`src/connectors/shopee/order-reader.ts`; `onTruncated(completeFrom?)` in `src/connectors/types.ts`; `connector-host.ts`

- [ ] First read: all four tabs. Later reads: the `all` tab, plus every known order that is not finished: unpaid and to-ship each time, the rest hourly
- [ ] Finished orders are never asked for again

## Task 4: Hidden page and wiring

`electron-view-host.ts`, `view-host.ts`, `connector-host.ts`, `shopee-connector.ts`

- [ ] `ordersPage(shopId): ClosablePage`: like the sender page, but its own window and closed after each read, so it never disturbs a reply being typed
- [ ] `ShopeeConnector.listOrders` uses it when Shop Manager isn't the source; `ordersUnreadable` only where there is no such page
- [ ] After a captcha: no more reading until ShopDesk restarts

## Task 5: Live check (needs the owner)

- [ ] The owner logs in to one real shop in the development app (`pnpm start`)
- [ ] Every order code, status, total and time of the newest orders matches Shop Manager
- [ ] No captcha; chats keep arriving meanwhile
- [ ] Shop Manager no longer supplies Shopee orders. Commit, then ask about the pull request

## Later

- Orders older than the first page of each tab need the page's "next" button. Decide after Task 5: ShopDesk keeps what Shop Manager already gave it.
- Ratings: the page that lists them isn't on Shopee's signed list either.

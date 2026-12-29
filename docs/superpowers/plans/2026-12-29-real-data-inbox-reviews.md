# Real orders and chats, an inbox by shop, and a ratings page

> **For agentic workers:** work through the tasks in order, ticking each checkbox. TDD, one commit per task (or smaller).

**Goal:** Every shop's orders and TikTok chats in ShopDesk are complete and current. Hộp thư is grouped by platform and shop. A new Đánh giá page shows the buyers' ratings.

**Spec:** §6.2 (connectors), §6.8 (UI) and the 2026-12-29 decision log rows.

**Keep:** ⌘1–⌘8 and their order, existing `data-testid`s, the outbox as the only way to a buyer. Nothing here sends anything.

## What was wrong (checked on the owner's Mac, 2026-12-29)

| Data | Finding | Cause |
|---|---|---|
| Shopee chats | Correct and current | |
| Orders, every shop | Stopped on 2026-12-13, at most 100 a shop | Shopee signs its order list, so the native connector returns none. ShopManager has the orders but is switched off, and `listOrders` paged with `skip`, which the order tools ignore. |
| TikTok chats | Stopped on 2026-12-13 | No native TikTok reader yet; ShopManager switched off. |
| ShopManager calls | "rejected the token" | AutoShopee changes its key; ShopDesk copied it once and never looked again. |
| Needs-reply list | Old Shopee chats that nobody can answer | The same chats exist twice: under ShopManager's ids (13/12) and Shopee's own. |
| Unread | Too high | Chats answered on another device keep their unread count. |

## Design

**ShopManager as a read-only source.** `"read": true` in `shopmanager.local.json`, off by default. With `"enabled": false` (the engine stays off):

| Platform | Chats | Orders, ratings | Sending |
|---|---|---|---|
| Shopee | ShopDesk's own reader | ShopManager | ShopDesk's own (outbox) |
| TikTok | ShopManager | ShopManager | None: the connector is always in dry run |
| Lazada | None (web only) | None | None |

This is an exception to "no new work builds on ShopManager" (roadmap, 2026-12-21), for data ShopDesk cannot read itself. It goes away when the native readers can. ShopManager being closed never marks a Shopee shop as broken.

**Hộp thư.** Platform → shop → chats, newest first. A shop's section folds and shows how many buyers wait. A picker on top narrows the list to one platform or shop; the filter counts follow it. Shops ShopDesk cannot read say so.

**Đánh giá.** Read-only: average, 5★–1★ counts, filters (shop, stars, answered or not). ShopManager gives no review id and no buyer name, so a review is keyed by shop, order and product. Replies stay with the daily job.

## Tasks

- [x] 1. `ShopManagerConnector`: page orders by cursor; read answered chats too (`allChats`)
- [x] 2. Read-only mode: config, key reload, wiring, Shopee orders from ShopManager
- [x] 3. `ConnectorHost`: retry failed syncs, a shop recovers by itself
- [x] 4. Show the mode in Cài đặt and the composer; Đơn hàng shows when each shop was read
- [x] 5. Unread and duplicate chats
- [x] 6. Hộp thư by platform and shop
- [x] 7. Reviews: connector, store, sync
- [x] 8. Đánh giá page
- [x] 9. Check against real data in a separate profile; e2e and tour screenshots

## Left out

Reading Lazada, TikTok sending, replying to reviews from ShopDesk, chat history older than the last 50 chats a shop.

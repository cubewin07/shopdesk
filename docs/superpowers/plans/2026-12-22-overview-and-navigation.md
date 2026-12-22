# Tổng quan and one place to navigate

> **For agentic workers:** work through the tasks in order, ticking each checkbox. One commit per step.

**Goal:** The owner opens ShopDesk and sees, for all shops at once, what was sold and what needs doing, without opening Sapo or clicking into each shop. Navigation moves into one rail, so ShopDesk works like the two tools it replaces: Sapo's overview and AutoShopee's shop list.

**Spec:** §6.8 (UI) and the 2026-12-22 decision log rows.

**Keep:** the design language, every send path, existing `data-testid`s, no new dependencies.

## What the numbers mean

| Term | Meaning |
|---|---|
| Doanh thu | Sum of `total` of orders **placed** in the period, except Chờ thanh toán, Đã hủy and Trả hàng/Hoàn tiền. Sapo counts an order only once it is delivered, so the two differ for recent days. |
| Đơn hàng | The same orders, counted. Cancelled and returned ones are shown apart. |
| Day | Vietnam time (GMT+7), whatever the computer's clock says: that is the platforms' day. |
| Comparison | The same length of time just before, **up to the same hour**. Hidden when ShopDesk doesn't have every order of that earlier period. |

## Where the numbers come from

| Shop | Orders and revenue | Counts |
|---|---|---|
| ShopManager (Shopee, TikTok), fake | From the `orders` table | from orders |
| Shopee read by ShopDesk itself | **Not readable** (signed list, `docs/platforms/shopee.md` Q8) | Orders and visitors today, orders per tab |
| TikTok, Lazada in the web view | None | None |

The page always says which shops the revenue covers. A shop with no figures shows "Chưa có số liệu", never 0.

## Tasks

### Task 1: Statistics from stored orders
- [x] `src/core/stats/overview.ts`: totals, comparison, chart series, per shop, best sellers, low stock, to-do counts.

### Task 2: Complete, fresh orders
- [x] The host re-reads recent orders every 10 minutes and the last 60 days every 6 hours, and records from when a shop's orders are complete (`order_sync`).
- [x] ShopManager's order list reads every page, and reports when it could not.

### Task 3: Shopee's own counts
- [x] Optional `getShopToday()` on connectors; the Shopee connector reads order tab counts and today's key metrics. A failure never marks the shop as broken.

### Task 4: IPC
- [ ] `overview:get`, and `useOverview` in the renderer.

### Task 5: One rail
- [ ] Pages, shops and Tạm dừng Claude in the rail; the top tab bar goes. Toasts take their own space in the rail and cover nothing.

### Task 6: Tổng quan
- [ ] The page, opened first. Each to-do goes to the page where it is done.

### Task 7: Verify
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test`, all e2e, and the tour at 1440×900 and 1040×640.

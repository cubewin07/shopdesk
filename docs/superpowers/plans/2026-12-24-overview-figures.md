# Tổng quan: the figures Sapo shows, on a cleaner page

> **For agentic workers:** work through the tasks in order, ticking each checkbox. One commit per step.

**Goal:** The user likes the enamel redesign and asked for Tổng quan to be cleaner and to say more: the statistics Sapo's overview gives, in ShopDesk's own look (no counter tiles, no cards).

**Spec:** §6.8 (UI).

## What Sapo shows, and what ShopDesk does with it

From Sapo's public pages (its signed-in dashboard was not opened): [marketplace dashboard](https://www.sapo.vn/cap-nhat-tinh-nang/phan-tich-kinh-doanh-san), [app overview](https://www.sapo.vn/cap-nhat-tinh-nang/Cap-nhat-giao-dien-dashboard-mobile).

| Sapo | Tổng quan |
|---|---|
| Revenue, orders, average order, units sold, each with its change | Revenue stays the headline. The others become one ruled line of figures, each with its change |
| Orders cancelled, returned | Same line, with their share of the orders placed |
| Orders by state (unpaid, to ship, shipping), each opening its list | To ship stays in the to-do list; unpaid and shipping are a quiet line under it, because nobody has to act on them |
| Revenue per channel and per shop | Per shop on the board, now with each shop's own change; per platform when there are two or more |
| Top 5 products by revenue, units or orders; most returned products | One list, ranked by units, revenue or units returned |
| Trend chart | The board, which now names the best hour or day |
| Gross profit | **Left out:** ShopDesk has no cost prices |
| Customers, returning customers | **Left out:** ShopManager's orders do not say who bought |

## Rules

- What isn't known is never 0 and never a partial sum: a product sold in orders without line prices has no revenue and is listed after those that have.
- A shop is only compared when its own earlier period is complete.
- A shop ShopDesk only has counts for (Shopee read by ShopDesk itself) still shows its unpaid and shipping orders.

## Tasks

- [x] Task 1: `src/core/stats/overview.ts`: each shop's earlier revenue, unpaid and shipping orders, three product rankings.
- [x] Task 2: The line of figures; the revenue sentence keeps only the comparison.
- [x] Task 3: Unpaid and shipping under the to-do list, opening Đơn hàng.
- [x] Task 4: Board: each shop's change, and the best hour or day.
- [x] Task 5: Product rankings, and revenue per platform.
- [x] Task 6: Spec 6.8, full e2e, and a look at every page at 1440×900 and 1040×640.

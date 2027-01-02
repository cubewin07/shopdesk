# Working through orders, learnt from Sapo: design

**Status:** approved by the owner's side on 2027-01-02, from a study of Sapo's screens beside ShopDesk's.
**Adds to:** `2026-12-30-stock-and-trade-design.md` (Kho), `2026-12-30-order-tracking-design.md` (Theo dõi đơn).

**Why:** ShopDesk replaces Sapo. Sapo is better at two things: moving a batch of orders at once, and showing in one place what happened to an order.

**Not:** Sapo's look, its second order list, or anything that writes to a platform. Orders are still confirmed, and carrier labels printed, on the shop's own page.

## Approaches

| | Trade-off |
|---|---|
| **Add to the pages the owner knows** (chosen) | Nothing to learn anew; Đơn hàng carries a little more |
| A new page "Soạn hàng" | Room for more, but a second order list, which is what makes Sapo confusing |
| Copy Sapo's order table with its columns and icons | Familiar, but ShopDesk can't do most of those actions, and it is hard to read |

## What changes

### Đơn hàng
- **Money beside the count**, on the chips of orders that aren't finished: unpaid, to confirm, to ship, on the way, cancel requested, returned. Not on finished or cancelled ones: Tổng quan says what was sold, by its own rules. Orders whose source gives no total are left out of the sum, and the chip's tooltip says how many.
- **Filters stay** while ShopDesk is open: platform, shop, status, period, search and sorting. A link from Tổng quan still opens what it names. *Bỏ lọc* clears them. They don't outlive a restart: yesterday's dates would hide today's orders.
- **Ticking**, in *Chờ xác nhận* and *Chờ lấy hàng* only, so the other lists stay calm. A bar says how many orders are ticked and offers *Danh sách lấy hàng* and *Đánh dấu đã soạn*. A ticked order that leaves the list is no longer ticked.
- **Đã soạn** is a mark of ShopDesk's own, beside the order's code, with a filter (all, not yet, done). Nothing is sent to the platform.

### Danh sách lấy hàng
What to take from the shelves for the ticked orders, of every shop together.
- One line per goods, by link or exact SKU as in Kho; a combo is its parts. Products that aren't linked, or that the owner doesn't keep in stock, are lines under the shop's own name: they have to be picked too.
- Each line: name, SKU, pieces, and for which orders. Once stock is open, a line that needs more than lies on the shelf says so.
- Pieces that a source only counts ("+2 món khác") can't be named: the list says which orders have them.
- Orders are read again when the list is made. One that has since been cancelled or shipped is left out, and the list says so.
- Printing makes a PDF and opens it, like the wholesale slip. It names no buyer.

### An order's own sheet
- **Steps** with their dates: placed, sent, delivered, money in. A date is shown only when something states it; a step that is over without a date just says so. A cancelled or returned order ends its line there.
- **Kho, Tiền, Trả hàng**, a line each: what is known, and a button to the page that says more. What isn't known is said as not known, never as fine.

### Kho → Hàng hoàn
Four figures on top: not back yet, back according to the platform but not received, received in the last 30 days, and pieces damaged or missing in those 30 days. Orders the platform says are back come first in the list, with the date.

### Kho → Liên kết
Per shop: how many of the listings on sale are linked, as a bar, and how many sold without a link. A shop whose products can't be read says so instead of showing 0.

## Data
`order_prep` (migration 032): shop, order, when it was marked. Everything else is read from what is there.

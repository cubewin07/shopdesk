# Stock, purchases, wholesale and cash: design

**Status:** approved by the owner on 2026-12-30. Defaults marked *(open to change)* are Claude's.
**Extends:** `2026-12-05-shopdesk-design.md` and `2026-12-29-overview-money-design.md`. **Replaces** §8 "its own stock count" of the latter: the store sells from the shared stock.
**Why:** ShopDesk takes over from Sapo on 2026-12-31. Decided by the owner: no renewal, everything under Tổng quan, and nothing new that depends on ShopManager or Sapo.

## 1. Pages

Tổng quan has five parts: **Hôm nay** (the page as it was), **Kho**, **Nhập hàng**, **Bán sỉ**, **Thu chi**. Thu chi leaves the rail and keeps ⌘0.

| Part | Holds |
|---|---|
| Kho | Tồn kho, Cần sửa trên sàn, Kiểm kho, Hàng hoàn, Liên kết |
| Nhập hàng | purchases, suppliers, what the shop owes |
| Bán sỉ | wholesale orders, customers, price lists, what they owe |
| Thu chi | its four parts, and Sổ quỹ |

## 2. Stock

- **Goods** are what lies in the warehouse, one row per SKU. A **combo** has parts and no stock of its own: it has as many as its scarcest part allows.
- **Every change is a line in `stock_moves`.** Stock on hand is the sum of the lines. Nothing overwrites it; a count adds the difference.
- **On hand** falls when an order ships. **Sellable** = on hand − what orders not shipped yet need. *(open to change)*

### What an order takes

For each order ShopDesk works out what it *should* have taken, compares that with the lines already written for it, and writes only the difference. So reading an order twice changes nothing, and linking a product later corrects the past.

| Order status | Takes |
|---|---|
| unpaid, to_confirm, to_ship, cancel_requested | nothing yet, but it is held back from sellable |
| shipping, delivered, completed, return_refund | its goods |
| cancelled | nothing more. What had already left stays out until it is received |
| other (the platform no longer lists it, and how it ended isn't known) | as before; held back, and listed to check |

Goods that come back go in only when someone receives them: sellable, damaged or never arrived. Only sellable ones return to stock.

### From when

Stock starts at the **opening**, with the numbers of a file. Orders placed before it count only if they were still open then and every line was known. Their goods are held back at once, and the opening figure is raised by the same amount, so **sellable equals the file's sellable**. Every other order from before the opening is already in the file's numbers and never moves stock. A newer file can be loaded over the first: what orders took, and what was bought in or came back, since that file was made is added to its numbers.

### Which goods a line is

By link (shop, product name and variant), else by SKU when it is exactly one of the goods. Never by a similar name; that is only suggested. A line that fits nothing takes nothing and is listed under **Chưa trừ kho**.

Its cost of goods follows the same link: what its goods cost on the day of the order. A combo costs what its parts cost together, and is unknown while one of them is. A price given for the listing or the combo itself is used instead, until the goods get a newer one, as a purchase gives them. Giá vốn says which goods a price comes from.

**Liên kết** offers up to three goods for each listing (`src/core/stock/suggest.ts`), and the owner presses the right one. It weighs the words both share against what tells kitchenware apart: size, steel, layers, with or without a lid, coating, price, SKU. Goods of another size are never offered. A product sold in several sizes gets no suggestion while its order doesn't say which one. Pieces that a source only counts ("+2 món khác") can't be linked, so the page says how many there are. Best sellers come first. The page shows the likeliest goods with a button to link them; the others, a search and "Không theo dõi" open from the row.

**Tìm sản phẩm khớp** links many at once, for the first 3 days after the start. Until then the shops still show the numbers that the old stock app wrote, so a listing and its goods show the same stock. It lists the goods that fit by words and have exactly that stock, where no other comes close and nothing the listing says speaks against it (lid, pieces, size, steel, coating, an extra pan or steamer, a price that is far off). With 3 or fewer left, equal numbers are common, so the words must point to the same goods. The owner sees each pair, the least certain first, takes out what is wrong, and presses once; one press undoes it. Nothing is linked without that press, and a link the owner made by hand stands.

## 3. Listings to change

ShopDesk doesn't write to the platforms. **Cần sửa trên sàn** lists each linked listing whose platform stock is above sellable, those that can oversell soonest first, and those at zero that could sell again. The shops that show the same goods wrong stand together, with the number to write said once. Each opens the shop's page in ShopDesk. The figure is as old as the last read of the shop; one older than a day says from when.

## 4. Purchases and debts

- A purchase is a draft, received or cancelled. Receiving writes stock lines and what is owed to the supplier; cancelling writes the opposite lines and never deletes any.
- Discount and extra costs are shared over the lines by value. The cost price becomes the moving average of what is on hand and what came in, from that day on. *(open to change)*
- **A debt is the sum of its entries** in `party_entries`, for suppliers and customers alike. A payment is an entry too, and a line in Sổ quỹ.

## 5. Wholesale and cash

- A wholesale order is an in-store sale with a customer, a price list, VAT and what was paid. The rest is owed. It prints as a delivery slip.
- **Sổ quỹ** has two accounts, cash and bank. Lines come from purchases, sales, debts paid, platform payouts and what is typed in. Bank statement lines are for matching only and are never added. A payout that had been paid when the owner counted the bank, but was imported only afterwards, isn't added: the count has it.

## 6. Not here

Stock written to platforms (needs official API access), e-invoices, more than one warehouse, a second user (#32, #36).

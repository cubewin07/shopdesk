# Files the owner imports (Thu chi → Nhập file)

How `src/core/import/` recognises a file, and how sure we are of each name. No real export has been seen yet: **the first real file of each kind should be checked against this list**, and only its header row (never its rows) copied here.

A column is matched only by its whole name (capitals, accents and punctuation don't matter; text in brackets is ignored if needed, but behind an amount only when it is on a short list that can't change it, such as VND or "đã gồm VAT": `Cost (USD)` and `Số tiền (nghìn đồng)` match nothing). A name that is wrong here therefore matches nothing, and the page asks the owner, whose choice is remembered per kind and platform; of several columns with one name, for the one that was chosen.

## Names from a public source

| File | Names | Source |
|---|---|---|
| TikTok Shop orders, English | Order ID, Order Status, Order Substatus, Cancelation/Return Type, Seller SKU, Product Name, Variation, Quantity, SKU Unit Original Price, SKU Subtotal After Discount, Order Amount, Created Time, Delivered Time, Tracking ID, Buyer Username. The row under the header explains each column | a public copy of an export (Google Sheet `1I69bscoKwayNXzoUEb_3nLmSbgr0KvRM`) |
| Lazada orders, English | orderItemId, sellerSku, createTime, orderNumber, deliveredDate, paidPrice, unitPrice, itemName, variation, trackingCode, status. One row per piece | a public copy of an export (Google Sheet `1mLxzKivHN1zf9Y-P--_97mDxg8EEugH9`); Peak's help article names orderNumber, paidPrice and status too |
| Lazada transactions | Transaction Date, Transaction Type, Amount, Statement, Paid Status, Order No, Order Item No, and the transaction types in `fee-names.ts` that are in English | Lazada's API documentation, GetTransactionDetails (lazada-sellercenter.readme.io) |
| Lazada transactions | fee_name | Supermetrics' field list |
| TikTok Shop finance | Order/adjustment ID, Type, Statement Date, Statement ID, Payout ID, Net sales | TikTok Shop's help pages (UK, Brazil), as labels on the screen, not as a header row |

## Names that are assumed

- **Shopee:** every name, Vietnamese and English, of orders, income and products. Public pages only show that orders have one row per product and income one row per order.
- **TikTok Shop and Lazada in Vietnamese:** every name.
- **TikTok Shop finance:** the header names of the fees, "Order settled time", "Total settlement amount", "Related order ID", "Payment ID".
- **Lazada:** the types "Affiliate Commission", "Shipping Fee Paid by Seller" and "Withholding Tax" as lines of their own.
- **Products, ads, other costs:** every name.
- **Bank statements:** every name. They are the usual words of Vietnamese statements (ghi nợ, ghi có, số tham chiếu), not copied from one bank.
- **Statuses:** the Vietnamese texts, and which return texts mean that the return went through (`order-status.ts`).
- **Shopee, "Chờ xác nhận":** read as unpaid, because Shopee's tab of that name holds unpaid orders too, and an unpaid order must never count as a sale. An order that was paid and only waits to be confirmed is then left out of sales until a newer file or read. On TikTok Shop and Lazada the same words mean "to be confirmed". Check with a real row.

## Rules that don't depend on names

- **Sales in a payout file** are kept only when they equal ShopDesk's own totals for more than half of at least 3 orders found in both. Platforms count sales before or after vouchers and shipping, and their files don't say which.
- **Fees** may be written below or above zero. The sign most commission, payment and tax cells have decides for the whole file; without such cells, whether sales less fees come to what was paid, then the sign of the other fees. In files with one row per fee, the amounts must have signs. When nothing settles it, nothing is imported.
- **Dates like 05/12/2026** are day/month unless a date in the file only works as month/day. When every date works both ways they are read as day/month, and the page asks the owner to check one.
- **A date on the 1st under "Tháng" or "Month"** means the whole month: that is what Excel makes of a typed 11/2026.
- **A long code Excel rounded** (5,8E+17, or any code of 16 digits or more in a number cell) is skipped, never repaired.
- **An older product file** never brings back a product the last read of the shop no longer had.
- **Payouts are added up** only when the owner says the file has every line of them.

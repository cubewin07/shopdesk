# Tổng quan and the shop's money: design

**Status:** the owner's side asked for "the best and overall metrics across all shops, cross platforms" and left the design to Claude (2026-12-29). Definitions marked *(open to change)* are Claude's defaults.
**Extends:** `2026-12-05-shopdesk-design.md` §6.3 and §6.8. **Issues:** #20, #22, #23, #24, #25, #26, #28, #29, #30, #34, #37.
**Picture:** `docs/design/overview/mock.png` (`mock.html` next to it; every figure is invented).

## 1. What the page answers, in this order

1. How much did we sell, and is that better than before?
2. What needs me now?
3. How much of it do I keep?
4. Which shop, and when?
5. Which platform is worth it?
6. Which products, and what is running out?
7. How well do we look after buyers?

It stays the enamelware page the owner likes: one tray, ruled lines, one cobalt ink. No tiles, no cards, no second look. Jade is good news and profit, lacquer is bad news or needs the owner, turmeric is something missing.

## 2. The page

From top to bottom:

| Part | What it shows |
|---|---|
| **Period** | Hôm nay, Hôm qua, 7 ngày, 30 ngày, Tháng này, then **Khác**: Tuần này, Tháng trước, Quý này, Năm nay, Chọn ngày. The chosen one of Khác takes its place as the label |
| **Scope** | One chip per platform that has a shop, with its dish, and a shop picker. Hidden while there is one shop. Every figure below follows it, except the to-do list, which is always everything |
| **Sales** | One band across the page: the headline with its change, then the other figures. Then the **sales chart**: sales, or the figure chosen in the band, per hour, day, week or month as cobalt columns, the period before as a short level on each, on the same scale. The best column carries its figure; pointing at a column says the rest beside it |
| **To do** | As before, plus buyers waiting too long, unusual orders and badly rated products. Only what is above zero. What is urgent is a row each, the rest a compact list below |
| **Money path** ("Đường tiền") | A sentence, *Cứ 100.000 ₫ bán ra, bạn giữ lại 25.100 ₫*, and under it one line per step, like a bill: Giá vốn, Phí sàn, Quảng cáo, Vận hành và khác, then Lãi ròng under a rule. Each has its name, its amount, its share, and a bar that starts where the one before it ends. Costs are pale blue, profit jade, so no colour needs a legend. On the right of the sentence: what the platforms have paid out. Below: what is missing or estimated, each with the way to fix it. A loss: *bạn lỗ …*, in lacquer, and the bars show costs only |
| **Board** | One line per shop: its sales with their change, its orders over the period as small columns on one scale for all shops, then its other figures. Name and sales stand in the same columns as in the comparison below. Buyers' messages are said beside the column pointed at. Days, weeks or months are chosen at the sales chart |
| **So các sàn** | One row per platform (or per shop): sales with change and bar, orders, cancelled and returned %, platform fees %, ads % and sales per 1 ₫ of ads, profit and margin, usual time to reply, rating. This replaces "Doanh thu theo sàn" |
| **Sản phẩm** | Top 10 by units, sales, profit or returns (the first five until asked for all), and **Đang giảm**: both periods and the change |
| **Sắp hết hàng** | As before |
| **Chăm sóc khách** | Beside the money path. Reply rate, usual (median) and average time to first reply, Claude and people apart; rating with the 5★ to 1★ split |
| **Xuất báo cáo** | The page as PDF or Excel (§7) |

**Charts and type.** Amounts are horizontal bars, time is one kind of column chart, and both start at a plain line without a track. Cobalt is sales, sky columns are orders, a thin sky level is the period before. Text is 13, 14, 15 and 20 px, with 18 for section titles; in a row only the main figure is semibold (`type-scale.test.ts`). Only the chosen period is a solid pill. The reasons: `2027-01-01-overview-look-design.md`.

At 1040 × 640 (the smallest window) nothing scrolls sideways; the comparison drops to its most useful columns.

## 3. Periods

Days are Vietnam time. A week starts on Monday.

| Period | Runs | Compared with |
|---|---|---|
| Hôm nay, Hôm qua, 7 ngày, 30 ngày | as today | the same length just before (today: the same hours of yesterday) |
| Tuần này, Tháng này, Quý này, Năm nay | from its first day until now | the same stretch from the start of the one before, never past its end |
| Tháng trước | the whole month | the whole month before it |
| Chọn ngày | both days included | as many days just before |

A comparison is shown only when ShopDesk holds every order of the earlier stretch and is still reading every shop it counts: a shop whose orders stopped coming in before the period's end would always look like a fall. The page then says until when its orders were read. Earlier days and weeks stand beside the ones that are as far into their own period; months of a quarter or a year are calendar months in both. The board draws hours up to 1 day, days up to 62 days, weeks up to 26 weeks, months above that; the owner can switch between those that make 2 to 62 columns.

## 4. What each figure means

Amounts are whole đồng.

- **Doanh thu** (sales before fees): the total of orders placed in the period, except unpaid, cancelled and returned. For Shopee orders that ShopDesk reads itself this is the price of the goods, not what the buyer pays: Shopee pays the shop for its own vouchers, and the delivery fee isn't the shop's. *(2026-12-30, so that it matches Sapo)* The order list, buyers' chats and Claude keep what the buyer pays.
- **Giá vốn** (cost of goods): for each sold line, quantity × the cost price valid **on the day the order was placed**. Changing a cost price later never changes older orders. A price typed for a product also takes over from the prices a file gave for one shop or one code of it. Returned goods that go back to stock are not charged: also when the platform still calls the order completed, as Shopee does, once somebody at the shop has received them fit to sell and the refund has been read *(2026-12-30)*. Damaged and missing pieces stay a cost.
- **Phí sàn** (platform fees): what the platform deducted from those orders, from its payout files or, for Shopee, as ShopDesk reads it from the shop's own pages (2026-12-30): commission (with service fees), payment fee, shipping fee, affiliate commission, return cost, tax withheld and other. Shopee's PiShip fee and the shop's own voucher are in *other*: sales are counted before vouchers. In-store sales have none.
- **Phí ước tính**: an order the platform hasn't settled yet has no known fees. If the same shop has at least 20 settled orders in the last 90 days, ShopDesk uses their share of sales, marks the figure **≈** and says for how many orders. Otherwise the fees are unknown. An order of which the files hold only a later refund or charge, and not the payment itself, isn't settled yet. *(open to change)*
- **Quảng cáo, vận hành, khác**: from Chi phí. A monthly cost is spread evenly over its days, so a week carries its share of the rent. An amount of 0 may be entered to say "none".
- **Chi phí chung**: costs that belong to no shop or platform. They count for all shops together only. Under a filter, and in So các sàn, they are left out and the page says how much.
- **Hoàn, trả hàng**: money given back on orders that still count as sold, and what the platforms kept for orders that were cancelled or returned. Both are real money lost, so they come off profit. Shown only when there are any. Not in the profit of single products. A source whose order total already leaves out the piece that came back (Lazada, one row per piece) doesn't lose it twice.
- **Lãi gộp** = sales − cost of goods. **Lãi ròng** = Lãi gộp − platform fees − Hoàn, trả hàng − ads − operating − other.
- **Tiền sàn đã trả** (money received): the net payouts of the orders of this period, so far.

### What isn't known

A figure ShopDesk doesn't have says so. It is never 0 and never a partial sum passed off as whole.

- An order with a line of unknown cost is left out of profit with its sales, and counted: *Chưa tính 14 đơn chưa có giá vốn (3,2 tr)*. It is never 100% profit.
- An order with unknown fees that can't be estimated is left out the same way.
- Profit is shown when the orders it covers make up at least 80% of sales. Below that the money path says what is missing and links to where to add it. The same goes for days: at least 80% of the period must have its orders read. *(open to change)*
- Costs of a shop whose orders aren't read are left out with its sales, and the page says how much.
- A discount on an order comes off its products in proportion, so that they add up to what was sold.
- No ad or operating cost entered for the period: profit is still shown, with *chưa nhập chi phí quảng cáo* beside it.

## 5. Where the money data comes from

| Data | Source |
|---|---|
| Orders | connectors, files (#20), in-store sales (#37) |
| Fees | payout files (#20); Shopee's own page for each finished order (2026-12-30), which also fills in what the goods of an older order sold for |
| Payouts | payout files (#20) |
| Cost prices, costs | typed in, or files |
| Bank entries | statement file |

Everything lands in one place whatever its source, keyed so that the same thing is never counted twice. A new page **Thu chi** in the rail (⌘0) holds it, in four parts: **Chi phí, Giá vốn, Đối soát, Nhập file**.

### Tables (migration 021; `settlement_reads` 030)

| Table | One row is | Never twice because |
|---|---|---|
| `imports` | one imported file | |
| `cost_prices` | a cost price from a date on, by SKU, or by product and variant | unique per product, shop and date |
| `costs` | an ad, operating or other cost, for a day or a month | unique `natural_key` for files |
| `settlements` | what the platform deducted and paid for one order (or an adjustment) in one payout | unique `natural_key` per shop |
| `settlement_reads` | when an order's fees were last asked for, and whether it was paid | one per order |
| `payouts` | one transfer from a platform | unique `ref` per shop |
| `bank_entries` | one line of a bank statement | unique `natural_key` |

An order settled twice (payment, then a refund) has two rows in `settlements`; its fees are their sum.

## 6. Orders, warnings and service

- **Six statuses** the owner works with, each with its count: chờ xác nhận, chờ lấy hàng, đang giao, giao thành công, đã hủy, trả hàng/hoàn tiền. `to_confirm` is a status of its own; delivered and completed share one.
- **Unusual orders** (#23): each names its reason and the figures behind it. Thresholds in Cài đặt; a warning can be dismissed.
- **Waiting too long** (#34): from the buyer's first unanswered message, 15 minutes to start with (30 until 2027-01-02), with quiet hours. Platform bots and the "please wait" message are not replies. A sticker, or a message that is nothing but a closing word or thanks ("ok", "cảm ơn shop": `config/topics/closings.vi.yaml`), starts no wait when the shop spoke last, here and in the reply figures; the inbox still shows it. Non-buyer chats and chats marked handled are left out.
- **Badly rated products** (#28): enough low ratings, in number and in share, so a single bad review never warns.
- **Where warnings go:** the page they belong to, Tổng quan, and a Mac notification, once per occurrence: right away for a waiting buyer, a low price or a large order, in a summary for the rest (`2027-01-02-owner-alerts-design.md`). **Not Telegram**, although the issues ask for it: nothing new is built there since the phone app was decided (2026-12-29). Phase 14c carries them to the iPhone, from the same list.

## 7. Files out and in

- **Export** matches the screen, filters included. Amounts and dates are real numbers and dates in Excel. Incomplete figures are marked. Text from buyers can't run as a formula. Each export and import is in Nhật ký. Files go only where the user chooses. The page sends only its question (period, scope, filters, sort); the main process reads the rows again, all of them, and asks for the place in the system's dialog. The PDF is a page ShopDesk writes itself, printed in a hidden window where nothing can run or load.
- **Import** never trusts a file: size and row limits, no formulas run, no links followed, bad rows listed with their line number while the good ones go in.

## 8. In-store sales (#37)

A shop of platform `store` ("Tại cửa hàng"): no website, no login, no Claude stage, not in the inbox. Its sales are orders like any other, without platform fees, with their own stock count.

- Recorded from Đơn hàng ("Ghi đơn tại cửa hàng", ⌘N): products found by name or scanned SKU, quantity, price, discount, payment; customer, note and time only when wanted. The first sale opens the store. A sale can be corrected or cancelled from its drawer, and a cancelled one stays in the list.
- The store's stock is counted by hand in Đơn hàng → "Hàng tại cửa hàng". A sale takes from it and a cancelled one gives back. A sale from before the last count leaves it alone: what was counted is what was left. What was never counted stays unknown, and the online shops' stock never changes.
- **The online shops decide whether the headline has a comparison, a complete period and a profit.** The store's own young age only counts when it is shown alone; otherwise starting it would hide all three for weeks. The page says in words from when the store's sales count (`OverviewReport.storeSince`).

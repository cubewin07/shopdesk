# Theo dõi đơn: from shipped to money in hand

**Status:** approved by the owner on 30/12. Steps 2 to 5 are built; the wallet (§8) waits for a try with the owner.
**Extends:** `2026-12-30-stock-and-trade-design.md` (Hàng hoàn) and `2026-12-29-overview-money-design.md` (Đối soát). **Needs:** PR 55, which reads what Shopee paid for each order.
**Why:** the owner can't rely on Shopee's word. An order can be marked completed or refunded while the money never came, came short, or was taken back later.

## 1. What was found on real orders (30/12, view only)

- **Shopee's order status hides returns.** A returned order reads as completed or cancelled. Returns have a page of their own, with their own stages and deadlines.
- **Paid isn't final.** For about one customer return in five, Shopee paid the order first and took the money back 3 to 11 days later.
- **A full return has a normal end.** Shopee takes back the price and gives back its fees, and PiShip covers the return shipping. Only the small PiShip fee stays charged.
- **Some returns end worse.** Affiliate commission, or a "Chương trình Marketing" charge, stayed charged after everything had come back.
- **Đối soát would call those orders right.** It takes the fees Shopee states as given, so it only finds sums that don't add up. It never asks whether a fee should be there.
- **The buyer's refund and what the shop is charged differ.** Shopee also takes back its own voucher's share. After a partial refund the shop is charged more than the buyer got.
- **A failed delivery is never paid out.** Its page only shows a forecast. A charge for it can go straight to the wallet.
- **Wallet and payout lists ask for the shop's password.** ShopDesk never enters it or goes around it.
- **No published rule was found** on commission after a return. ShopDesk therefore says "kept", never "wrong".

## 2. The rule

Four things are kept apart, each with its source and time. None is filled in from another.

| | Question | Source |
|---|---|---|
| A | What does Shopee say happened? | order status, return page |
| B | What does Shopee say it paid and took? | the order's income and every later change |
| C | Are the goods back? | somebody at the shop pressed received |
| D | Is the money there? | wallet lines, bank statement |

**An order closes by itself only when B is as expected and, if goods had to come back, C is done.** "Completed" or "Refunded" in A never closes anything. Until D has been checked the page says "Shopee báo đã trả", never "Đã nhận tiền".

One exception: goods that came back, and were settled, before ShopDesk began to follow the shop. Nobody was asked then, so the order closes with a note that says so instead of filling Cần làm with old parcels. Shopee leaves some old failed deliveries "waiting for the shop's check" for years; one that names no day to answer by counts as settled here.

## 3. The way of an order

| Stage | Begins when | Goes wrong when |
|---|---|---|
| Đang giao | it was shipped | no news for 10 days *(open to change)* |
| Chờ trả tiền | delivered | not paid by the deadline in Đối soát (14 days) |
| Đã trả, còn theo dõi | Shopee states a payment | anything is taken back, for 30 days |
| Khách trả hàng | it is on the return page | Shopee refunds before the goods are back |
| Hàng về, chờ kiểm | the carrier says it reached the shop | the shop hasn't received it, or the reply deadline is near |
| Đang khiếu nại | the owner marks it, or the return page says so | rejected, or no answer after 7 days |
| Xong | §2 holds | a later change opens it again |
| Mất tiền | the owner accepts the loss | – |

An order cancelled before it shipped isn't listed, unless it was charged for.

## 4. What should be left

ShopDesk works this out itself, then compares. Every difference names the charge and the amount.

| Case | Expected | Flagged |
|---|---|---|
| Sold, no return | price − own voucher − the shop's usual fees | an unusual fee, a refund, a later deduction that wasn't given back, not paid |
| Everything returned | minus the PiShip fee, nothing else | every other charge that stayed, by name |
| Part returned | the price of the pieces that stayed, less their fees | charged for more than the pieces that came back; fees not lowered |
| Refunded, goods not on their way back | – | always, until the goods are back: the shop may have lost both. Shows why Shopee refunded |
| On their way back | goods back | nothing new for 14 days, once the buyer has the money back or the delivery failed |
| Failed delivery | goods back; at most the PiShip fee | return shipping charged; goods not back |
| Lost or damaged on the way | compensation | none stated 7 days after the claim, or stated and not among the charges 7 days later. It never makes up for a fee that stayed |
| Goods "delivered back" | received by the shop | not received 2 days later |
| Taken back after payment | no more than the payment, plus the charges that may stay | more than that; or no return exists |

- The PiShip fee is read from the order itself, not a number in the code.
- The buyer's refund and the charge to the shop are both shown, with the voucher's share between them.
- What can't be decided says what is missing. It never counts as right.
- Tolerance is Đối soát's.

## 5. Wrong amounts and claims

A flagged order becomes a case: **Cần làm → Đã khiếu nại → Đã được trả / Chấp nhận mất**.
- The case holds the facts in time order, the charge in question, photos taken when the goods were received, and a text to copy.
- One button opens that shop's return page in ShopDesk. **The owner answers Shopee. ShopDesk never clicks there.**
- "Đã được trả" is set only by a line in B, never by A.
- Lost so far is summed by shop, month and reason, so that a repeated charge stands out.

## 6. The page

A sixth part of Tổng quan, **Theo dõi đơn**. Hôm nay gets its urgent lines.

```
Theo dõi đơn    [ Cần làm 7 ] [ Đang trả 12 ] [ Chờ tiền 41 ] [ Đã xong ]      Shop ▾  Tháng ▾

 Hết hạn hôm nay (2)
 #A1  Shop A   Hàng đã về, chưa kiểm            còn 3 giờ    [Đã nhận hàng]  [Mở trên Shopee]
 Tiền không đúng (3)
 #A2  Shop B   Giữ lại hoa hồng tiếp thị     −20.000đ        [Xem]  [Khiếu nại]
 Shopee nói đã trả, kho chưa nhận (2)
 #A3  Shop A   Giao về 28/12                                 [Đã nhận hàng]  [Chưa thấy]

 One order:  Shopee nói │ Shopee trả và trừ │ Hàng đã về │ Tiền đã về
             each with its lines, dates and where it was read
```

- Soonest deadline first, then the largest amount.
- "Đã nhận hàng" is the same act as in Kho → Hàng hoàn, so nothing enters stock twice. For an order that left before stock was opened, stock grows only if the carrier brought it back after the opening: what was back by then was already counted. Kho follows the same rule, says so, and doesn't receive again what was received here.
- It is pressed in the order itself, where a note and photos can go with it.
- A Mac notification comes 3 hours before a deadline, once. Deadlines within 24 hours are in the morning and evening summaries (`2027-01-02-owner-alerts-design.md`).
- When a shop couldn't be read, the page says since when. No news is never shown as good news.

## 7. Reading

- The return list of each Shopee shop: open returns every 30 minutes, finished ones once a day, back to 60 days before the start. First choice is the way orders are read now, where the shop's own page loads the list and ShopDesk only reads it.
- A return that appears or changes makes the order's income be read next, then daily until it closes, then weekly until 30 days after the last payment or change.
- An order that stays delivered for 14 days is asked about too: it may never be paid.
- It stops on a verification, a refusal or an unknown format, as the income reader does. A verification or "too many requests" stops both readers, a refusal only the one that got it. An unknown stage is stored and shown as unknown.
- The names of charges are kept, not only the kind they are summed under.

## 8. Money really there (D)

- **Wallet:** the owner opens Số dư TK Shopee inside ShopDesk and enters the password on Shopee's own page. ShopDesk reads the lines that the page then shows, and compares them with B. *To be tried first: whether each line names its order hasn't been seen.*
- **Bank:** withdrawals against the statement imported in Đối soát. A withdrawal covers many orders, so it proves the total, not one order.
- Lines without an order are listed on their own. That is where a charge can hide.

## 9. Steps

Each step is one pull request, tests first, invented data only.

1. **Look first:** watch the return list load in one shop, note its fields and stages, and make sanitized fixtures. Stop if it needs a forged signature.
2. **Read returns** and store them, with every change of stage.
3. **Judge:** §3 and §4 as pure code. Each row of §4 has a test, as do: paid, returned, taken back; two changes on one day; a return withdrawn; read twice; a gap in reading.
4. **The page**, receiving with photos, notifications, lines in Hôm nay.
5. **Cases** and the sums of what was lost.
6. **Wallet**, after one try with the owner at the screen.

After step 3, the rules run on a private copy against returns already looked through by hand: every known bad one must be found, and none of the normal ones flagged.

**Done on 30/12** on the 156 newest returns and failed deliveries of two shops, view only: every known bad one was found, with others of the same kind. Affiliate commission had never been given back after a full return, up to six weeks later. Ordinary orders and the third shop weren't part of it.

## 10. Not here

- TikTok returns and money: later, with its own plan. TikTok showed a verification before. Until then the page says that TikTok isn't checked.
- Lazada: not read by ShopDesk.
- Orders whose payment hasn't been read yet stand in Chờ tiền with that reason, not as unpaid. A first read takes hours.
- Answering returns, refunding or sending claims by itself.

# ShopDesk reads Shopee's fees itself

**Goal:** profit for Shopee shops, without downloading payout files.

**Spec:** `docs/superpowers/specs/2026-12-29-overview-money-design.md` (§4, §5). Findings: `docs/platforms/shopee.md` → "What Shopee takes off an order".

**Approach:** Seller Center's order page asks one unsigned call what an order brought in. ShopDesk asks the same call for each finished order, a few at a time, and stores the answer in `settlements`, where payout files already go.

## Constraints

- Read-only, from the shop's own logged-in page, one order at a time, 400 ms apart, 50 orders per read (every 10 minutes).
- A refusal or a verification stops the reading until the next login or restart.
- Shopee's own sums must hold (lines = group, groups = paid), or the order is left unknown. A line ShopDesk has no name for counts under its group, else as *Phí khác*, and is logged by name.
- Only money that has moved: Shopee's forecast for an order it hasn't paid out isn't stored. Until then the fees are estimated as before (§4).
- Fixtures are invented.

## What a person would notice if it went wrong

1. The same fees counted twice, once read and once from a file → an order a file has told about is never asked for, and a file finds the lines that were read (Task 2).
2. Đối soát calls an order overdue that ShopDesk only hasn't asked about yet → only an order Shopee was asked about after its deadline is overdue (Task 4).
3. A return after the payout is missed → paid orders are asked about again, once a week for 30 days (Task 2).
4. One odd order holds up all the others → it is remembered as unreadable and waits its turn (Tasks 1, 2).
5. Every restart asks about everything again → what was asked is stored (Task 2).

## Task 1: One order's answer

`src/connectors/shopee/order-income.ts`, `test/fixtures/shopee/order-income.json`

- [x] `orderIncomeRequest(orderCode)`, `toSettlements(json)`: the payment and each later adjustment, one line each

## Task 2: Which orders to ask about

`src/core/store/migrations/030_settlement_reads.sql`, `src/core/finance/settlement-reads.ts`

- [x] `due(shopId, limit)`, `record(shopId, reads)`
- [x] An older order learns what its goods sold for and Shopee's own number, so the order reader can look at it again: with its variants, its cost is known

## Task 3: Reading

`src/connectors/types.ts` (`readSettlements?`), `shopee-connector.ts`, `connector-host.ts`, `main.ts`

- [x] After each read of the orders; a failure is logged and never marks the shop

## Task 4: Đối soát

`src/core/reconcile/reconcile.ts`

- [x] A shop whose payouts were read needs no file
- [x] What was read says nothing about orders that weren't asked about

## Task 5: Check on real data

- [x] Shops' figures on a private copy: Shopee's sums hold, sales equal the orders' sales
- [ ] The installed app reads for a day without a verification

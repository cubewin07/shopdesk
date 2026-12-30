# ShopDesk reads TikTok orders itself

**Goal:** TikTok orders arrive with each line's size, SKU, quantity and price, read from the shop's own Seller Center page, so they lower the right stock. A shop that is logged out never looks freshly read.

**Spec:** `docs/superpowers/specs/2026-12-05-shopdesk-design.md` (§6.2, decision log 2026-12-29 "ShopManager is only a bridge"). Findings: `docs/platforms/tiktok.md` → "Orders, read by ShopDesk".

**Approach:** TikTok's order table holds each order's full record in the page. ShopDesk looks at that table: in the shop's own page while the owner has the orders open, and now and then in a hidden page of its own. It sends no request, wraps no function and clicks nothing. Shop Manager stays as the second source while it is there.

## Constraints

- TikTok shows a slider check soon after repeated page loads (seen on the second load, 2026-12-30). So: one page per read, at most three an hour and one more every 2 hours (after 30 minutes a shop counts as no longer read), one every 2 hours in all while Shop Manager has the shop's orders.
- A verification stops ShopDesk's own page loads until the owner has seen orders in the shop's page again. ShopDesk never touches the check.
- Buyers' names, addresses and phones stay in the page: the script takes only what an order line needs.
- An unknown status is `other`. A page in another format is reported, never guessed at.
- Fixtures are invented.

## What a person would notice if it went wrong

1. A shop logged out in Shop Manager looks up to date, and orders are missing → such a read stores what it has but doesn't count as a read (Task 3).
2. "Đủ từ" promises more than the 20 orders on the page → the page counts only back to its oldest order (Task 2).
3. An older status from Shop Manager replaces what TikTok's page said → an order only moves forward (Task 2).
4. The check appears again and again → page loads stop at the first one, and wait two hours after a page ShopDesk doesn't know (Task 2).
5. An order page left open for hours is taken for news → only a changed table counts, and it never sets an order back (Task 2).

## Task 1: What the page holds
`src/connectors/tiktok/{order-page,orders}.ts`, `test/fixtures/tiktok/order-table.json`
- [x] The in-page script: the table's orders, its paging, the open tab, loading, verification
- [x] `toTikTokOrder(raw, readAt)`: lines with size and SKU, cancelled lines left out, status by TikTok's own codes

## Task 2: The connector
`src/connectors/tiktok/tiktok-connector.ts`, `registry.ts`, `types.ts`
- [x] Reads the owner's open order page every 30 seconds, without loading anything
- [x] Its own hidden page when a read is due; stops at a verification
- [x] Merges with Shop Manager; chats, ratings and replies go through as before

## Task 3: A logged-out shop is not a fresh read
`connector-host.ts`, `shopmanager-connector.ts`
- [x] `onPartial`: the orders are right, but newer ones may be missing, so the shop's reading time stays
- [x] Shop Manager says a shop is disconnected → partial
- [x] Logged out everywhere → the shop asks for a login

## Task 4: Sizes from Shop Manager
- [x] TikTok orders get their lines from `sm_tiktok_order_get` (sizes and quantities only: its line prices include shipping, so they stay unknown)

## Task 5: Wiring
- [x] `workspacePage(shopId)` in the view host; `main.ts` puts Shop Manager's connector behind TikTok's own

## After installing
- [ ] First real read in the installed app, compared with Seller Center, with the owner

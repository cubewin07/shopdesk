# Tổng quan for the whole business, and Thu chi

> **For agentic workers:** each track is one session on its own branch. Tick only your own boxes. TDD, one commit per box or smaller.

**Goal:** Tổng quan answers how much was sold, how much is left, and which platform, shop and product is worth it, for any period. Thu chi holds the money data behind it.

**Spec:** `docs/superpowers/specs/2026-12-29-overview-money-design.md`. Picture: `docs/design/overview/mock.png`.

**Issues:** #20, #22, #23, #24, #25, #26, #28, #29, #30, #34, #37.

## Foundation (done, on `feat/overview-figures`)

- [x] `src/core/stats/period.ts`: periods, what each is compared with, and the board's columns
- [x] Migration 021 and `src/core/finance/`: `types.ts`, `SettlementsStore`, `CostsStore`, `CostPricesStore`, `BankStore`
- [x] `src/core/stats/sources.ts`: what Tổng quan needs from the other parts. `UNKNOWN_SOURCES` stands in until they are wired
- [x] `src/core/orders/sold.ts`: one rule for what counts as sold, `productKey`, `lineSales`
- [x] The Thu chi page (`src/renderer/components/money/`), four empty parts

## Rules for every track

- **Own files.** Work in your track's files. In shared files (`src/shared/ipc.ts`, `src/preload/preload.ts`, `src/main/main.ts`, `src/main/ipc.ts`, `src/renderer/i18n/vi.ts`, `src/renderer/App.tsx`, `src/core/events.ts`) only add your own lines, grouped together, next to the most closely related ones. Don't reorder, reformat or rename anything there.
- **IPC** of a new part goes in its own `src/main/<part>-ipc.ts` with `zod` on every argument, like `claude-ipc.ts`. `main.ts` only calls it.
- **Migrations:** only the number given to your track. 020 is left free for `feat/one-answer-per-question` (PR #46): a missing number runs whenever it arrives, so the two can merge in either order. If you need none, leave it unused.
- **Contracts** in `sources.ts`, `finance/types.ts` and `period.ts` are shared. Adding an optional field is fine; say so in your report. Changing or removing one is not: ask first.
- **Never guess:** what isn't known is `null` and is said in words. Never 0, never a partial sum shown as whole.
- **Look:** the enamel tokens in `src/renderer/index.css`, ruled lists (`overview/List.tsx`), `SegmentedControl`, `Dialog`, `Drawer`. No tiles, no card grids. Colour only where it means something, never alone. Read the mock first. Vietnamese strings in `vi.ts`, plain words, no jargon.
- **Smallest window:** 1040 × 640 with no sideways scrolling. Everything works from the keyboard and has a name for screen readers.
- **Test data is invented:** cookware, fake names and ids. No real shop, no real platform, nothing sent to a buyer.
- **Nothing on `src/telegram/`.** Where an issue asks for Telegram, emit an `AppEvent` and show a Mac notification (spec §6).
- **Checks before each commit:** `pnpm lint`, `pnpm typecheck` and `pnpm test`, side by side. Don't run the whole e2e suite: the orchestrator does that. You may run one e2e file of your own.
- **Don't** push, open a pull request, comment on issues, merge other branches or touch other worktrees.

## Track A: the page (#29), branch `overview-page`

Files: `src/core/stats/overview.ts`, `src/renderer/components/overview/`, `src/renderer/state/useOverview.ts`. Migration: none.

- [x] `overview.get(query)` takes `{ period: PeriodSpec; bucket?; platform?; shopId? }`, and every figure follows it except the to-do list
- [x] The report carries `finance` (now and before), `service`, the three warnings, and `platforms`: the same figures per platform and per shop
- [x] Period picker with Khác and chosen dates; scope chips and shop picker
- [x] The money path, with its loss, missing and estimated states. Without enough known it is a sentence and a link into Thu chi, never an empty bar
- [x] So các sàn, by platform and by shop, replacing `Platforms.tsx`
- [x] Board by day, week or month
- [x] Top 10 with Lãi, and Đang giảm: at least 5 sold in the earlier period, down 20% or more, only when both periods are complete
- [x] Chăm sóc khách
- [x] `test/e2e/tour.e2e.ts` shows the new states

## Track B: files in (#20), branch `file-import`

Files: `src/core/sheet/` (reading and writing .xlsx and .csv), `src/core/import/`, `src/main/import-ipc.ts`, `money/ImportsPage.tsx`, `src/core/stats/shop-sync-store.ts`. Migration: 022.

- [x] `src/core/sheet/`: read .xlsx (ZIP with `node:zlib`, no new dependency) and .csv (UTF-8 with or without BOM, comma, semicolon or tab) into rows; write .xlsx with real numbers and dates, for track H. Limits: 30 MB file, 300 MB unpacked, 200.000 rows. Never runs formulas or follows links
- [x] Six kinds: orders, products with stock and cost price, payouts, ad spend and other costs, bank statement. Columns are found by name, ignoring case and accents; the owner can correct the match, and it is remembered per kind and platform
- [x] A preview before anything is written: rows that are new, already known and skipped, each skipped one with its line number and reason
- [x] Order files: one order over several rows becomes one order; the same order from a connector is the same row; newer data wins; a cancelled order with an empty amount still counts
- [x] What a file covers extends `order_sync`, also backwards, without ever claiming days it doesn't hold; `via = 'file'` when nothing keeps the shop up to date
- [x] Payout files, including those with one row per fee, become one settlement per order and payout
- [x] Each import is in Nhật ký and in the list on the page

## Track C: costs and profit (#24, #25), branch `costs-profit`

Files: `src/core/finance/` (except `settlements-store.ts` and `bank-store.ts`), `src/main/finance-ipc.ts`, `money/CostsPage.tsx`, `money/CostPricesPage.tsx`. Migration: none (number 022 went to track B).

- [x] Finding a line's cost price on the day of the order: by SKU, then shop with product and variant, then product and variant, then product alone when it has a single cost
- [x] `Finance implements FinanceSource`, exactly as spec §4: coverage, estimates, gaps, monthly costs per day, shared costs
- [x] Giá vốn: every product sold or stocked, those sold without a cost first, with the sales they hold back; one price for several variants; history per product
- [x] Chi phí: add, change, delete; filters by platform and period; totals per kind; ads as a share of sales and sales per 1 ₫ of ads; per-order fees by part, read-only; a kind that jumped against the period before
- [x] Every change is in Nhật ký with the old value

## Track D: orders (#22, #23), branch `orders-flags`

Files: `src/core/orders/`, `src/renderer/components/orders/`, `src/connectors/*/` where orders are mapped, `src/main/orders-ipc.ts`. Migration: 023.

- [x] `to_confirm` is an order status of its own everywhere statuses are listed, mapped only where the platform says so
- [x] Search in the store by order id, buyer, product and SKU without accents, over every order and not only the 500 loaded; counts for the six statuses of spec §6 from the store
- [x] The buyer's name on an order where the source gives it. When it doesn't, the order says so, and Đơn hàng của khách never looks as if the buyer has no orders. Never linked by display name alone
- [x] Platform filter; sorting by date, total and status
- [x] `unusualOrders()`: the rules of #23 with the figures behind each, thresholds in Cài đặt, a filter in Đơn hàng, dismissing, `AppEvent` and Mac notification once per order and reason

## Track E: service (#28, #34), branch `service-stats`

Files: `src/core/stats/replies.ts`, `src/core/reviews/`, `src/renderer/components/reviews/`, `src/main/service-ipc.ts`. Migration: 024.

- [x] `replies(scope)`: from the buyer's first unanswered message to the first real reply, Claude and people apart, by shop, day and hour
- [x] `waitingTooLong()` with the limit and quiet hours in Cài đặt; `AppEvent` and Mac notification once per wait
- [x] `ratings(scope)`; on Đánh giá the 5★ to 1★ split for a chosen period
- [x] What buyers complain about, by plain word lists in `config/`, each count opening its reviews
- [x] `badlyRatedProducts()`: at least 3 low ratings and 20% of the product's ratings in 30 days; adjustable; once per occurrence
- [x] The questions buyers ask most, by the same plain word lists

## Track F: Đối soát (#26), branch `reconcile`

Files: `src/core/reconcile/`, `src/core/finance/settlements-store.ts`, `bank-store.ts`, `src/main/reconcile-ipc.ts`, `money/ReconcilePage.tsx`. Migration: 026.

- [x] Every order is one of khớp, lệch, chờ sàn trả, quá hạn chưa trả. Defaults, adjustable: 1.000 ₫ and 14 days after delivery or, without that date, after the order
- [x] Differences, largest first, with their total and which part differs
- [x] A payout opens to its orders, and is matched to a bank entry by itself only when exactly one fits (amount, and up to 5 days later), else by hand; undoing a match
- [x] Bank entries in that match nothing; payouts per platform
- [x] Every match by hand is in Nhật ký

## Second round (after A to F are merged)

### Track G: in-store sales (#37), branch `store-sales`. Migration: 025

Files: `src/core/store-sales/`, `src/main/store-sales-ipc.ts`, `src/renderer/components/store/`.

- [x] Platform `store` ("Tại cửa hàng") in `PLATFORMS`, `shops` and every exhaustive list, with a mark of its own. Rebuilding `shops` must not touch a single row of the tables that point at it: tested on a filled database at schema 24
- [x] Never in the inbox, Claude stages, duty, connectors, sessions, Seller Center views, reviews or Đối soát
- [x] A sale: products with quantity and price, discount, payment method, customer optional. Entered in seconds from the keyboard, corrected and cancelled later, each change in Nhật ký with the old value
- [x] A sale is an order (`OrdersStore.upsert`), and the shop's orders are complete from its first day, so Tổng quan, profit, Đơn hàng, products and filters take it like any platform. No platform fees
- [x] The store's own stock count, going down with a sale and back up with a cancelled one. Online stock never changes

### Track H: files out (#30), branch `export-reports`. Migration: none

Files: `src/main/export/`, `src/main/export-ipc.ts`, `src/renderer/components/ui/ExportButtons.tsx`. The files are made in `src/main`, not `src/core`: they use the page's own words (`sales.ts`, `money.ts`, `compare-rows.ts`, `product-rows.ts`), so a file can't say something else than the screen.

- [x] The business report of Tổng quan for the chosen period and scope: Excel with one sheet per part, PDF to read or print
- [x] The current list of Đơn hàng, Chi phí, Đối soát and Đánh giá as Excel, with the filters and the sort on screen, and every row, not only those shown
- [x] Real numbers and dates. Unknown is an empty cell with its reason in words, estimated and incomplete figures are marked, and the first sheet says what the file covers
- [x] Text never runs as a formula, also in a file opened by other programs than Excel
- [x] Saved only where the owner chooses, and each export in Nhật ký, without buyers' data in the entry

## Bringing it together (orchestrator)

- [x] Merge A to F, wire the sources in `main.ts`, full checks
- [x] G and H, merged the same way (H built on this branch)
- [ ] Demo data that fills every part of the page; every page looked at in 1440 × 900 and 1040 × 640
- [ ] Review of the whole branch, fixes, pull request

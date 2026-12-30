# Theo dõi đơn Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Follow every Shopee order from shipped to money in hand, and name each đồng and each parcel that is missing.

**Architecture:** The Shopee connector reads the return list, and keeps the names of an order's charges. `src/core/tracking` stores returns, receipts and cases, and judges each order in pure code. One IPC area, `track`, feeds a new part of Tổng quan.

**Tech Stack:** TypeScript strict, better-sqlite3, zod 4, React 19, vitest.

**Spec:** `docs/superpowers/specs/2026-12-30-order-tracking-design.md`

## Global Constraints

- Shopee's status never closes an order. Goods count as back only when somebody at the shop said so.
- ShopDesk never answers a return, refunds or claims, and never clicks in Seller Center.
- Reading stops on a redirect, 403, 418, 429 or code 90309999. An unknown stage is stored as `unknown`, never guessed.
- Tolerance and the 14 days come from `ReconcileRules`. The PiShip fee is read from the order.
- Public repo: invented codes, names and amounts only.
- UI strings in `src/renderer/i18n/vi.ts`. Each commit green on lint, typecheck and test.

## What was seen on 30/12 (view only)

- `POST /api/v4/seller_center/return/return_list/get_exceptional_case_list` answers without a signature. Body: `language`, `is_reverse_sorting_order`, `page_number` (from 1), `page_size` (40), `flow_tab` 1, `case_tab`, `sorting_field`, `platform_type` `sc`.
- `case_tab` 1: returns (`entity_type` 2). 2: cancelled (1). 3: failed deliveries (3). `sorting_field` 1: by deadline, those waiting for the shop first. 2: by request date, newest first.
- `error` 0 is success. `data.exceptional_case_list[]`: `order_sn`, `return_id` (0 when none), `return_sn`, `display_refund_amount` ("150000.00", đồng), `display_compensation_amount` ("-" when none), `request_reason_text`, `request_solution_text`, `header.status_text_key`, `header.hint_text`, `seller_action_due_date` (seconds, 0 or absent when none), `forward_logistics_info` and `reverse_logistics_info` with `aggregated_logistics_status` (0 none, 4 delivered, 5 failed) and `latest_logistics_status_update_time`, `product_items[]` with `amount` and `returned_amount`.
- One order can have two rows: a return and a failed delivery.

## Review Focus

- Two rows for one order: one entry on the page, the goods asked about once. (Task 4)
- A return the buyer withdraws after it was listed: no loss, no goods to wait for. (Task 4)
- Goods that came back before tracking began: not listed as lost by the hundred. (Task 4)
- An accepted loss, then another deduction: the order comes back. (Task 5)
- Part of an order returned: the pieces the buyer kept aren't "missing", nor put back in stock. (Task 3)

---

### Task 1: Read the return list

**Files:** create `src/connectors/shopee/return-list.ts` with tests, `test/fixtures/shopee/return-list.json`; modify `src/connectors/types.ts`, `shopee-connector.ts`, `docs/platforms/shopee.md`.

**Interfaces — produces:**
```ts
type ReturnStage = 'coming'|'check'|'review'|'shopee'|'disputed'|'refunded'|'withdrawn'|'ended'|'rejected'|'lost'|'won'|'claiming'|'claim_won'|'claim_lost'|'compensated'|'unknown';
interface PlatformReturn { key: string; kind: 'return'|'failed_delivery'; platformOrderId: string; code: string; stage: ReturnStage; stageRaw: string; hint: string; reason: string; instant: boolean; refund: number|null; compensation: number|null; delivered: boolean; goodsBackAt: string|null; replyBy: string|null; items: { name: string; variant: string; quantity: number; returned: number }[] }
PlatformConnector.listReturns?(o: { full: boolean }): Promise<PlatformReturn[]>
```
- [ ] Tests: maps each stage key; unknown key → `unknown`; amounts; "-" → null; delivered back → `goodsBackAt`; a body that doesn't match throws `ReturnFormatError` with field names only.
- [ ] Reader: a normal read asks page 1 of both sortings for tabs 1 and 3; `full` asks up to 4 pages by request date. 400 ms between calls, one row per `key`, stops when refused, then not asked again until the next login.
- [ ] Commit.

### Task 2: Store returns, keep the names of charges

**Files:** migration `031_order_tracking.sql`; `src/core/tracking/returns-store.ts`; `src/core/finance/types.ts`, `settlements-store.ts`, `settlement-reads.ts`; `order-income.ts`; `connector-host.ts`.

**Produces:** `ReturnsStore.record(shopId, list, { full })` → number changed, `.of(shopId)`, `.readAt(shopId)`; `SettlementInput.charges?: { name: string; label?: string; amount: number }[]` (as Shopee signs them), `SettlementsStore.charges(shopId)` → by order.
- [ ] Tests: a changed stage leaves a line in `return_changes`; the same read twice changes nothing; an order whose return changed is due for its income at once, one with an open return daily; watched for 30 days after its last payment or change.
- [ ] Host: read after the orders at most every 30 minutes, full once a day; a failure is logged and leaves the shop as it is.
- [ ] Commit in two steps: charges, returns.

### Task 3: Goods back

**Files:** `src/core/stock/returns.ts`, `src/core/tracking/receipts.ts`.

**Produces:** `Receipts.mark(shopId, orderId, outcome: 'good'|'damaged'|'missing', note)`, `.of(shopId)`; `ReceivedLine.kept?: number`.
- [ ] Tests: Hàng hoàn lists a completed order that is on the return list; `kept` pieces go nowhere; receiving in Kho counts as a receipt; a mark without goods known leaves stock alone.
- [ ] Commit.

### Task 4: Judge

**Files:** `src/core/tracking/judge.ts` with tests. Pure.

**Produces:** `judge(facts: TrackFacts): Verdict`, `Verdict { stage: TrackStage; problems: Problem[]; undecided: string|null }`, `Problem { kind; amount: number|null; name?: string; by?: string; since?: string }`.
Kinds: `reply_due`, `goods_not_received`, `refunded_no_goods`, `kept_charge`, `later_charge`, `compensation_missing`, `overdue`, `differs`, `unusual_fee`, `claim_unanswered`.
- [ ] One test per row of spec §4, plus: paid, returned, taken back; two changes on one day; withdrawn; two rows; back before tracking began; money not read yet is undecided, never fine.
- [ ] Commit.

### Task 5: Cases and the page's data

**Files:** `src/core/tracking/cases.ts`, `src/core/tracking/tracking.ts`; `src/core/stats/overview.ts` (counts for Hôm nay).

**Produces:** `Tracking.page(now)`, `Tracking.order(shopId, orderId)`, `Cases.set(shopId, orderId, 'claimed'|'accepted'|null, problems, note)`.
- [ ] Tests: accepting hides only the problems accepted; claimed and then paid back shows `recovered`; losses by shop, month and reason; TikTok and unread shops are named as not checked.
- [ ] Commit.

### Task 6: IPC, page, alerts

**Files:** `src/shared/track.ts`, `areas.ts`, `src/main/track-ipc.ts`, `src/main/return-watch.ts`; `src/renderer/components/track/*`; `BusinessNav`, `App`, `Todo`, `vi.ts`.
- [ ] Page: Cần làm, Đang trả, Chờ tiền, Đã xong; one order's four columns; receive, claim, accept, photos, open on Shopee.
- [ ] Alerts 24 and 3 hours before a deadline, once each, also across a restart.
- [ ] Unit tests, one e2e with invented data, looked at in 1440 × 900 and 1040 × 640.

### Task 7: Prove it

- [ ] Run the rules on a private copy against the returns looked through by hand: each known bad one found, no normal one flagged. Delete the copy.
- [ ] Lint, typecheck, tests, e2e; review the whole branch; pull request with invented pictures.

### Later, with the owner at the screen

Wallet (spec §8): its fields haven't been seen, so it gets its own plan after one try.

# ShopManager Approve-All (Rollout Step 3) Implementation Plan

> **For agentic workers:** implement task by task, test first, and commit after each task (and each distinct step). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** After the shadow week, ShopDesk really sends to Shopee and TikTok buyers through ShopManager, but only what the owner approves or writes. Every Claude reply and template answer is a draft on his phone, and ✅ Gửi / ✏️ Sửa sends it. The daily digest shows how drafts were handled, so he can judge when a shop is ready for Tự động (step 4).

**Spec:**
- `docs/2026-12-13-chat-autopilot-discovery.md` §6, step 3 ("every draft goes to Telegram, and ✅ sends it through ShopManager"), §4.7 (re-check before every send)
- `docs/superpowers/specs/2026-12-05-shopdesk-design.md` §6.4 (outbox: send **and confirm**)

**What already exists:**
- Approve-all *is* `dryRun: false` with every ShopManager shop in Chỉ soạn nháp. The shadow week's exit puts the shops there.
- In `draft_only`, Claude's `send_reply` and template answers become escalations, and Telegram cards carry the buyer's messages, orders and draft.
- ✅ and ✏️ go through the outbox, and the connector re-checks freshness in ShopManager right before sending.

**Owner decisions (2026-12-21):**
- The holding message stays as it is. After the delay (10 min by default) it goes out through the outbox if the owner hasn't answered.
- The digest continues in approve-all, with approval stats.

## Global constraints

- Only `OutboxProcessor` reaches `sendText`, and there is no new send path.
- **Never send a buyer the same reply twice.** A send whose outcome is unknown (timeout, unreadable answer) is never retried blindly.
- Tests use fakes only. Nothing touches a real ShopManager.

## Task 1: send and confirm, with no blind retries

Today a ShopManager timeout throws `unreachable`, and the processor retries three times. If the first call did reach the buyer, they get the reply up to four times.

- [x] The connector splits send failures into two kinds:
  - **Definite:** `unauthorized`, `tool_not_allowed`, `tool_error`. Nothing was sent, so they keep their error and the usual retries.
  - **Uncertain:** `unreachable`, `bad_response`, `http_error`. The connector re-reads the conversation from ShopManager:
    - If the shop's newest message is our text (whitespace-normalised) and arrived since the send started, it's a success.
    - Otherwise it returns `unconfirmed`.
    - If the re-read fails too, it also returns `unconfirmed`.

  Tests with a fake client.
- [x] Processor: `unconfirmed` is permanent, so it fails at once and isn't retried. Chat cause: "chưa chắc đã gửi — xem trên sàn trước khi gửi lại". Telegram's send-failed alert names the cause. Tests.
- [x] Commit per step.

## Task 2: Settings says approve-all plainly

- [x] `ShopManagerStatus` gets `autoShops` (ShopManager shops in Tự động). With dry run off, the status line reads:
  - with no shop in auto: "Duyệt hết — chỉ gửi khi bạn bấm Gửi hoặc tự trả lời"
  - otherwise: "Đang gửi thật — N shop Tự động"

  Tests.
- [x] Commit.

## Task 3: the digest during approve-all

- [x] Core `approvalDigest(db, since, until)` covers ShopManager and Sapo shops only:
  - drafts made (escalations opened)
  - sent as-is (`sent_draft`), edited (`sent_edited`), ignored, expired, still waiting
  - replies the owner wrote himself (outbox `human_app` sent)
  - holding messages sent
  - failed sends

  Tests with a seeded DB.
- [x] Vietnamese text, `tg.approvalDigest`. It opens with "Duyệt hết". When there were drafts, it shows the share sent unchanged: "x/y nháp gửi nguyên văn". Tests.
- [x] The job's `active` and `compose` choose by stage:
  - shadow week while dry run is on
  - approve-all while dry run is off and ShopManager serves shops

  Audit `shopmanager.approval_digest`. Tests. Commit.

## Task 4: verify

- [x] `pnpm lint && pnpm typecheck && pnpm test` and `pnpm e2e` are green.
- [x] Settings line: the dev Mac has no ShopManager token, so it can only show "Chưa có mã kết nối". The approve-all lines are covered by unit tests and need checking on the shop's computer.
- [x] Write down the owner's steps to move from the shadow week to approve-all, and what to watch for in the first days.

Verified 2026-12-21: lint and typecheck are clean, 962 unit tests pass, and e2e passes 11/11.

## Moving from the shadow week to approve-all (on the shop's computer)

1. **Read the last digests first.** "Tin Claude sẽ tự gửi" and the drafts should look right, and "tin ShopManager không tìm thấy" should be near zero for the shops being switched on.
2. **Switch to approve-all.** In `shopmanager.local.json`, set `"dryRun": false` and restart ShopDesk.
   - Telegram should say "Đã tắt chạy thử ShopManager … Chỉ soạn nháp".
   - Settings → ShopManager should read "Duyệt hết — chỉ gửi khi bạn bấm Gửi hoặc tự trả lời".
3. **Leave every ShopManager shop in Chỉ soạn nháp.** Choosing Tự động for a shop is step 4, not this one.
4. **The holding message still goes out.** If a draft waits past the delay in Settings → Duyệt tin (10 min by default), the handbook's holding message is sent. Set it to "Không gửi" there if no message should go without a tap.
5. **First days, watch for:**
   - **"chưa chắc đã gửi — xem trên sàn trước khi gửi lại"** on Telegram or in the chat. ShopManager didn't confirm the send. Look in Seller Center before resending, since the buyer may already have it.
   - **"Gửi tin … thất bại"** alerts. Look in Nhật ký for the cause.
   - **The evening digest.** The share of drafts sent unchanged ("x/y nháp gửi nguyên văn") is the number that says when a shop is ready for Tự động.

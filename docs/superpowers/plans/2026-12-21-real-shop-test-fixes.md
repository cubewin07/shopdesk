# Real-shop test fixes Implementation Plan

> **For agentic workers:** Work through the tasks in order, ticking each checkbox as you go. Steps use checkbox (`- [ ]`) syntax. TDD and a commit per step, as in AGENTS.md.

**Goal:** Fix what the first test against the owner's real Kimcook (Shopee) and TikTok shops found (2026-12-21), and make the fake platform behave more like the real inboxes we saw, before Phase 7.

**Spec:** `docs/superpowers/specs/2026-12-05-shopdesk-design.md` §6.1 (session health), §6.2 (connectors, fake), §6.4 (pipeline), §6.6 (MCP), §6.7 (Telegram).

## Decisions (user, 2026-12-21)

- Shops whose platform has no data connector yet (Shopee, TikTok and Lazada until Phases 7–9) are **web only**. They show a grey "Chỉ xem web" status instead of "Đang hoạt động", Claude's `get_overview` says so, and the mode **Tự động** can't be chosen for them.
- When the **owner** types a multi-line reply in the inbox, it goes to the buyer as **one** message, exactly as typed (current behaviour, unchanged). Claude's `split_lines` stays as it is.
- **Non-buyer conversations** (other shops' ads, platform vouchers, vendor pitches): Claude **never replies** and they are **marked handled**. They never appear in "Chưa trả lời", never wake Claude or the autopilot and raise no notification. The owner can still open them and reply by hand.

## What the test found

1. Telegram long polling stopped with `409 Conflict` at startup. The error was only logged, so Settings kept saying "Đang chạy" and the owner's button taps were never received.
2. The fake connector numbers messages `m-1, m-2…` from scratch on every launch. After a restart, new messages collide with stored ones and are silently dropped as duplicates ("Giả lập khách nhắn" did nothing 11 times; "Chị Lan" has no messages).
3. Real shops show "Đang hoạt động" although nothing is read from them.
4. Small issues: the composer's guard error stays up after new buyer messages; Nhật ký shows raw reason codes and labels the owner's manual sends "Hệ thống"; the Settings section menu highlights the section above the one in view; a leftover `src/telegram/zz-debug.test.ts`.
5. The fake inbox is unlike real ones: no non-buyer conversations, no locked conversations, text-only messages.

---

### Task 1: Telegram notices stopped polling and retries

**Files:** `src/telegram/grammy-port.ts`, `src/telegram/fake-telegram-api.ts`, `src/main/telegram-host.ts`, `src/renderer/i18n/vi.ts`, `src/shared/ipc.ts`, tests.

- [x] `startGrammyBot` takes `onStopped(reason)` and calls it when long polling ends with an error (not on a deliberate `stop()`). The fake API can answer `getUpdates` with `409 Conflict`. Test: a 409 calls `onStopped` once.
- [x] `TelegramHost` passes `onStopped`: it sets state `error` with code `telegram_polling_stopped`, and retries `start()` after `RETRY_MS`. Test with a fake `makeBot`. Vietnamese string for the new code.
- [x] Commit.

### Task 2: Fake connector message IDs are stable and unique

**Files:** `src/connectors/fake/fake-connector.ts`, its test.

- [x] Seeded messages get IDs derived from the seed (`seed-<buyer>-<n>`), the same on every launch, so a restart re-ingests nothing. Messages created at runtime (simulated buyers, sends) get IDs unique across launches (`m-<launch id>-<n>`). Test: two connector instances never share a runtime ID, and their seed IDs are equal.
- [x] Commit.

### Task 3: "Chỉ xem web" for shops without a data connector

**Files:** `src/core/domain.ts`, `src/connectors/registry.ts`, `src/main/shops/shop-manager.ts`, `src/mcp/read-tools.ts`, `src/renderer/components/ShopRail.tsx`, `SettingsView.tsx`, `ShopStatusBanner.tsx`, `src/renderer/i18n/vi.ts`, tests.

- [x] `core/domain.ts`: `hasDataConnector(platform)`, true only for `fake` for now; Phase 7 adds `shopee`. The registry uses it to pick the stub. Test.
- [x] `ShopManager.setMode` rejects `auto` for a web-only shop (`web_only`). `get_overview` adds `dataAccess: 'connected' | 'web_only'` per shop, and the tool description tells Claude that web-only shops have no data. Tests.
- [x] UI: rail and Settings show "Chỉ xem web" with a grey dot; the Tự động segment is disabled with a tooltip; the shop view shows a one-line banner saying ShopDesk doesn't read this shop's chats yet. Tests.
- [x] Commit per step.

### Task 4: Small UI and log fixes

- [x] Composer: a guard error clears when the conversation changes or a new buyer message arrives. Test.
- [x] Nhật ký: guard reasons in Vietnamese; manual sends from the inbox are recorded as `operator`. Tests.
- [x] Settings section menu highlights the section actually in view. Test.
- [x] Delete `src/telegram/zz-debug.test.ts`.
- [x] Commit per step.

### Task 5: Fake inbox looks like a real one

**Files:** `src/connectors/types.ts`, `src/core/store/migrations/011_counterpart.sql`, `src/core/inbox/inbox-store.ts`, `src/core/replies/event-feed.ts`, `src/core/replies/reply-service.ts`, `src/main/notifications.ts`, `src/connectors/fake/fake-connector.ts`, renderer, tests.

- [x] `Conversation.counterpart?: 'buyer' | 'non_buyer'` (connectors set it only from platform data; default `buyer`). Stored on the conversation. A non-buyer conversation is always `handled`, never `needs_reply`, and a new message doesn't reopen it. Tests.
- [x] Non-buyer conversations never become `buyer_message` feed events or notifications; `sendReply`/`escalate` return `invalid: not_a_buyer`. The owner's manual send still works. Tests.
- [x] Fake seeds: one non-buyer conversation (another shop's promotion), one **locked** conversation (`sendText` fails with `conversation_locked`), and non-text messages (image, sticker, product card, order card). The inbox shows non-text messages with a short Vietnamese label and marks non-buyer conversations. Tests.
- [x] Commit per step.

### Task 6: Verify

- [x] `pnpm lint && pnpm typecheck && pnpm test` and `pnpm e2e` green.
- [x] In the running app: Telegram status, "Chỉ xem web" on Kimcook/TikTok, simulate buyer works after a restart, fake non-buyer and locked chats behave as decided.
  - Telegram shows the error and retries every minute, but each retry gets 409 again: another computer or service polls the same bot token. Not a ShopDesk bug; the owner has to stop the other poller or issue a new token.
  - Found: a send to a locked chat is retried 3 times, then fails with nothing in the thread (the typed text disappears); Nhật ký shows "Hệ thống · send_failed" without the cause. Spec §6.4 step 5 doesn't say what the thread shows. Follow-up.

## Task 7: Failed sends show in the chat (spec §6.4 step 5; decision 2026-12-21)

A reply that ShopDesk hasn't delivered must never vanish. Design:

- **The thread shows the conversation's unsent messages** (outbox `queued`, `sending`, `failed`, not dismissed) after the platform's messages, in the sender's bubble (Bạn / Claude), faded:
  - queued / sending: "Đang gửi…"
  - failed: red outline and "Chưa gửi được: <cause>", with **Thử lại** and **Bỏ**.
- **Thử lại** sends the same text again as a new owner reply (`human_app`) through the whole pipeline (guard, freshness against the latest message, pacing), then dismisses the failed one. It never resends the old outbox row.
- **Bỏ** dismisses it (`dismissed_at`, migration 012; audit `outbox.dismissed`, actor operator). Failed messages stay until dismissed or retried.
- **Causes in Vietnamese** (`vi.inbox.sendFailed`): `conversation_locked`, `stale`, `interrupted` (may have reached the buyer, check the platform first), `shop_removed`, `send_failed`.
- **Errors that can't succeed on retry** (`conversation_locked`) fail at once. The stored reason is the connector's error when it is a known one, otherwise `send_failed`.
- **Nhật ký:** `outbox.failed` is credited from the origin like the other outbox entries, and its reason reads in Vietnamese.

- [x] Processor: permanent errors fail at once with their own reason. Tests. Commit.
- [x] Outbox `unsent(conversationId)` and `dismiss(id)`, migration 012, IPC + preload. Tests. Commit.
- [x] Thread bubbles with Thử lại / Bỏ. Tests. Commit.
- [x] Nhật ký actor and reason. Tests. Commit.
- [ ] Checks, e2e, and the locked fake chat in the running app.

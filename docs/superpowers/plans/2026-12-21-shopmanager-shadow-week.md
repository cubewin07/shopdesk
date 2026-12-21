# ShopManager Shadow Week (Rollout Step 2) Implementation Plan

> **For agentic workers:** implement task by task, test first, and commit after each task (and each distinct step). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ShopDesk can run a week in shadow mode on the shop's computer. AutoShopee ShopManager detection, drafting and Telegram run for real, but nothing reaches a buyer. Every reply that *would* have gone out is recorded. Once a day the owner gets a digest of what would have happened.

**Why now:** On 2026-12-13 the owner decided that ShopManager is the only source for Shopee and TikTok (`docs/2026-12-13-chat-autopilot-discovery.md` §5–6). Step 1, the engine, is merged (#14). On 2026-12-21 the user chose this shadow week as the next phase, instead of the roadmap's native Shopee connector.

**Spec:**
- `docs/2026-12-13-chat-autopilot-discovery.md` §6, step 2 ("detection, drafting and Telegram run for real, but sends are only logged. Daily digest")
- `docs/superpowers/specs/2026-12-05-shopdesk-design.md` §6.4 (outbox)

## Global constraints

- **Dry run stays the default.** `shopmanager.local.json` `dryRun` defaults to `true`. Nothing in this plan turns it off. Only the owner does, by editing the file.
- **Only `OutboxProcessor` reaches `sendText`.** No new send path.
- **The gate and guard only make things safer.** Shadow mode changes what a dry-run *outcome* looks like. It never changes what is allowed to send.
- **Leaving the shadow week never starts auto-sending.** The rollout goes approve-all (step 3) before auto-send (step 4).
- Development and tests use fakes only. ShopManager doesn't run on the development Mac.

## Task 1: a dry-run send is a shadow outcome, not a failure

Today `sendText` returns `dry_run`. The processor retries it 3 times, then marks it `send_failed`. Telegram gets a "Gửi tin thất bại" alert, and the chat shows a red failure.

- [x] The processor treats `dry_run` as permanent. It fails at once with cause `dry_run`, after one attempt. Tests.
- [x] Notifier: there is no "send failed" alert for `dry_run`. When the owner approved from Telegram (`owner_telegram`), the owner gets one "🧪 Chạy thử: …" note saying the reply was recorded and not sent. Tests.
- [x] Chat: an unsent `dry_run` reply is grey and labelled "Chạy thử: chưa gửi cho khách". It has **Bỏ** only (a retry would only be recorded again). Nhật ký names the cause the same way. Tests.
- [x] Commit per step.

## Task 2: the app shows the engine's state

- [x] `ShopManagerWiring.status()` returns `{ enabled, hasToken, dryRun, connected, shops }`. `connected` comes from a live `health()` call (false when it fails). IPC `shopmanager:status` and preload. Tests.
- [x] A Settings section "AutoShopee ShopManager" shows one status line:
  - Tắt
  - Chưa có mã kết nối
  - Không kết nối được
  - Chạy thử — chỉ ghi lại, không gửi
  - Đang gửi thật

  It also shows the number of shops, and says that dry run is switched in `shopmanager.local.json`. Tests.
- [x] A ShopManager shop's view and inbox thread show a "Chạy thử" note while dry run is on. Tests.
- [x] Commit per step.

## Task 3: leaving the shadow week never auto-sends

- [x] While dry run is on, the engine remembers it (setting `shopmanager.shadowSeen`). On the first start with dry run off after that:
  - every ShopManager shop in `auto` goes back to `draft_only`
  - this is audited as `shopmanager.shadow_ended`
  - the owner gets a Telegram note ("Đã tắt chạy thử … bật Tự động từng shop khi sẵn sàng")
  - the setting is cleared

  Native and fake shops are untouched. Tests.
- [x] Commit.

## Task 4: a daily shadow digest

- [x] Core `shadowDigest(db, since, until)` counts, for ShopManager and Sapo shops only:
  - buyer messages received
  - detections ShopManager couldn't match (`shopmanager.unmatched`)
  - replies Claude would have auto-sent (`dry_run`, AI origin)
  - replies the owner approved (`dry_run`, owner origin)
  - escalations opened
  - template answers

  Tests with a seeded DB.
- [x] Vietnamese digest text (`telegram/strings.vi.ts`), with Claude runs and cost from `RunsStore.summarySince`. `nextDigestAt(now)` gives 21:30 Asia/Ho_Chi_Minh, today or tomorrow. Tests.
- [x] Main wiring: while dry run is on and there are ShopManager shops, send the digest at 21:30 every day and audit `shopmanager.shadow_digest`. Commit.

## Task 5: verify

- [x] `pnpm lint && pnpm typecheck && pnpm test` and `pnpm e2e` are green.
- [x] In the running app on the dev Mac, where ShopManager isn't running, Settings shows the engine's state correctly.
- [x] Write down what the owner must do on the shop's computer to start the week:
  - ShopManager running
  - token imported
  - `dryRun` left on
  - Telegram paired
  - only one program polling the bot

Verified 2026-12-21: lint and typecheck are clean, 946 unit tests pass, and e2e passes 11/11. On the dev Mac, Settings → ShopManager reads "Chưa có mã kết nối ShopManager … 0 shop" (ShopManager isn't installed there).

## Starting the shadow week (on the shop's computer)

1. **Shop Manager.** Open AutoShopee Shop Manager. Check that Shopee and TikTok are connected and that the TikTok chat tab is in sync (discovery §4.1).
2. **Token.** `~/.claude.json` must have `mcpServers.shopmanager` with its `Authorization` header. ShopDesk imports the token into its secret store the first time it starts. Nobody types or pastes the token into ShopDesk.
3. **Dry run.** Leave `shopmanager.local.json` without `dryRun`, or set it to `true`. Settings → ShopManager must read "Chạy thử — chỉ ghi lại, không gửi cho khách" and show the shop count.
4. **Telegram.** Pair the owner's phone in Settings → Telegram. Make sure **only ShopDesk** polls the bot: stop `scripts/shopdesk-telegram-bot.cjs` and any other copy. Otherwise Settings shows "Lỗi: bot ngừng nhận tin".
5. **Sapo tab.** Keep Chrome open on the Sapo inbox with the ShopDesk extension (detection). ShopManager's own 90 s poll is the backup.
6. **During the week.** A digest arrives every evening at 21:30. Escalations still come as Telegram cards, and anything approved is recorded, not sent.
7. **Ending the week.** Set `dryRun: false` and restart ShopDesk. Every ShopManager shop comes back in Chỉ soạn nháp (rollout step 3, approve-all), and the owner turns Tự động on shop by shop later.

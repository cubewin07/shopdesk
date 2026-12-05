# Phase 5: Telegram Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner runs the shop from his phone. Every escalation arrives in Telegram as a card with **✅ Gửi · ✏️ Sửa · 🤖 Bảo Claude · ❌ Bỏ qua**. He gets reminders, alerts (login needed, shop degraded, send failed, Claude's duty session gone quiet, host sleeping or offline) and the commands `/status`, `/pause`, `/resume` and `/pending`.

**Architecture:**
- **`src/telegram/`** is Electron-free and, apart from one adapter file, grammY-free.
  - `OwnerBot` holds the logic: pairing, allow-list, commands, card actions and the edit/instruct text flow. It takes normalized incoming updates and talks to Telegram through a small `TelegramPort` interface, so it is unit-tested with a recording fake.
  - `TelegramNotifier` turns `EventBus` events and a 60-second tick into cards, card edits, reminders and alerts.
  - `grammy-port.ts` is the only file that imports grammY: long polling, plus the `TelegramPort` implementation.
- **Owner actions reuse `ReplyService.act`.** A new `by: 'owner'` option sends with origin `owner_telegram` and audits the actor as `owner`, so the whole §6.4 pipeline still applies.
- **Main process:**
  - `TelegramHost` starts and stops the bot when the token changes. The token lives in `SecretStore` under `secretKeys.telegramToken` and never goes back to the renderer.
  - IPC carries pairing and status to a new **Telegram** section in Settings.
  - `powerMonitor` and a network check feed host alerts.
- **Testing:** a fake Telegram Bot API HTTP server (`src/telegram/fake-telegram-api.ts`) is used by the adapter's integration test and by the e2e test. The e2e points the app at it with `SHOPDESK_TELEGRAM_API_ROOT`. Automated tests never reach `api.telegram.org`.

**Tech Stack:** TypeScript, `grammy@^1` (long polling), better-sqlite3, React 19, vitest, Playwright `_electron`.

**Spec:** `docs/superpowers/specs/2026-12-05-shopdesk-design.md`:
- §6.4 (owner actions, the guard on the owner's text, reminders, `/pause` and `/resume`)
- §6.5 (📌 Ghi nhớ → handbook proposal)
- §6.7 (pairing, card contents, alerts, commands)
- §6.8 (Settings → Telegram pairing)
- §6.10 (allow-listed chats only)
- §6.16 (duty session watchdog)

**Out of scope:**
- The daily "I'm alive" summary and an external heartbeat (§6.15 puts them in Phase 9, hardening)
- Zalo
- Webhooks: long polling only

## Global Constraints

- **Allow-list:**
  - Only allow-listed **private** chats can see data or act.
  - Anything from another chat is ignored, except `/start <code>`, which gets one fixed reply and reveals nothing.
  - Group, supergroup and channel updates are always ignored, even from a paired user.
- **Pairing codes:**
  - 8 characters from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, using `crypto.randomInt`
  - one-time use, valid for 10 minutes, and only one live code at a time
  - burned after 5 wrong `/start` attempts
- **Bot token:**
  - Stored only through `SecretStore` (`secretKeys.telegramToken`). If encryption is unavailable, fail; never fall back to plaintext.
  - Never logged, audited, sent to the renderer, or written into errors.
  - IPC validates it with `/^\d{5,15}:[A-Za-z0-9_-]{30,64}$/`.
- **Pipeline:** owner actions go through `ReplyService.act(..., { by: 'owner' })`. That means origin `owner_telegram`, the content guard and the freshness check. The guard blocks and the bot explains why; nothing rewrites text and nothing auto-sends. Reminders and expiry never send anything to a buyer.
- **Card format:**
  - Cards use `parse_mode: 'HTML'`. All buyer, shop, draft and owner text is HTML-escaped (`& < >`).
  - Each buyer line is cut to 300 characters, at most 10 lines are shown, and the whole card is ≤ 4000 characters (Telegram's limit is 4096).
  - Callback data is `a:<send|edit|instr|ign|mem>:<escalationId>` (≤ 64 bytes).
- **Lint boundary:** `src/telegram` must not import `electron`, `src/main`, `src/renderer` or connector implementations (extend the `.oxlintrc.json` override). Only `src/telegram/grammy-port.ts` imports `grammy`.
- **Language:** Telegram strings are Vietnamese, in `src/telegram/strings.vi.ts`. Labels shared with the app (escalation categories and reasons) move to `src/shared/labels.vi.ts`.
- **Timing defaults** (settings keys; spec §7 leaves the values to the builder):
  - `telegram.reminderMinutes` = 30
  - `telegram.dutyAlertMinutes` = 10
  - alert throttle: the same alert key at most once per 15 minutes
  - tick every 60 s
- **Commits:** at least one per task, each under ~300 lines, and every commit leaves `pnpm lint && pnpm typecheck && pnpm test` green.

## Review Focus

1. **A stale button.** The owner taps Gửi on a card that was already handled in the app, has expired, or was tapped twice. Nothing must be sent. The tap is answered "Mục này đã được xử lý" and the card is edited to show its real outcome. (Task 5)
2. **Hostile or huge buyer text.** HTML or markup such as `<b>`, `&`, `</code>`, or a 5,000-character message, must not break or inject into the card. The card must still be sent and stay ≤ 4000 characters. (Task 3)
3. **Strangers.** A chat that isn't paired, a group chat, or someone guessing codes must never get buyer data or trigger an action. A code dies after 5 wrong tries. (Task 4)
4. **Telegram is down, the token is bad, or nobody is paired when an escalation opens.** The app keeps working, and the card is sent by a later tick once Telegram works. A bad token shows as an error in Settings, not a crash. (Tasks 6, 8, 9)
5. **The owner's ✏️ Sửa text is blocked by the guard,** for example because it contains a phone number. Nothing is sent, the bot lists the reasons in Vietnamese, and it keeps waiting for corrected text. (Task 5)

---

### Task 1: Telegram store and reminder bookkeeping

**Files:**
- Create: `src/core/store/migrations/006_telegram.sql`, `src/telegram/telegram-store.ts`, `src/telegram/telegram-store.test.ts`
- Modify: `src/core/escalations/escalations-store.ts` (+ test), `.oxlintrc.json` (add `src/telegram/**` to the override `files`)

**Interfaces:**
- Produces:
  - `TelegramStore(db, now?)` with:
    - `chats(): PairedChat[]`
    - `isAllowed(chatId: string): boolean`
    - `addChat(chatId: string, name: string): void` (upsert)
    - `removeChat(chatId: string): boolean`
    - `cardsFor(escalationId: string): { chatId: string; messageId: number }[]`
    - `saveCard(escalationId, chatId, messageId): void` (upsert)
  - `PairedChat { chatId: string; name: string; pairedAt: string }`
  - `EscalationsStore.dueForReminder(olderThanMs: number): Escalation[]`: pending, `reminded_at IS NULL`, older than the cutoff, live shops only
  - `EscalationsStore.markReminded(id: string): void`

- [ ] **Step 1: Write the failing tests**
  - `telegram-store.test.ts`:
    - `addChat` then `isAllowed('42')` → true; `removeChat('42')` → true, then `isAllowed` → false.
    - `saveCard('e1','42',7)` twice with message ids 7 then 9 → `cardsFor('e1')` equals `[{chatId:'42',messageId:9}]`.
  - `escalations-store.test.ts`: an escalation opened 31 minutes ago (inject `now`) is in `dueForReminder(30*60_000)`. After `markReminded` it is not. A 29-minute-old one never is, and neither is a resolved one.
- [ ] **Step 2: Run** `pnpm test src/telegram src/core/escalations`. Expected: FAIL (module missing / `dueForReminder` is not a function).
- [ ] **Step 3: Implement:**
  - Migration: `escalations.reminded_at TEXT`; `telegram_chats(chat_id TEXT PRIMARY KEY, name TEXT NOT NULL, paired_at TEXT NOT NULL)`; `telegram_cards(escalation_id TEXT NOT NULL, chat_id TEXT NOT NULL, message_id INTEGER NOT NULL, PRIMARY KEY(escalation_id, chat_id))`.
  - The store and the two escalation methods.
  - The lint override.
- [ ] **Step 4: Run** `pnpm test`. Expected: PASS. Then confirm the boundary: a temporary `import 'electron'` in `src/telegram/telegram-store.ts` makes `pnpm lint` fail. Remove it.
- [ ] **Step 5: Commit** `feat(telegram): store paired chats, cards and reminder state`

### Task 2: Owner actions through ReplyService

**Files:**
- Modify: `src/core/replies/reply-service.ts`, `src/core/replies/reply-service.test.ts`

**Interfaces:**
- Produces: `ReplyService.act(escalationId, action, text?, opts?: { by?: 'operator' | 'owner' }): ActResult`.
  - With `by: 'owner'`, send and edit use origin `owner_telegram`, and the audit actor is `owner`.
  - The default `'operator'` keeps today's behaviour.

- [ ] **Step 1: Write the failing tests** (use `replyFixture()`):
  - `owner edit sends as owner_telegram and audits the owner`: open an escalation, then `act(id,'edit','Dạ shop đổi size cho mình ạ',{by:'owner'})` → `{status:'done'}`. The queued outbox row has origin `owner_telegram`. The newest audit entry has actor `owner` and action `escalation.sent_edited`.
  - `owner text with a phone number is blocked and the escalation stays pending`: `act(id,'edit','gọi 0901234567',{by:'owner'})` → `{status:'blocked', reasons:['phone']}`, `escalations.get(id).status === 'pending'`, and nothing is queued.
- [ ] **Step 2: Run** `pnpm test src/core/replies`. Expected: FAIL (origin is `human_app` / actor is `operator`).
- [ ] **Step 3: Implement** the option. `resolve()` takes the actor.
- [ ] **Step 4: Run** `pnpm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(replies): owner actions send as owner_telegram`

### Task 3: Escalation cards

**Files:**
- Create: `src/shared/labels.vi.ts`, `src/telegram/strings.vi.ts`, `src/telegram/cards.ts`, `src/telegram/cards.test.ts`
- Modify: `src/renderer/i18n/vi.ts` (use the shared labels; keep the existing keys working)

**Interfaces:**
- Produces:
  - `categoryLabel(category: string): string` and `reasonLabels(reason: string): string` (comma-separated codes → Vietnamese, unknown codes kept as-is) in `labels.vi.ts`.
  - `CardData { escalation: Escalation; shopName: string; platform: Platform; buyerName: string; buyerTexts: string[]; orders: OrderSummary[] }`, where `OrderSummary { platformOrderId: string; status: OrderStatus; total: number; items: string }`.
  - `renderCard(d: CardData): { text: string; keyboard: InlineKeyboard | null }`. `InlineKeyboard = { text: string; data: string }[][]`.
    - Pending: two rows, `[✅ Gửi, ✏️ Sửa]` and `[🤖 Bảo Claude, ❌ Bỏ qua]`. Gửi is omitted when there is no draft.
    - Resolved: no buttons, except **📌 Ghi nhớ** (`a:mem:<id>`) for `sent_edited` and `instructed`.
  - `escapeHtml(s: string): string`.

- [ ] **Step 1: Write the failing tests:**
  - A pending card contains the platform badge and shop name, the buyer name, `Đổi trả/Hoàn tiền`, the reason in Vietnamese, every buyer line, the order line (`#2790`, `289.000đ`), and the draft. Its keyboard data is exactly `[['a:send:e1','a:edit:e1'],['a:instr:e1','a:ign:e1']]`.
  - Buyer text `<b>x</b> & </code>` appears as `&lt;b&gt;x&lt;/b&gt; &amp; &lt;/code&gt;`.
  - 12 buyer lines of 5,000 characters each → only the last 10 are shown, each line ≤ 301 characters (with `…`), and `text.length <= 4000`.
  - No draft → no `a:send:` button.
  - `status: 'sent_edited', ownerText: 'Dạ ok ạ'` → the text contains `✏️ Đã gửi tin chủ shop sửa` and `Dạ ok ạ`, and the keyboard is `[['a:mem:e1']]`. `expired` → `⌛ Hết hạn, không gửi gì` and the keyboard is `null`.
- [ ] **Step 2: Run** `pnpm test src/telegram/cards.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement.**
  - Format money with `Intl.NumberFormat('vi-VN')` + `đ`.
  - Trim in this order until the card fits: older buyer lines first, then the draft (with `…`).
  - Move the category and reason labels out of `vi.ts` into `labels.vi.ts`, and have `vi.ts` re-export them under the same keys, so the renderer tests stay green unchanged.
- [ ] **Step 4: Run** `pnpm test`. Expected: PASS.
- [ ] **Step 5: Commit**, in two parts:
  - `refactor: share escalation labels between the app and Telegram`
  - `feat(telegram): escalation cards`

### Task 4: OwnerBot — pairing, allow-list and commands

**Files:**
- Create: `src/telegram/port.ts`, `src/telegram/pairing.ts`, `src/telegram/owner-bot.ts`, `src/telegram/test-helpers.ts`, `src/telegram/owner-bot.test.ts`

**Interfaces:**
- Consumes: `TelegramStore` (Task 1), `renderCard` (Task 3), `ReplyService`, `Settings`, `EscalationsStore`, `InboxStore`, `AuditLog`, `EventFeed.lastActivityAt()` (added in Task 7; until then `OwnerBotDeps.duty` is `() => { onDuty: boolean; lastActivityAt: string | null }`).
- Produces:
  - `TelegramPort`:
    - `send(chatId: string, text: string, keyboard?: InlineKeyboard | null, opts?: { forceReply?: boolean }): Promise<number>` (message id)
    - `edit(chatId: string, messageId: number, text: string, keyboard?: InlineKeyboard | null): Promise<void>`
    - `answer(callbackId: string, text?: string): Promise<void>`
  - `Incoming`:
    - `{ kind: 'message'; chatId: string; chatType: 'private' | 'group' | 'supergroup' | 'channel'; name: string; text: string }`
    - `{ kind: 'callback'; id: string; chatId: string; chatType: …; messageId: number; data: string }`
  - `PairingCodes(now?)` with:
    - `issue(): { code: string; expiresAt: string }` (replaces any live code)
    - `consume(code: string): 'ok' | 'invalid'`. Case-insensitive; returns invalid once expired, used, or after 5 wrong tries.
  - `OwnerBot(deps: OwnerBotDeps)` with:
    - `handle(u: Incoming): Promise<void>`
    - `cardData(escalationId: string): CardData | null`
    - `sendCard(escalationId: string): Promise<void>`: to every paired chat, saving each card
    - `refreshCards(escalationId: string): Promise<void>`: edits the saved cards; if none were saved, sends them
  - `OwnerBotDeps { port, store, pairing, replies, escalations, inbox, orders, shops, handbooks, settings, audit, bus, duty, now? }`
  - `test-helpers.ts`: `telegramFixture()` builds on `replyFixture()` and adds a `RecordingPort` (`sent`, `edits`, `answers` arrays; `send` returns increasing ids), `PairingCodes`, `TelegramStore` and an `OwnerBot`. Helpers: `pm(text, chatId='42')` and `tap(data, chatId='42', messageId)`.

- [ ] **Step 1: Write the failing tests:**
  - **Pairing:**
    - `issue()` then `pm('/start ' + code.toLowerCase())` → chat 42 is allowed. The reply contains `Đã ghép nối`. The audit has `telegram.paired`, and the bus emits `{type:'telegram.changed'}`.
    - Using the same code again from chat 43 → not allowed, and the reply is `Mã không đúng hoặc đã hết hạn`.
  - **Codes:** after 5 wrong codes, the right code is rejected. An expired code (now + 11 min) is rejected.
  - **Strangers:**
    - From an unpaired chat, `/status`, `/pending`, plain text and a callback produce no `send` or `edit` with data, and no state change. The callback is answered `Không có quyền`.
    - A paired user writing from `chatType: 'group'` is ignored completely.
  - **Commands:**
    - `/pause` → `settings.isPaused()` is true, the reply contains `Đã tạm dừng Claude`, and the audit actor is `owner`. `/resume` reverses it.
    - `/status` lists each shop as `<badge> <name> · <mode> · <session>`, plus the pending count, the needs-reply count, paused yes/no and Claude on duty yes/no.
    - `/pending` with two pending escalations sends 2 cards and saves them. With none, it replies `Không có gì cần duyệt`.
    - `/help` and an unknown command list the commands.
- [ ] **Step 2: Run** `pnpm test src/telegram/owner-bot.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement.** Add `{ type: 'telegram.changed' }` to `AppEvent`. Chat IDs are strings everywhere (Telegram IDs exceed 2^31).
- [ ] **Step 4: Run** `pnpm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(telegram): pairing, allow-list and owner commands`

### Task 5: OwnerBot — card actions and the text flow

**Files:**
- Modify: `src/telegram/owner-bot.ts`, `src/telegram/owner-bot.test.ts` (or `owner-bot.actions.test.ts` if the first file passes ~300 lines)

**Interfaces:**
- Consumes: `ReplyService.act(..., { by: 'owner' })` (Task 2), `HandbookStore.propose(scope, text, reason)`.
- Produces: callback handling for `a:<action>:<id>`, and the pending-input state per chat: `{ escalationId, kind: 'edit' | 'instr', promptedAt }`. It expires after 15 minutes and is cleared by `/cancel`, by another button, or by success.

- [ ] **Step 1: Write the failing tests** (pair chat 42 first, open an escalation with draft `Dạ shop kiểm tra ạ`, and send its card):
  - **Gửi:** `tap('a:send:<id>')` → the escalation is `sent_draft`, one outbox row has origin `owner_telegram` and text `Dạ shop kiểm tra ạ`, and the tap is answered `Đã gửi`. The card is edited to the resolved render, with no Gửi button.
  - **Stale tap:** tapping Gửi again, or tapping Gửi after `replies.act(id,'ignore')` from the app → nothing new is queued, and the answer is `Mục này đã được xử lý`. The card is edited to show `❌ Đã bỏ qua`.
  - **Sửa:** `tap('a:edit:<id>')` → a force-reply prompt containing `Gõ tin gửi cho Khách Hà`. Then `pm('Dạ shop đổi size M cho mình ạ')` → `sent_edited`, with the outbox text exactly that. The card now shows the 📌 Ghi nhớ button.
  - **Sửa blocked:** `pm('zalo 0901234567')` while waiting → nothing queued, the escalation is still pending, and the reply contains `Có số điện thoại` and `Có từ bị sàn cấm`. A following `pm('Dạ shop gửi lại ạ')` succeeds.
  - **Bảo Claude:** `tap('a:instr:<id>')` then `pm('Cho khách đổi size, shop chịu phí ship')` → the escalation is `instructed` with `ownerText` equal to that text, and **nothing is queued to the buyer**.
  - **Bỏ qua:** `tap('a:ign:<id>')` → `ignored`, nothing queued.
  - **Cancel:** `/cancel` while waiting → the reply `Đã hủy`. The next plain text is not sent to a buyer.
  - **Ghi nhớ:**
    - `tap('a:mem:<id>')` after an edit → one handbook proposal with scope `shop:<shopId>`, the owner's text, and reason `Chủ shop trả lời qua Telegram`. The card button is removed.
    - Tapping it twice → still one proposal.
    - `a:mem:` on an escalation that wasn't edited or instructed → `Không có gì để ghi nhớ`.
  - **Garbage:** malformed callback data (`a:send:`, `x`) → answered, no error thrown.
- [ ] **Step 2: Run** `pnpm test src/telegram`. Expected: FAIL.
- [ ] **Step 3: Implement.** Map the `ActResult` cases to Telegram replies:
  - `blocked` → the reasons through `reasonLabels`, and stay waiting
  - `stale` → `Khách vừa nhắn thêm — xem lại thẻ mới nhất`, then refresh the card
  - `invalid: not_pending` → the stale-tap path
- [ ] **Step 4: Run** `pnpm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(telegram): owner answers escalations from Telegram`

### Task 6: TelegramNotifier — cards follow escalations, reminders, retry

**Files:**
- Create: `src/telegram/notifier.ts`, `src/telegram/notifier.test.ts`

**Interfaces:**
- Consumes: `OwnerBot.sendCard` and `refreshCards`, `EscalationsStore.dueForReminder` and `markReminded` (Task 1), `TelegramStore.cardsFor`, `Settings.get`.
- Produces: `TelegramNotifier(deps: { bot: OwnerBot; bus; escalations; store; settings; port; log; now? })` with:
  - `start(): void` subscribes to the bus
  - `tick(): Promise<void>`
  - `alert(key: string, text: string): Promise<void>` (Task 7 uses it)
  - `dispose(): void`

  Behaviour:
  - `escalation.changed` with status `pending` → `refreshCards` (which sends when there is no card).
  - Any other status → `refreshCards`.
  - `tick()`:
    1. For every pending escalation with no saved card, it sends one. This is the retry after a Telegram outage or with no paired chats.
    2. For each `dueForReminder(reminderMinutes)`, it sends `⏰ Nhắc: <buyer> (<shop>) chờ duyệt <N> phút` to each paired chat, as a reply to the card, and marks it reminded.

- [ ] **Step 1: Write the failing tests** (`telegramFixture()` + notifier):
  - Opening an escalation sends one card per paired chat (2 chats → 2 cards).
  - `replies.act(id,'send')` from the app → both cards are edited to the resolved render.
  - A port whose `send` rejects while the escalation opens → no throw and no card. The error goes to `log` without the token. After the port recovers, `tick()` sends the card, and a second `tick()` sends nothing new.
  - With no paired chats, an escalation opens and nothing is sent. Pair a chat, then `tick()` → the card is sent.
  - A reminder: at +31 minutes `tick()` sends one `⏰ Nhắc` per chat. At +45 minutes it sends nothing more. `telegram.reminderMinutes = 5` makes it due at +6 minutes.
  - `expireStale` → the card shows `⌛ Hết hạn, không gửi gì`.
- [ ] **Step 2: Run** `pnpm test src/telegram/notifier.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Swallow Telegram's "message is not modified" error on edit.
- [ ] **Step 4: Run** `pnpm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(telegram): cards follow escalations, with reminders and retry`

### Task 7: Alerts and the duty watchdog

**Files:**
- Modify: `src/telegram/notifier.ts` (+ test), `src/core/replies/event-feed.ts` (+ test)

**Interfaces:**
- Produces:
  - `EventFeed.lastActivityAt(): string | null`: updated when a wait starts and when it ends. `EventFeed.onDuty(): boolean` is `waiterCount() > 0`.
  - `TelegramNotifier.host(event: 'suspending' | 'online_again', since?: string): Promise<void>`.

  Alerts, each throttled per key for 15 minutes:
  - `session.changed` state ≠ `ok` → `🔐 <shop> cần đăng nhập lại` or `… cần xác minh` (key `session:<shopId>`)
  - `connector.error` → `⚠️ <shop> đang lỗi kết nối` (key `connector:<shopId>`)
  - `outbox.failed` → `❗ Gửi tin cho <buyer> (<shop>) thất bại` (key `failed:<outboxId>`)
  - the duty watchdog in `tick()`: if Claude was on duty since start (`lastActivityAt` ≠ null), isn't on duty now, the app isn't paused, and more than `telegram.dutyAlertMinutes` have passed since `lastActivityAt` → `😴 Claude đã ngừng trực hơn N phút — mở Claude Code và chạy /mcp__shopdesk__on_duty` (key `duty`). It fires once. When Claude is on duty again → `✅ Claude đã trực lại` (once).
  - host: `💤 Máy chủ sắp ngủ — tin nhắn sẽ không được trả lời` and `📶 Máy chủ có mạng lại (mất mạng từ HH:mm)`

- [ ] **Step 1: Write the failing tests:**
  - EventFeed: `lastActivityAt()` is null before any wait, and set after `wait()` starts and resolves (injected clock).
  - A `session.changed` `logged_out` alert is sent to every paired chat. The same event 5 minutes later sends nothing; 16 minutes later it sends again.
  - `outbox.failed` sends an alert containing the buyer and shop names.
  - The watchdog:
    - No alert if Claude never connected.
    - An alert at +11 minutes after the last activity, then no repeat at +20.
    - No alert while paused.
    - After a new `wait()`, `tick()` sends `Claude đã trực lại`.
  - A message from an unpaired chat never receives an alert (alerts go only to `store.chats()`).
- [ ] **Step 2: Run** `pnpm test src/telegram src/core/replies/event-feed.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm test`. Expected: PASS.
- [ ] **Step 5: Commit**, in two parts: `feat(mcp): track Claude's duty activity` and `feat(telegram): alerts and the duty watchdog`

### Task 8: grammY port and a fake Telegram API

**Files:**
- Create: `src/telegram/grammy-port.ts`, `src/telegram/fake-telegram-api.ts`, `src/telegram/grammy-port.test.ts`
- Modify: `package.json` / `pnpm-lock.yaml` (`grammy`)

**Interfaces:**
- Produces:
  - `startGrammyBot(opts: { token: string; apiRoot?: string; onUpdate: (u: Incoming) => Promise<void>; log }): Promise<{ port: TelegramPort; username: string; stop(): Promise<void> }>`
    - Rejects with `Error('invalid_token')` on a 401 from `getMe`; the token is never put in the message.
    - Long polling with `allowed_updates: ['message', 'callback_query']`. A handler error is logged and doesn't stop polling.
    - Sends use `parse_mode: 'HTML'` and `link_preview_options: { is_disabled: true }`. `forceReply` maps to `reply_markup: { force_reply: true }`.
  - `startFakeTelegramApi(): Promise<FakeTelegram>`, a test helper (`node:http` on 127.0.0.1, any port) with:
    - `apiRoot`
    - `token` (a valid-format fake token)
    - `pushMessage(chatId, text, name?)` and `pushCallback(chatId, messageId, data)`
    - `sent`: `{ method, chat_id, text, message_id?, reply_markup? }[]`
    - `waitFor(pred, timeoutMs?)`
    - `rejectToken`: boolean
    - `close()`

    It implements `getMe`, `getUpdates` (long poll, at most 1 s, honours `offset`), `deleteWebhook`, `sendMessage` (returns increasing `message_id`), `editMessageText`, `editMessageReplyMarkup` and `answerCallbackQuery`, and returns `{ok:true,result:true}` for any other method.

- [ ] **Step 1: Write the failing tests** (`grammy-port.test.ts`, against the fake API):
  - Start → `username` equals the fake bot's. `pushMessage('42','/start ABC')` → `onUpdate` gets `{kind:'message', chatId:'42', chatType:'private', text:'/start ABC'}`.
  - `port.send('42','<b>hi</b>',[[{text:'✅ Gửi',data:'a:send:e1'}]])` → the fake records `sendMessage` with `parse_mode: 'HTML'` and that inline keyboard. `port.edit` is recorded as `editMessageText`.
  - `pushCallback` → `onUpdate` gets the `callback` kind with `data`, and `port.answer` is recorded.
  - `rejectToken = true` → `startGrammyBot` rejects with the message exactly `invalid_token`.
- [ ] **Step 2: Run** `pnpm add grammy`, then `pnpm test src/telegram/grammy-port.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement.** Use `new Bot(token, { client: { apiRoot } })` and `bot.start({ allowed_updates, onStart })` without awaiting it. `stop()` → `bot.stop()`.
- [ ] **Step 4: Run** `pnpm test`. Expected: PASS. Then `pnpm package` succeeds, since grammY is bundled into main.
- [ ] **Step 5: Commit** `feat(telegram): grammY long-polling port with a fake Bot API for tests`

### Task 9: Main wiring, IPC and host signals

**Files:**
- Create: `src/main/telegram-host.ts`, `src/main/telegram-ipc.ts`, `src/main/telegram-ipc.test.ts`
- Modify: `src/main/main.ts`, `src/shared/ipc.ts`, `src/preload/preload.ts`, `src/renderer/App.test.tsx` (mock)

**Interfaces:**
- Produces:
  - `TelegramHost({ secrets, makeBot, buildDeps, apiRoot, log })` with:
    - `start(): Promise<void>`: no token → state `off`
    - `setToken(token: string): Promise<void>`: store, restart, emit `telegram.changed`
    - `clearToken(): Promise<void>`: stop, delete the secret, keep the paired chats
    - `status(): TelegramStatus`
    - `pairingCode()`, `removeChat(chatId)`, `sendTest()`
    - `notifier` (for host signals)
    - `stop()`
  - `TelegramStatus { configured: boolean; state: 'off' | 'starting' | 'running' | 'error'; botUsername: string | null; error: string | null; chats: PairedChat[] }`
  - IPC channels:
    - `telegram:status`
    - `telegram:setToken` (zod, using the token regex)
    - `telegram:clearToken`
    - `telegram:pairingCode` → `{ code, expiresAt }`
    - `telegram:removeChat` (`chatId` matching `^-?\d{1,20}$`)
    - `telegram:sendTest`
  - Audit: `telegram.token_set`, `telegram.token_cleared` and `telegram.unpaired`, without the token.
  - `ShopDeskApi.telegram` mirrors these channels.
  - main.ts:
    - `apiRoot = process.env.SHOPDESK_TELEGRAM_API_ROOT` (test-only, documented)
    - the 60 s `notifier.tick()` interval
    - `powerMonitor.on('suspend')` → `host('suspending')`
    - `net.isOnline()` checked every 30 s; on a change from offline to online → `host('online_again', offlineSince)`
    - `will-quit` → `telegram.stop()`

- [ ] **Step 1: Write the failing tests** (`telegram-ipc.test.ts`, with a fake `makeBot` and a `MemorySecretStore`):
  - `setToken('bad')` is rejected by validation, and nothing is stored.
  - A valid token is stored under `secretKeys.telegramToken`. The status becomes `running` with `botUsername`. `JSON.stringify(status)` and every audit entry don't contain the token.
  - When `makeBot` rejects `invalid_token`, the state is `error` with error `invalid_token`.
  - `clearToken` → `configured: false`, and the chats are kept.
  - `pairingCode` returns 8 characters from the alphabet.
  - `removeChat` removes the chat and audits `telegram.unpaired`.
- [ ] **Step 2: Run** `pnpm test src/main/telegram-ipc.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** and wire into `main.ts`.
- [ ] **Step 4: Run** `pnpm lint && pnpm typecheck && pnpm test`. Expected: PASS. `pnpm package` succeeds.
- [ ] **Step 5: Commit**, in two parts: `feat(main): Telegram host and IPC` and `feat(main): host sleep and network alerts`

### Task 10: Settings → Telegram, e2e and docs

**Files:**
- Create: `src/renderer/components/TelegramSettings.tsx` (+ test), `test/e2e/telegram.e2e.ts`
- Modify: `src/renderer/components/SettingsView.tsx`, `src/renderer/i18n/vi.ts`, `README.md`, `docs/superpowers/plans/2026-12-05-roadmap.md`

**Interfaces:**
- Consumes: `window.shopdesk.telegram` (Task 9) and the `telegram.changed` event.
- Produces: Settings → **Telegram (điện thoại chủ shop)**:
  - status line (`tg-status`): Chưa cài / Đang kết nối / Đang chạy · @bot / Lỗi: mã bot không đúng
  - token password field (`tg-token`) + **Lưu** (`tg-save`); the field is cleared after saving and never pre-filled
  - **Tạo mã ghép nối** (`tg-pair`) → the code (`tg-code`) and `Trên điện thoại, mở @<bot> và gửi: /start <code>` (valid for 10 minutes)
  - paired chats (`tg-chat-<chatId>`), each with **Gỡ** (with a confirm)
  - **Gửi tin thử** (`tg-test`)
  - **Xóa mã bot** (`tg-clear`, with a confirm)
  - help text with the three BotFather steps

- [ ] **Step 1: Write the failing tests** (`TelegramSettings.test.tsx`):
  - Saving calls `setToken` with the typed value and clears the field.
  - The status `error: invalid_token` shows `mã bot không đúng`.
  - Tạo mã ghép nối shows the code and the bot username.
  - A `telegram.changed` event refreshes the chat list.
- [ ] **Step 2: Run** `pnpm test src/renderer`. Expected: FAIL.
- [ ] **Step 3: Implement** and mount it in `SettingsView` above the MCP section.
- [ ] **Step 4: Write the e2e** (`telegram.e2e.ts`). Start `startFakeTelegramApi()` in the test process and launch with `SHOPDESK_TELEGRAM_API_ROOT=<apiRoot>`, `SHOPDESK_MCP_PORT=47398` and `SHOPDESK_FAST_PACING=1`.
  1. Add a fake shop in auto mode. Paste `fake.token` → the status says `Đang chạy`.
  2. Tạo mã ghép nối → `fake.pushMessage('42','/start '+code)` → `tg-chat-42` is visible.
  3. Simulate the buyer `em muốn hoàn tiền`, then the MCP client `send_reply` → `escalated`. The fake receives a `sendMessage` to chat 42 containing `em muốn hoàn tiền` with an `a:send:` button.
  4. `fake.pushCallback('42', cardMessageId, 'a:send:<id>')` → the app's approvals badge disappears, the thread shows the draft, and the fake records an `editMessageText` with `✅`.
  5. `fake.pushMessage('42','/pause')` → the app's `pause-toggle` shows `Tiếp tục Claude`.
- [ ] **Step 5: Run** `pnpm e2e`. Expected: 8 passed.
- [ ] **Step 6: Docs.**
  - README section "Owner's phone (Telegram)": BotFather → paste the token → pairing code → what the cards and alerts look like → `/status /pause /resume /pending`.
  - Point the roadmap row 5 at this plan.
- [ ] **Step 7: Commit**, in three parts:
  - `feat(ui): Telegram pairing in Settings`
  - `test(e2e): owner approves an escalation from Telegram`
  - `docs: owner's phone with Telegram`

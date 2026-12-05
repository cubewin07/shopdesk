# Phase 6b: Approval Flow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An escalated buyer gets one message (the answer) when the owner answers in time; the holding message goes out only after an adjustable delay. A new Lịch sử trả lời page lists every answer Claude got to a buyer, and Cần duyệt shows the countdown, orders and plain reasons.

**Architecture:** Escalations get a persisted `holding_due_at`. `ReplyService.sendDueHolding()` runs every 30 s from main and sends the holding message through the existing outbox. A new `answers` table, written by `ReplyService` whenever a Claude answer is queued, feeds the history page. UI: one new tab, a Settings card and Cần duyệt changes.

**Tech Stack:** As before: TypeScript strict, better-sqlite3, zod, React 19 + Tailwind, vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-05-shopdesk-design.md` §6.3, §6.4 (escalation behaviour), §6.8, decision log 2026-12-05 "Holding message only after a delay".

## Global Constraints

- Every buyer message still goes through the outbox. Nothing new may call `connector.sendText`.
- Nothing is ever sent because a timer ran out, except the holding message, which only ever goes through the outbox (guard, freshness, pacing).
- Holding delay setting key `holding.delayMinutes`, values `'5' | '10' | '15' | '30' | 'off'`, default `'10'`.
- UI strings Vietnamese in `src/renderer/i18n/vi.ts`; Telegram strings in `src/telegram/strings.vi.ts`; code in English.
- Commit at least once per task, conventional messages, < ~300 lines; every commit green on `pnpm lint && pnpm typecheck && pnpm test`.
- `src/core` stays free of electron/main/renderer imports.

## Review Focus

1. The owner approves at the same moment the holding is due: the buyer must get the answer and no holding (actions and the sweep run on one thread; the sweep re-reads the escalation).
2. Someone from the shop replied after the buyer's last message (operator typed in the inbox) while the escalation is pending: no holding message.
3. The app restarts while an escalation waits: the holding still goes out when due (persisted `holding_due_at`).
4. A pending escalation is updated (Claude escalates the same conversation again): the due time must not move.
5. Claude is paused at the due time: the holding waits, and goes out after resume only if the escalation is still pending.

---

### Task 1: Delayed holding message (core)

**Files:**
- Create: `src/core/store/migrations/008_holding_due.sql`
- Modify: `src/core/escalations/escalations-store.ts`, `src/core/replies/reply-service.ts`, `src/mcp/write-tools.ts` (description), `src/mcp/prompts/on-duty.md`, `src/autopilot/prompts/autopilot.md`
- Test: `src/core/escalations/escalations-store.test.ts`, `src/core/replies/reply-service.test.ts`

**Interfaces:**
- Produces:
  - `Escalation.holdingDueAt: string | null`
  - `EscalationsStore.open(input & { holdingDueAt: string | null })`: sets it only when the escalation is created
  - `EscalationsStore.holdingDue(now: Date): Escalation[]` (pending, `holding_sent = 0`, due ≤ now, live shop)
  - `EscalationsStore.clearHoldingDue(id: string): void`
  - `EscalateResult` holding becomes `'scheduled' | 'skipped'`; `ReplyService.sendDueHolding(): number` (count sent)
  - `export const HOLDING_DELAY_KEY = 'holding.delayMinutes'`, `holdingDelayMinutes(settings): number | null` in `reply-service.ts`

- [ ] **Step 1: Write the failing tests** in `reply-service.test.ts` (fake clock via the helper's `now`):
  - `escalation sends nothing at once and schedules the holding 10 minutes out`: escalate → outbox empty, `holdingDueAt` = now + 10 min, result `holding: 'scheduled'`
  - `the holding goes out when due`: advance 10 min → `sendDueHolding()` returns 1; one queued `ai_auto` item with the handbook holding text; `holdingSent` true; `escalation.changed` emitted
  - `answered in time: only the answer reaches the buyer`: escalate, `act(id, 'send')` at 9 min, then `sendDueHolding()` at 11 min → 0; outbox holds only the draft
  - `no holding when the shop already replied after the buyer`: seller message ingested after escalation → `sendDueHolding()` 0 and due cleared
  - `paused: the holding waits until resume`: paused at due → 0, due kept; resume → 1
  - `delay setting 'off' or sendHoldingMessage false schedules nothing`; `delay setting '5' schedules 5 min`
  - `re-escalating a pending conversation keeps the first due time`
  - `a blocked or stale holding clears the due time and is not retried`
  - in `escalations-store.test.ts`: `holdingDue lists only pending, unsent, due escalations of live shops`

- [ ] **Step 2: Run** `pnpm test src/core` → the new tests FAIL.

- [ ] **Step 3: Implement.**
  - Migration `ALTER TABLE escalations ADD COLUMN holding_due_at TEXT;`
  - `open()` in ReplyService computes `holdingDueAt = wantHolding && delay !== null && handbook holding text exists ? now + delay : null`. ReplyService gets an optional `now?: () => Date` dep.
  - `sendDueHolding()`, for each due escalation:
    1. skip if paused (keep due)
    2. clear due if the shop is `off`, `inbox.buyerMessagesSinceShopReply(conv)` is empty, or the outbox has a pending reply (`pendingCount` via a new dep `pendingCount(conversationId)`)
    3. otherwise send `{origin: 'ai_auto', basedOnMessageId: latest}`; on `queued` call `markHoldingSent`, clear due, emit `escalation.changed` (status `pending`); on anything else clear due
    4. audit `escalation.holding` with the result (no text)
  - Update the three prompt/description texts: "the buyer gets a short holding message only if the owner hasn't answered within the shop's delay".

- [ ] **Step 4: Run** `pnpm test` → all pass; fix older tests that expected an immediate holding (they now assert the schedule).

- [ ] **Step 5: Commit** `feat(core): send the holding message only after the delay`

### Task 2: Holding sweep wiring, setting, Telegram line

**Files:**
- Modify: `src/main/main.ts`, `src/main/claude-ipc.ts`, `src/shared/ipc.ts`, `src/preload/preload.ts`, `src/renderer/components/SettingsView.tsx`, `src/renderer/i18n/vi.ts`, `src/telegram/cards.ts`, `src/telegram/strings.vi.ts`
- Create: `src/renderer/components/ApprovalSettings.tsx`
- Test: `src/main/claude-ipc.test.ts` (or the existing IPC test file), `src/renderer/components/ApprovalSettings.test.tsx`, `src/telegram/cards.test.ts`

**Interfaces:**
- Consumes: Task 1 `HOLDING_DELAY_KEY`, `sendDueHolding`, `Escalation.holdingDueAt`
- Produces:
  - `CHANNELS.repliesHoldingDelay = 'replies:holdingDelay'` and `CHANNELS.repliesSetHoldingDelay = 'replies:setHoldingDelay'`
  - API `replies: { holdingDelay(): Promise<HoldingDelay>; setHoldingDelay(v: HoldingDelay): Promise<void> }` with `type HoldingDelay = '5'|'10'|'15'|'30'|'off'`

- [ ] **Step 1: Failing tests:**
  - IPC: `holding delay defaults to 10 and saves a valid value`, `rejects '7'`
  - `ApprovalSettings`: `shows the current delay and saves a new one` (testid `holding-delay`)
  - cards: `a pending card shows when the holding goes out` (contains `Tin giữ khách lúc HH:MM nếu chưa duyệt`), `shows 'đã gửi tin giữ khách' once sent`
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
  - main: `setInterval(() => replies.sendDueHolding(), 30_000)` next to `expireStale`; run once at start.
  - SettingsView mounts `<ApprovalSettings />` first. Label `Gửi tin giữ khách nếu chưa duyệt sau`; options `5 phút`, `10 phút`, `15 phút`, `30 phút`, `Không gửi`; help line `Duyệt kịp thì khách chỉ nhận 1 tin trả lời.`
  - Card: `⏳ Tin giữ khách lúc ${hhmm} nếu chưa duyệt` when pending with a due time.
- [ ] **Step 4: Run** full checks → green.
- [ ] **Step 5: Commit** `feat: holding-delay setting, sweep and Telegram countdown`

### Task 3: Answers store

**Files:**
- Create: `src/core/store/migrations/009_answers.sql`, `src/core/answers/answers-store.ts`, test `src/core/answers/answers-store.test.ts`
- Modify: `src/core/replies/reply-service.ts` (+ test), `src/core/replies/test-helpers.ts`, `src/main/main.ts` (construct and pass)

**Interfaces:**
- Produces:
  - `type AnswerKind = 'auto' | 'approved' | 'edited' | 'instructed'`
  - `interface Answer { id; shopId; conversationId; kind; question: string[]; text: string; escalationId: string | null; outboxIds: string[]; status: 'sending' | 'sent' | 'failed'; createdAt }`, where status is derived: any outbox item failed or blocked → `failed`, all sent → `sent`, else `sending`
  - `AnswersStore(db, now?)` with `record(a: Omit<Answer, 'id'|'createdAt'|'status'|'shopId'>): string`, `list(f: { shopId?: string; kind?: AnswerKind; sinceIso?: string; limit: number }): Answer[]` (newest first, live shops only), and `get(id)`
  - `ReplyServiceDeps.answers: AnswersStore`

- [ ] **Step 1: Failing tests:**
  - store: `record and list newest first with derived status`, `filters by shop, kind and since`, `hides deleted shops`
  - reply-service:
    - `a direct reply records an 'auto' answer with the buyer's question`
    - `a reply after an instruction records 'instructed'`
    - `act send records 'approved' with the escalation's buyer texts`, and `act edit records 'edited' with the owner's text`
    - `holding messages and ignored escalations record nothing`
    - `a blocked or stale reply records nothing`
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
  - Table: `answers(id TEXT PK, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE, kind TEXT NOT NULL CHECK (kind IN ('auto','approved','edited','instructed')), question_json TEXT NOT NULL, text TEXT NOT NULL, escalation_id TEXT, outbox_ids_json TEXT NOT NULL, created_at TEXT NOT NULL)` plus an index on `created_at`.
  - Record only on `queued`. The question is `buyerMessagesSinceShopReply` texts for direct replies and `escalations.buyerTexts(id)` for actions.
- [ ] **Step 4: Run** → green.
- [ ] **Step 5: Commit** `feat(core): record every answer Claude got to a buyer`

### Task 4: Lịch sử trả lời page

**Files:**
- Create: `src/renderer/components/history/HistoryView.tsx` + test
- Modify: `src/shared/ipc.ts`, `src/preload/preload.ts`, `src/main/claude-ipc.ts` (+ test), `src/renderer/App.tsx`, `src/renderer/components/TopTabs.tsx`, `src/renderer/i18n/vi.ts`, `src/renderer/App.test.tsx` (mock)

**Interfaces:**
- Consumes: Task 3 `AnswersStore.list`, `HandbookStore.propose`
- Produces:
  - `CHANNELS.answersList = 'answers:list'`, `CHANNELS.answersCorrect = 'answers:correct'`
  - API `answers: { list(f: { shopId?: string; kind?: AnswerKind; period: 'today'|'7d'|'all' }): Promise<AnswerView[]>; correct(id: string, text: string): Promise<void> }` with `AnswerView = Answer & { shopName; buyerName }`
  - `correct()` calls `handbooks.propose('shop:<shopId>', 'Khách hỏi: <question>\nTrả lời đúng: <text>', 'Bố sửa câu trả lời trong Lịch sử trả lời')`; text is zod `trim().min(1).max(2000)`; audit `answer.corrected`

- [ ] **Step 1: Failing tests:**
  - IPC: `list maps the period to sinceIso and adds names`, `correct makes a handbook proposal and sends nothing` (outbox unchanged)
  - HistoryView:
    - `shows rows with kind badges Tự động / Bố duyệt / Bố sửa / Theo lời bố`
    - `filters call list with shop, kind and period`
    - `clicking a row opens the conversation` (calls `onOpen(conversationId)`)
    - `Chưa đúng asks for the right answer and calls correct`
    - `empty state`
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
  - New tab `history: 'Lịch sử trả lời'` between Cần duyệt and Sổ tay.
  - Row layout: shop · buyer · time · status (failed in red); question lines, then the answer.
  - Opening a row reuses App's existing `openConversation` path used by Orders.
  - Refresh on `outbox.*` and `escalation.changed` events.
- [ ] **Step 4: Run** full checks → green.
- [ ] **Step 5: Commit** `feat(ui): answer history page with corrections to the handbook`

### Task 5: Clearer Cần duyệt

**Files:**
- Modify: `src/renderer/components/approvals/ApprovalsView.tsx` (+ test), `src/main/claude-ipc.ts` (`EscalationView` gains `orders`), `src/shared/ipc.ts`, `src/renderer/i18n/vi.ts`

**Interfaces:**
- Produces: `EscalationView.orders: { platformOrderId: string; status: OrderStatus; total: number; items: string }[]`

- [ ] **Step 1: Failing tests:**
  - `shows 'Gửi tin giữ khách sau 7 phút' and updates each minute` (fake timers)
  - `shows 'Đã gửi tin giữ khách' after it was sent`, and `shows 'Không gửi tin giữ khách' without a due time`
  - `lists the buyer's orders`
  - `reasons are in plain words`: every key in `escalationReasons` has a label, and unknown keys fall back to `Khác`
  - `oldest first` (order kept from `list()`)
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Replace the old holdingSent text line with the countdown chip; add an orders block under the buyer messages. Keep the existing buttons and test IDs.
- [ ] **Step 4: Run** → green.
- [ ] **Step 5: Commit** `feat(ui): approvals show the holding countdown and the buyer's orders`

### Task 6: End-to-end and docs

**Files:**
- Create: `test/e2e/approval-flow.e2e.ts`
- Modify: `README.md`, `docs/superpowers/plans/2026-12-05-roadmap.md` (nothing to add if the 6b row already links)

- [ ] **Step 1: Write the e2e:**
  1. fake shop in `draft_only`, MCP Claude on port 47400
  2. `send_reply` → `escalated`; the thread shows no new seller message
  3. Cần duyệt shows `Gửi tin giữ khách sau 10 phút`
  4. Gửi → the thread shows exactly one new seller message (the draft)
  5. the Lịch sử trả lời tab shows the row with `Bố duyệt`
  6. Settings `holding-delay` → `Không gửi` persists after reopening Settings
- [ ] **Step 2: Run** `pnpm e2e` → all pass.
- [ ] **Step 3: README.** In "Run Claude on duty" step 4, replace "The buyer first gets a short 'please wait' message" with the delayed rule and the setting. Add one line about **Lịch sử trả lời**.
- [ ] **Step 4: Commit** `test(e2e): one message when the owner approves in time` and `docs: delayed holding message and answer history`

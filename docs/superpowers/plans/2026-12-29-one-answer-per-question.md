# One answer per question (phase 14a)

> **For agentic workers:** work through the tasks in order, test first, ticking each checkbox. One commit per task or distinct step, each with lint, typecheck and tests green.

**Goal:** a buyer never gets both Claude's reply and a person's. This is step A of the phone app and is useful on the Mac alone.

**Spec:** `docs/superpowers/specs/2026-12-29-iphone-web-app-design.md` §3 (rules R1–R7). R7 comes with step D.

**Branch:** `feat/one-answer-per-question`, built on `a3ff807` and brought up to date with `main` at `ceb498d`, then at `577c104` (both 2026-12-29).

## What changed when `main` was merged in

| On `main` | Here |
|---|---|
| Migrations 017 (answered chats are read), 018 (ratings) and 019 (a shop's last page) | Ours is now **020**. Under the same number, a Mac that had run `main`'s would have skipped ours. A test refuses a repeated number |
| E2e tests start the app only through `launch()`, away from the real ShopManager | `one-answer.e2e.ts` does too |
| Shopee's own Chat AI assistant can be serving a buyer when ShopDesk answers | A new check below: its messages must not count as a person's |
| ShopDesk waits up to 8 s for Shopee's message box | Claude's reply stays in `sending` longer, so R3 is seen more often. See **Accepted limits** |
| TikTok chats can be read through ShopManager, which never sends there | The TikTok greeting check no longer blocks the merge. It is due before ShopDesk sends on TikTok |
| The new Hộp thư shows one reply box: Claude's draft, or the owner's own (**Tự viết**) | Sending their own closes the draft, so its "bản nháp chờ duyệt" line goes too. **Chèn vào tin** over a draft starts their reply, so it holds the chat like a keystroke |
| `main` takes only changes that pass CI | The pull request needs **CI passed**, and the owner's checks below, before it is merged |

## What is wrong today

Run against the real stores and outbox on 2026-12-29:

| Case | Today | After |
|---|---|---|
| Claude's reply is queued, then a person sends | buyer gets both | person's only (R1) |
| Claude's reply is queued, a person answers on the platform | buyer gets both | person's only (R2) |
| A draft is pending, a person answers in Hộp thư, then someone taps **Gửi** on the draft | buyer gets both | the draft is closed, Gửi is refused (R5) |
| A person already answered, a late Claude reply arrives in a Duyệt hết shop | a pointless draft | nothing (R4) |

## Checked before writing this

In a throwaway clone:
- The migration in task 1 keeps every row, its order, the indexes and the cascade. All 1,397 tests passed on the new tables. No other table refers to these two.
- `personAnswered` in task 2 passed the nine cases listed there.
- **Another gap, open today:** a buyer message that lands just before our previous reply does is invisible to the sensitivity gate. "em muốn hoàn tiền" was answered automatically. Task 9 fixes it.

## Global constraints

- Only `OutboxProcessor` reaches `sendText`. Everything here can only drop or delay a message from Claude, never add one.
- `src/core` stays free of Electron, main and renderer imports.
- Nothing new in `src/telegram/`, except the one label its types require.
- Real shops are not touched until **Before real shops** below is done.

## Task 1: new statuses

- [x] `020_one_answer.sql` rebuilds `outbox` and `escalations`, because SQLite can't change a `CHECK`. Copy `rowid` too: queue order depends on it.
  - `outbox.status` gains `superseded`; `outbox.origin` gains `owner_phone` (used from step D).
  - `escalations.status` gains `answered`.
  - Recreate `outbox_status_created` and `escalations_by_status`; add `outbox_by_conversation (conversation_id, created_at)`.
- [x] Test: fill both tables on the schema up to 019, run 020, compare every column and `rowid`. Then check the indexes, the new statuses, and that deleting a shop still deletes its rows.
- [x] Types: `OutboxItem['status']`, `EscalationStatus`, and `STATE_AFTER.answered = 'open'`.
- [x] Labels: `tg.outcome.answered` = "✅ Đã trả lời trực tiếp"; `vi.activity.actions['escalation.answered']` = "Đã trả lời khách trực tiếp", in the `ESCALATED` group of `activity-kind.ts`.
- [x] Commit `feat(store): superseded replies and answered drafts`.

## Task 2: who answered

`src/core/outbox/person-replies.ts`, pure:

```ts
/** `rows`: the chat's outbox rows that may have reached the buyer, oldest first. */
personAnswered(messages, rows, sinceMessageId = null): boolean
```

For each shop message in order:
1. Find its row by platform ID. Otherwise take the first unused row with the same text (whitespace collapsed) that was based on an earlier message.
2. A row from Claude: skip it.
3. It covers the buyer's messages up to the row's `basedOnMessageId`, or up to its own position when there is no row.

True when a reply after `sinceMessageId` covers the buyer's last message.

- [x] Tests: typed on the platform; the buyer asks again; Shopee's copy of Claude's reply while it is `sending`; ShopManager's made-up ID on line 1 of 2; Claude said it yesterday and a person says it today; the holding message; a person's reply that crosses a new question; a person's reply before and after an instruction; a `platform_bot` message.
- [x] `Outbox` methods, tested on the real tables:
  - `personAnswered(conversationId, sinceMessageId?)`, using rows that are `sending`, `sent`, or `failed` with `unconfirmed` or `interrupted`
  - `personPending(conversationId)`: a person's reply is `queued` or `sending`
  - `claudeSending(conversationId)`: the text of Claude's reply in `sending`, or null
- [x] Commit `feat(outbox): tell a person's reply from Claude's`.

## Task 3: a person's reply cancels Claude's queued ones (R1)

- [x] In `Outbox.enqueue`, a person's reply ignores Claude's `queued` rows in the consecutive limit and the glued-text check. Rows in `sending` still count.
- [x] When it is accepted, those rows become `superseded` in the same transaction. When it is blocked or stale, they stay queued.
- [x] `Outbox.supersedeQueued(conversationId, cause)` and `supersede(id, cause)`. Audit `outbox.superseded` with the cause: `person_sent`, `person_replied` or `typing`. Then a new `outbox.superseded` event on the bus, after the transaction.
- [x] `AnswersStore` status `superseded` when any part was, shown in Lịch sử trả lời as "Đã dừng để bạn trả lời". `HistoryView` and `useInbox` refresh on the event.
- [x] Nhật ký label: "Dừng tin của Claude vì có người trả lời".
- [x] Tests: the queued case from the table; a three-line reply with one line sent; a refused reply leaves Claude's queued; approving a draft cancels a queued holding message; no `outbox.failed` is emitted.
- [x] Commit `feat(outbox): a person's reply cancels Claude's queued replies`.

## Task 4: check again before sending (R2)

- [x] `OutboxProcessor.deliver`: before the `isFresh` check, a reply from Claude is superseded if `personAnswered(conversationId, item.basedOnMessageId)`. The same check runs before each retry.
- [x] Tests: a person answers on the platform during the typing delay, and during a retry's backoff; the remaining lines of Claude's own reply still go out, with a real ID and with ShopManager's; a reply left queued by a restart is dropped if a person answered meanwhile.
- [x] Commit `feat(outbox): drop Claude's reply if a person got there first`.

## Task 5: a late Claude does nothing (R4)

- [x] `ReplyServiceDeps.pendingCount` becomes `outbox`, with the methods from task 2.
- [x] `sendReply` and `escalate` return `stale` when `personPending`, or `personAnswered(conversationId, instruction?.basedOnMessageId)`. This comes before the pending-draft check and the gate. `EscalateResult` gains `stale`.
- [x] `act('instruct')` calls `markSeen` with the newest message, so only later replies cancel the instruction.
- [x] Autopilot: a `stale` escalation is recorded as `stale`. Its one retry stops by itself, because the chat no longer needs a reply.
- [x] `TemplateResponder` doesn't log "Soạn từ mẫu" when the result is `stale`.
- [x] Say it in the `escalate` tool description, `on-duty.md` and `on-duty-channel.md`.
- [x] Tests: the late reply from the table; a late `escalate`; a holding message doesn't block Claude; "Bảo Claude" after a person's "chờ chị xíu" still works.
- [x] Commit `feat(replies): a late Claude opens no draft`.

## Task 6: answering closes the draft (R3, R5)

- [x] `ReplyService.answer({ conversationId, text, basedOnMessageId })`:
  1. If `claudeSending` returns a text, answer `{ status: 'claude_sending', text }` and queue nothing.
  2. Otherwise send as `human_app`.
  3. Once queued, resolve the pending draft as `answered` and mark an unused instruction as used.
- [x] `inbox:send` in `src/main/ipc.ts` calls `answer`. The result type becomes `AnswerResult` in `shared/ipc.ts`.
- [x] On `inbox.updated`, live or not, do step 3 if `personAnswered` since the draft or the instruction. This covers replies typed on the platform, also while ShopDesk was closed.
- [x] `refusalLines`: "Claude đang gửi câu này cho khách. Xem lại rồi bấm Gửi nếu vẫn cần:" and Claude's text. The composer already keeps the typed text and clears the notice when the message arrives.
- [x] Tests: the draft case from the table; a platform reply closes the draft; the copy of our holding message doesn't; a refused reply leaves the draft open; approving a draft while the holding message is `sending` still works.
- [x] Commits `feat(replies): answering a chat closes its draft`, then `feat(inbox): say when Claude is already sending`.

## Task 7: typing holds the chat (R6), core

- [x] `src/core/replies/chat-holds.ts`: `hold(id)`, `release(id)`, `active(id)`. In memory, 2 minutes, with an injectable timer. A new hold calls `supersedeQueued(id, 'typing')`. Ending one emits `chat.hold_ended`.
- [x] `sendReply` and `escalate` return `held` first of all. `sendDueHolding` skips a held chat and leaves its due time, so the message goes out later if still needed.
- [x] `answer` releases the hold once the reply is queued, and starts one on `claude_sending`. `act` releases it when a draft is settled.
- [x] The processor doesn't retry Claude's reply in a held chat.
- [x] `EventFeed` stays quiet about a held chat. On `chat.hold_ended` it announces the chat if it still needs a reply, or if a buyer message had been waiting for our send to finish, and nothing is pending.
- [x] Autopilot: a held chat isn't eligible, so no paid run is wasted. `chat.hold_ended` queues it. `RunOutcome` gains `held`.
- [x] `TemplateResponder` doesn't log a draft when the result is `held`.
- [x] Describe `held` in both tool descriptions and both duty prompts: the owner is typing there; skip it, a `buyer_message` follows if it still needs a reply.
- [x] Tests with fake timers: renewal, expiry, release, a hold during a run, a hold during a retry, a second buyer message during a hold, one announcement at the end.
- [x] Commits: the class; replies and holding message; feed and autopilot.

## Task 8: typing holds the chat, Hộp thư

- [x] `inbox:typing` (conversation ID, true or false) in `shared/ipc.ts`, `preload.ts` and `ipc.ts`, validated with zod.
- [x] `Composer` gets `onTyping`, called from the text box's `onChange` and from `insert`: true with text, false when cleared. **Not** from `onTextChange`: that one also fires when a saved text is restored, and just before a send.
- [x] `InboxView` passes it on. Add it to the API stubs in `App.test.tsx` and `InboxView.test.tsx`.
- [x] Tests: opening a chat with saved text sends nothing; typing sends true; clearing sends false; sending sends nothing.
- [x] Commit `feat(inbox): Claude waits while you type`.

## Task 9: the gate sees a question that crossed our reply

Separate from the rules above, found while testing them. It can only turn a send into a draft.

- [x] Failing test first: the buyer asks, then writes "em muốn hoàn tiền" just before our reply to the first question lands. Claude's next reply must be `escalated`.
- [x] The gate also reads buyer messages newer than what our last reply was based on, using the row matching from task 2.
- [x] Commit `fix(policy): the gate sees questions that crossed our last reply`.

## Task 10: finish

- [x] `test/e2e/one-answer.e2e.ts`, started through `launch()`, on a fake shop with Claude over MCP:
  - type in the chat, Claude's `send_reply` returns `held`; clear it, and Claude can reply
  - Claude escalates, a person answers in Hộp thư, and the draft leaves Cần duyệt
- [x] Run e2e in a scratch clone, never in this folder while the app runs.
- [x] Main spec §6.4: `held`, and what `stale` now covers.
- [x] Tick this plan and the roadmap row.

## Before real shops

With the owner, using our own buyer account, from `pnpm start`. Don't merge to `main` before the first two checks pass: **Cài đặt → Cập nhật** offers the newest `main` that passed CI, and CI can't see these.

- [ ] **Automatic greeting.** Write to a shop that has one. It must arrive as `platform_bot`. If it arrives as a person's, it would silence Claude and close the draft for that buyer: record its marker in `docs/platforms/shopee.md` and map it first. On TikTok the same check is due before ShopDesk sends there.
- [ ] **Shopee's Chat AI assistant.** In a shop where it is on, let it answer our buyer account: its messages must arrive as `platform_bot`. Then answer the same chat from ShopDesk while it is serving: that reply must arrive as the shop's, not the bot's, or Claude would answer again. Both rest on `is_chatbot_session`, which hasn't been seen in such a chat.
- [ ] **Seller phone app (Q6).** Answer from it. ShopDesk should see the reply and Claude should stay quiet. If it isn't pushed, tell the owner to answer in ShopDesk instead.
- [ ] **A real race.** Type in ShopDesk while Claude prepares a reply, on the test shop in Tự động. The buyer account must get one answer.

## Accepted limits

- A reply typed on the platform in the same seconds as Claude's leaves can't be stopped. On Shopee that can be up to 8 s more while ShopDesk waits for the message box.
- Two people answering the same chat are not compared with each other.
- Typing and then clearing the text drops Claude's queued reply. Claude is asked again, which costs one more run. If that reply followed a "Bảo Claude" instruction, the instruction is gone and a sensitive question comes back as a new draft.
- The runner in `src/standalone/` doesn't use the outbox. It re-reads the chat before each send, and this plan leaves it as it is.

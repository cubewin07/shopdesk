# Hộp thư: waiting buyers first Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner sees at a glance who needs an answer, from which shop, and answers in one box.

**Architecture:** Renderer only. The list becomes one queue with sections instead of platform → shop groups; the thread folds platform notices; the reply area shows either Claude's draft or the owner's own box; orders and products open from a button. No change to the store, IPC, outbox or escalations.

**Spec:** §6.8 Hộp thư and the 2026-12-29 decision log row (both updated here).

## Design (approved by the user, 2026-12-29)

The user found Hộp thư "too messy and dense, hard to navigate and tell". Measured on the real shops: about 270 chats, 9 waiting, yet every shop had its own section; two shops share one name; about 80 previews began with "Tin nhắn đặc biệt" in front of readable text; a draft put two boxes and two Gửi buttons on screen.

**Approaches:** (A) one list, waiting first, shop on every row; (B) keep the shop groups and fold quiet shops; (C) A's list only. The user picked A with all the other changes. It replaces the by-shop grouping decided earlier the same day; the shop picker still narrows to one platform or shop.

| Part | What it does |
|---|---|
| Tabs | **Cần trả lời** (drafts and unanswered buyers) and **Tất cả**. Opens on Tất cả, which has the waiting buyers on top |
| Order | Đang chờ in `nextUp` order, then Đã trả lời newest first, then Không phải khách, folded |
| Row | Name and one status (or the time); the last message, with who wrote it when it was the shop; platform and shop |
| Icons | Shop picker and search open a field under the tabs. A narrowed list always shows its picker |
| Shops with a problem | Login and connection problems above the list; paused and web-only shops below it |
| Thread | Consecutive platform notices are one line that opens. "Tin nhắn đặc biệt" only when a message has no text |
| Reply | Claude's draft, or the owner's box after **Tự viết**. A half-typed reply is never swapped for a draft |
| Orders, products | A panel behind a button that says how many orders the buyer has |

## Global Constraints

- UI strings are Vietnamese, in `src/renderer/i18n/vi.ts`; code and docs in English.
- Existing `data-testid`s keep their meaning. Every reply still goes through `api.inbox.send` or `EscalationDraftControls`.
- Each commit leaves `pnpm lint && pnpm typecheck && pnpm test` green.

## Review Focus

1. A draft arrives while the owner is typing or sending: their box, text and any refusal stay.
2. A list narrowed to one shop never looks like the whole list.
3. A chat opened from elsewhere is visible in the list, even in a folded or cut-off part.
4. "Chèn vào tin" while a draft is shown puts the line in the owner's box, not nowhere.
5. More chats than are loaded: the list says older ones exist.

## Tasks

### Task 1: One list, waiting first

**Files:** create `inbox/list-sections.ts` (+ test), `inbox/ListNotes.tsx`; rename `shop-groups.ts` to `list-state.ts`; rewrite `ConversationList.tsx`, `ConversationRow.tsx`, their tests; delete `ShopSection.tsx`; modify `InboxView.tsx`, `NextUp.tsx`, `vi.ts`.

**Produces:** `listSections(items: InboxItem[], now?: number): { waiting: InboxItem[]; answered: InboxItem[]; others: InboxItem[] }`; `type ListTab = 'needs_reply' | 'all'`.

- [x] Failing tests: sections and order; each chat once, the first copy wins; tabs and counts; row says platform and shop; folded non-buyers; 30 answered rows then more; notes; search and picker behind icons
- [x] Implement; with no chat open, the middle says how many wait and offers Trả lời lần lượt, without repeating the list
- [x] Commit

### Task 2: A calmer thread

**Files:** `message-body.ts`, `Thread.tsx`, tests, `vi.ts`.

- [x] Failing tests: `other` with text shows only the text; three notices are one line with the newest text, and open; a buyer's label is just the time
- [x] Implement, commit

### Task 3: One reply box

**Files:** `InlineDraft.tsx`, `Composer.tsx`, `InboxView.tsx`, `App.tsx`, tests, `vi.ts`.

- [x] Failing tests: a draft replaces the box; Tự viết and Xem bản nháp switch; a half-typed reply, or one being sent, keeps the box; inserting a product switches to the box
- [x] Implement, commit

### Task 4: Orders and products behind a button

**Files:** `BuyerPanel.tsx`, `InboxView.tsx`, tests, `vi.ts`.

- [x] Failing tests: closed at first; the button says `2 đơn`, and stays open for the next buyer; another buyer's count is never shown
- [x] Implement, commit

### Task 5: Spec, e2e, looking at it

- [x] Spec §6.8 and decision log; e2e and tour follow the new layout
- [x] Full e2e; look at the tour pictures in a wide and in the smallest window; fix what looks wrong

### Task 6: Simpler, after the owner tried it

"Still very messy, does not feel easy to use": two-line rows, and less of everything.

- [x] Two-line rows (tests: the two lines, red time from 15 minutes, a draft said before the message)
- [x] No tabs: the headings already sort the list. Search and shop picker always in view; the badge of Hộp thư counts what the heading counts
- [x] Messages and reply box share one column; the draft is a plain box with one heading line
- [x] Tour checks that the list never scrolls sideways

### Task 7: Typography and air

"Very dense and messy, enhance typography": ten sizes from 11 to 15 px and bold everywhere left nothing to read first.

- [x] Four sizes and two weights in the list, the thread, the draft and the reply box
- [x] Taller rows with the message on a line of its own; soft fills in place of outlines
- [x] The menu's counts are plain numbers

### Task 8: Which shop, which platform

- [x] A small, softly tinted mark for each platform, everywhere; the shop's name in dark text beside it, in one column (solid tiles and coloured names were too noisy, grey names too faint)
- [x] The open chat and the reply box name the shop and the platform
- [x] Found on the way: a chat with a draft kept the last buyer's messages (two siblings with one React key), and a loading chat showed them for a moment

### Task 9: One grid, one scale

- [x] Every column's text starts 24px in; times, counts and buttons share the right edge; the shops' column never shifts
- [x] The top bar runs over the chat and the orders, so opening them squeezes nothing
- [x] One reply box with its button inside, no scrollbar while it is empty; no outline anywhere else
- [x] The rail uses the same sizes and the same small platform marks
- [x] `type-scale.test.ts` keeps Hộp thư and the rail to the four sizes and one bold weight

### Task 10: Calmer list, chat, rail and frame

- [x] List: buyer and shop on one line, message and time on the next; a hairline between buyers; red from an hour of waiting
- [x] Chat: paler bubbles for Claude and the owner; the draft in the reply box's own shape, with Gửi in the same place
- [x] Rail: no counts, headings or dots for shops that are fine
- [x] Frame: a hairline rim, a white open page, a white orders panel

### Task 11: Read and unread, and answering in a row

- [x] Reading a chat (or marking it unread) reaches every screen at once (`inbox.read`); messages that come while the owner is in another app stay unread
- [x] List: a dot, a bold name and dark words for unread; the heading shows only the unread ones on request
- [x] Chat: a line where the unread messages start; a short chat stands on the reply box
- [x] Opening a chat puts the cursor in the reply box; Khách tiếp theo leads once a buyer is answered; Đánh dấu chưa đọc
- [x] Fix: a chat opened from an order no longer pulls the owner back from the next buyer

### Task 12: Buyers' photos in the chat

- [x] Shopee photo messages recorded in `docs/platforms/shopee.md`; links checked against the photo server
- [x] `shopdesk-photo://` serves a message's photo from the main process; the screen never gets a link
- [x] The chat shows the photo in its own shape, large on a click, with Thử lại when it does not load
- [x] A TikTok `file_image` is named as a photo
- [ ] TikTok photos: needs the owner's OK to read the link from ShopManager's database (`sm_db_query`)

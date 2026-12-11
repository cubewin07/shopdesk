# Phase 6c: Premium Polish Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans and work through your own track's tasks in order, ticking each checkbox as you go. Three agents run the three tracks in parallel, each in its own git worktree. The orchestrator reviews and merges. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Make ShopDesk feel like a finished premium app instead of a mock. The polish covers motion, dialogs, toasts, keyboard flow and per-platform touches. The owner's daily loop (read the buyer → check Claude's draft → send) should take the fewest clicks possible. The fake platform should sell what the owner really sells: cookware (chảo, nồi, quánh, bộ nồi inox).

**Architecture:** Track A builds shared UI primitives in `src/renderer/components/ui/` (Dialog, ConfirmDialog, Toast, Switch, SegmentedControl, Drawer, CommandPalette) and an overlay registry, then restyles the app chrome and Settings. Track B reworks the inbox workflow and moves the fake data to cookware. Track C reworks Approvals, Orders, History, Handbooks and Activity. B and C use A's primitives once those are merged into `ui-redesign`. Until then they build everything that doesn't need the primitives.

**Tech Stack:** React 19, Tailwind v4 (`@theme` tokens in `src/renderer/index.css`), Vitest + Testing Library, Playwright Electron e2e. **No new runtime dependencies** without asking the orchestrator. Motion is CSS-only (transitions and keyframes).

**Spec:** `docs/superpowers/specs/2026-12-05-shopdesk-design.md`: read §6.8 (UI), §6.4 (pipeline) and §6.5 (handbooks). Roadmap row 6c: "Guided shop-info input for the owner; visual design; inbox and approvals; simpler Settings".

## Global Constraints

- All of AGENTS.md applies. In particular: TDD, a commit per step, `pnpm lint && pnpm typecheck && pnpm test` green at every commit, no `any`.
- UI strings are Vietnamese and go in `src/renderer/i18n/vi.ts`. Add keys **inside your own track's section of the object**, to keep merge conflicts small.
- Every outgoing buyer message still goes through the outbox and escalation APIs that already exist (`inbox.send`, `escalations.act`). **No new send path.** UI shortcuts may only call those.
- Native shop views draw above HTML. **Any overlay (dialog, drawer, palette, toast over the content area) must hide the shop view while it is open.** Track A's overlay registry does this; never hand-roll it.
- Respect `prefers-reduced-motion`: transitions drop to 0ms.
- Design language is already set (ink rail, celadon paper, jade = Claude, lacquer = needs owner, turmeric = waiting or login). Extend the tokens; don't replace the palette.
- Keep existing `data-testid`s working, or update every e2e that uses them in the same commit.
- Fake data only. Never real buyers.

## Review Focus

1. **A dialog opened while a shop's Seller Center is showing:** the dialog must be visible, and the shop view must come back on close. Track A, Task A2 test.
2. **Double-click on a send or approve button:** only one `act` or `send` call goes out. Tracks B and C test that `busy` disables the button and that the handler ignores re-entry.
3. **An escalation resolved elsewhere (Telegram) while its card is open:** the card leaves the list, and acting on it shows `invalid` in plain words, not a crash. Track C, Task C1 test.
4. **Long Vietnamese product names and buyer texts** (more than 80 characters, no spaces): no layout overflow in the list rows, cards or drawer. Use `min-w-0`, `break-words` and `line-clamp`. Every track checks its views in the tour screenshots.
5. **Keyboard shortcuts while typing in a textarea or input:** single-key shortcuts (j/k, /) must not fire. Only ⌘-combos and Esc fire. Track A, Task A6 test of `useHotkeys`.

## Worktrees & branches

| Track | Agent (herdr pane) | Branch | Worktree |
|---|---|---|---|
| A: foundation, chrome, settings | wF:p2 | `polish/a-foundation` | `../shopdesk-wt/a` |
| B: inbox workflow, cookware data | wF:p3 | `polish/b-inbox` | `../shopdesk-wt/b` |
| C: approvals, orders, history, handbooks | wF:p5 | `polish/c-review` | `../shopdesk-wt/c` |

All three branch from `ui-redesign`. The orchestrator merges finished tasks into `ui-redesign`. When the orchestrator says so, run `git merge ui-redesign` to pick up the others' work.

Visual check: `pnpm exec electron-forge package && pnpm exec playwright test test/e2e/tour.e2e.ts` writes `test-results/tour/*.png`. Look at the screenshots of your views before calling a task done. Extend the tour when you add a page state worth seeing, such as an open drawer, dialog or palette.

---

## Track A: Foundation, chrome, settings

### Task A1: Motion and elevation tokens; Dialog and ConfirmDialog

**Files:** Modify `src/renderer/index.css`. Create `src/renderer/components/ui/Dialog.tsx`, `ui/ConfirmDialog.tsx` and `ui/Dialog.test.tsx`.

**Produces:**
- `<Dialog open onClose title description? size?: 'sm'|'md'|'lg' dismissible?: boolean footer?: ReactNode>{children}</Dialog>`
  - Rendered through a portal into `document.body`, with `role="dialog"`, `aria-modal` and `aria-labelledby` pointing at the title.
  - Focus moves to the first focusable element (or `[data-autofocus]`), Tab is trapped inside, and focus goes back to the opener on close.
  - Esc and a backdrop click call `onClose` unless `dismissible === false`, which callers set while busy.
  - Opens with a 160ms fade plus scale from 0.97, and closes with a 120ms exit animation before unmounting.
- `<ConfirmDialog open tone: 'danger'|'neutral' title body confirmLabel cancelLabel onConfirm: () => Promise<void> | void onClose />`. While `onConfirm` is pending, the confirm button shows a spinner, is disabled and is not dismissible.
- CSS tokens: `--shadow-pop`, `--shadow-raise`, `--ease-out: cubic-bezier(.2,.8,.2,1)`, `--dur-fast: 120ms`, `--dur-med: 180ms`, plus keyframes `dialog-in`, `dialog-out` and `fade-in`. A `@media (prefers-reduced-motion: reduce)` rule sets durations to 0.

- [x] Tests: Esc closes; Esc does nothing when `dismissible={false}`; focus starts inside and returns to the opener; Tab wraps; ConfirmDialog calls `onConfirm` once on a double click.
- [x] Implement, run the tests, commit `feat(ui): dialog and confirm dialog primitives`.

### Task A2: Overlay registry, so dialogs hide the native shop view

**Files:** Create `src/renderer/components/ui/overlay.tsx` and `ui/overlay.test.tsx`. Modify `src/renderer/App.tsx` (replace the `dialogOpen` logic) and `ui/Dialog.tsx`.

**Produces:** `<OverlayProvider>`, `useRegisterOverlay(active: boolean): void` and `useOverlayOpen(): boolean`. Dialog, Drawer and CommandPalette all call `useRegisterOverlay(open)`. App wraps everything in the provider and calls `api.shops.show(overlayOpen ? null : activeShopId)`.

- [x] Test: two overlays registered, one closed → still open; both closed → false.
- [x] Wire it into App and commit `feat(ui): overlay registry hides the shop view under any overlay`.

### Task A3: Toasts

**Files:** Create `ui/Toast.tsx` and `ui/Toast.test.tsx`. Fold `DownloadToast.tsx` into it, keeping the download behaviour and testids.

**Produces:** `<ToastProvider>` and `useToast(): { show(t: { tone: 'success'|'error'|'info'; title: string; body?: string; action?: { label: string; onClick: () => void }; durationMs?: number }): string; dismiss(id: string): void }`.
- Toasts stack at the bottom right, with at most 3 visible. The default duration is 4000ms, and errors stay for 8000ms.
- Hovering a toast pauses its timer. Each toast has `role="status"`; errors use `role="alert"`.
- Toasts sit in the bottom-right corner of the HTML layer, which the native view covers. While a shop view is active, toasts show in a strip in the toolbar row instead of over the content.

- [x] Tests: auto-dismiss after the duration (fake timers); the action fires and dismisses; a fourth toast drops the oldest.
- [x] Commit `feat(ui): toast system` and, separately, `refactor(ui): download notice uses the toast system`.

### Task A4: Form controls: Switch, SegmentedControl, Select, Spinner, Kbd, Drawer

**Files:** Create `ui/Switch.tsx`, `ui/SegmentedControl.tsx`, `ui/Select.tsx`, `ui/Spinner.tsx`, `ui/Kbd.tsx`, `ui/Drawer.tsx` and `ui/controls.test.tsx`.

**Produces:**
- `Switch({ checked, onChange(checked), label, description?, disabled? })`: a `role="switch"` button labelled by `label`.
- `SegmentedControl<T extends string>({ value, options: { value: T; label: string; hint?: string }[], onChange(v: T), ariaLabel })`: a radiogroup with arrow-key navigation.
- `Select`: a styled native `<select>` wrapper with a chevron. It stays native for a11y and for e2e `selectOption`.
- `Drawer({ open, onClose, title, width?: number, children, footer? })`: a right-hand sheet that slides in over 180ms and uses the same focus and Esc rules as Dialog, registering as an overlay.

- [x] Tests: Switch toggles on click and on Space; SegmentedControl arrow keys move the selection; Drawer Esc closes.
- [x] Commit `feat(ui): switch, segmented control, select, drawer`.

### Task A5: Dialog migrations: Add shop, Remove shop, Pause

**Files:** Modify `AddShopDialog.tsx`, `RemoveShopDialog.tsx`, `PauseToggle.tsx` and their tests.
- Add shop uses `Dialog`.
  - Platform cards get a per-platform hint under the name: Shopee "Đăng nhập bằng tài khoản Kênh Người Bán", TikTok "Đăng nhập Seller Center TikTok Shop", Lazada "Đăng nhập Lazada Seller Center", and fake "Shop giả lập để thử".
  - Proxy is a collapsible "Nâng cao" section.
  - Success shows a toast: "Đã thêm {name}. Hãy đăng nhập trong cửa sổ shop."
- Remove shop uses `ConfirmDialog` with tone `danger`. When "xóa dữ liệu" is checked, the confirm label becomes "Xóa shop và dữ liệu".
- Pause asks for confirmation through `ConfirmDialog` ("Tạm dừng Claude ở mọi shop?"). Resuming doesn't ask. Both show a toast.

- [x] Update the tests first: dialog role, toast shown, pause confirm. Then implement. One commit per dialog.

### Task A6: Chrome: shop rail, top tabs, hotkeys, command palette

**Files:** Modify `ShopRail.tsx` and `TopTabs.tsx`. Create `src/renderer/state/useHotkeys.ts` (+ test), `ui/CommandPalette.tsx` (+ test) and `ui/Tooltip.tsx`.
- `useHotkeys(map: Record<string, (e: KeyboardEvent) => void>)`. Keys look like `'mod+k'`, `'mod+1'`, `'escape'`, `'j'`. A single-key binding is ignored when the focus is in an input, textarea, select or contenteditable.
- The rail shows a status dot per shop: jade for ok, turmeric for needs login, lacquer for degraded. It shows a hover tooltip with platform, mode and status, and an active indicator bar. "+ Thêm shop" becomes a proper button.
- Tabs: ⌘1–⌘7 switch tabs, and each tab shows its shortcut in a tooltip. The approvals badge pulses once when the count goes up.
- The command palette (⌘K) has groups: Trang (tabs), Shop (open a shop), Khách (search the inbox by buyer name and open the conversation). It filters with fuzzy-ish `includes` that ignores diacritics: write `normalizeVi(s)` with NFD that strips combining marks and maps đ→d. Navigate with the arrow keys, open with Enter.

- [x] Tests: `normalizeVi('Chảo Đá') === 'chao da'`; the palette filters and Enter selects; `useHotkeys` ignores `j` inside a textarea.
- [x] Commit per item: rail, tabs plus hotkeys, palette.

### Task A7: Simpler Settings

**Files:** Modify `SettingsView.tsx`, `AutopilotSettings.tsx`, `TelegramSettings.tsx`, `McpSettings.tsx`, `ApprovalSettings.tsx` and their tests.
- The section menu highlights the visible section (scroll spy via IntersectionObserver), and clicking it scrolls smoothly.
- Each shop's Claude mode is a `SegmentedControl` (Tự động / Chỉ soạn nháp / Tắt). The hint text under it changes with the selected mode. Keep the `aria-label="Chế độ Claude"`; e2e drives it with `selectOption`, so update those e2e lines in the same commit.
- Autopilot on/off is a `Switch`. Duty holders use `Select`. Telegram and MCP secrets get a "copy" button with a toast "Đã sao chép".
- Every change that saves shows a toast. Errors show inline under the control.

- [x] One commit per settings card. (Done by the orchestrator while the agents were out of quota. The MCP command already had a copy button, which now confirms with a toast. Telegram has no secret to copy: its token is write-only.)

---

## Track B: Inbox workflow and cookware data

### Task B1: Cookware fake shop

**Files:** Modify `src/connectors/fake/fake-connector.ts`, `fake-orders.html`, `fake-seller-center.html`, `src/main/browser/fake-site.ts`, `src/connectors/fake/fake-connector.test.ts`, `src/renderer/i18n/vi.ts` (`inbox.simulateText`) and any e2e that asserts on the old clothing text. Leave core, MCP and autopilot unit fixtures alone; they have their own data.
- Products (names in capitals, prices in VND, at least one variant out of stock):
  - `CHẢO CHỐNG DÍNH VÂN ĐÁ` with variants 24cm 189000 / 26cm 219000 / 28cm 249000 (stock 0)
  - `NỒI INOX 3 ĐÁY` with 18cm 259000 / 20cm 289000 / 24cm 349000
  - `QUÁNH INOX CÓ VUNG` with 14cm 149000 / 16cm 169000
  - `BỘ NỒI INOX 5 MÓN` with Mặc định 1290000
  - `CHẢO SÂU LÒNG CHỐNG DÍNH` with 30cm 299000
- Conversations:
  - Khách Hà: "Chảo vân đá 28cm dùng được bếp từ không shop?"
  - Khách Minh: "Nồi inox 3 đáy rửa máy rửa bát được không ạ"
  - Chị Lan: "Shop ơi đơn của chị bao giờ giao vậy?"
- Orders follow the same buyers and products, with the same mix of statuses as today (shipping, completed, return_refund, unpaid).
- `simulateText`: "Shop ơi bộ nồi 5 món có tặng kèm gì không ạ?"

- [x] Update the fake-connector tests first, watch them fail, change the data, then fix the e2e text. Commit `feat(fake): fake shop sells cookware`.

### Task B2: Conversation list that tells the owner what to do

**Files:** Modify `inbox/ConversationList.tsx`, `ConversationList.test.tsx` and `inbox/time.ts`.
- Status priority for a row's pill:
  1. `state === 'escalated'` (or the equivalent in `ConversationState`; check the domain) → lacquer "Cần duyệt"
  2. `needsReply` → turmeric "Chờ {n} phút", turning lacquer after 15 minutes of waiting
  3. last message from `seller_ai` → jade "Claude đã trả lời"
  4. otherwise nothing
- A search field at the top filters the loaded items by buyer name and last text, using `normalizeVi`. Until A6 merges, write a local `normalizeVi` in `src/renderer/text/normalize.ts`. Track A then imports from that path, so **B owns `src/renderer/text/normalize.ts`**, and A6 imports it instead of creating its own.
- ↑/↓ and j/k move the selection while the list has focus. The selected row is scrolled into view.
- Filter chips show counts.

- [x] Tests for each status rule (including the 15-minute switch with a fixed `now`), the search ignoring diacritics, and arrow-key selection. One commit for status, one for search, one for keyboard.

### Task B3: Thread readability

**Files:** Modify `inbox/Thread.tsx` and `Thread.test.tsx`.
- Day separators ("Hôm nay", "Hôm qua", or `dd/MM`).
- Consecutive messages from the same sender within 3 minutes are grouped: one name label, tighter spacing.
- The sender label carries an icon and word: Claude (jade, sparkle), Bạn (seller_human), Sàn (platform bot), and the buyer's name.
- Auto-scroll to the bottom on new messages only when the view was already near the bottom. Otherwise show a "Tin mới ↓" pill.

- [x] Tests for grouping, day labels and the new-message pill. Commit.

### Task B4: Composer that fits the platform

**Files:** Modify `inbox/Composer.tsx`, `Composer.test.tsx` and `InboxView.tsx`. Add IPC `policy.limits(platform) → { maxLength: number }` in `src/shared/ipc.ts`, `src/preload`, and `src/main/ipc.ts` (+ test), read from the existing `config/policy/platforms.yaml` loader. Validate with zod.
- A character counter shows `n/maxLength` once 80% of the limit is used, and blocks sending above the limit with a plain-words reason.
- Enter sends and Shift+Enter makes a new line. A hint under the field reads "Mỗi dòng gửi thành một tin". The composer grows to at most 6 lines.
- The ProductLookup result gets a "Chèn vào tin" button that inserts `"{NAME} {variant}: {price}đ, {còn hàng|hết hàng}"`, built from the product row only.

- [x] Tests: the counter appears at 80%; the send is blocked over the limit; Shift+Enter makes a newline; insert puts the product line into the text. Separate commits for IPC, the composer, and insert.

### Task B5: Pending draft inline in the thread (approve without leaving the inbox)

*Needs `useEscalationAction` from Task C1. Start it after the orchestrator merges C1.*

**Files:** Create `inbox/InlineDraft.tsx` (+ test). Modify `InboxView.tsx`.
- When the open conversation has a pending escalation (from `useEscalations().items`, matched on `conversationId`), show a card pinned above the composer:
  - the reason in plain words and the holding countdown
  - Claude's editable draft
  - the buttons "Gửi" (sends the draft, or the edited text through the `edit` action), "Bảo Claude…", and "Mở trong Cần duyệt"
- It uses exactly the same `escalations.act` actions as the Approvals page. The composer stays usable.

- [x] Tests: the card appears only for a matching escalation; an edited draft calls `act(id,'edit',text)`; a double click acts once. Commit.

### Task B6: Buyer panel

**Files:** Modify `inbox/BuyerPanel.tsx`, `BuyerOrders.tsx`, `ProductLookup.tsx` and their tests.
- The order cards are clickable and open the order drawer from C2 (after the merge; until then they're plain cards).
- Status pills use the per-platform labels from C2's `orderStatusLabel`.
- The dev "Giả lập …" buttons move into a collapsed "Công cụ thử nghiệm" section, shown only for `platform === 'fake'`.

- [x] Commit. (Done by the orchestrator.)

---

## Track C: Approvals, orders, history, handbooks

### Task C1: `useEscalationAction` and the approval card rework

**Files:** Create `src/renderer/state/useEscalationAction.ts` (+ test). Modify `approvals/ApprovalsView.tsx` and `ApprovalsView.test.tsx`.

**Produces:** `useEscalationAction(id: string, onDone: () => void): { run(action: OperatorAction, text?: string): Promise<void>; busy: boolean; error: string[] | null }`. It ignores re-entry while busy and maps `ActResult` to plain-words error lines (move `describe()` into it).

Card rework:
- The header line is a plain-words headline built from the category, e.g. "Khách muốn đổi trả / hoàn tiền". The raw reason codes become a secondary line.
- One smart primary button: "Gửi" when the draft is unchanged, and "Gửi bản đã sửa" (the `edit` action) once the text has changed. "Hoàn tác sửa" restores Claude's draft.
- The holding countdown becomes a thin progress bar plus text, refreshed every 15s.
- ⌘Enter in the draft triggers the primary action.
- "Bỏ qua" asks for a two-step inline confirmation ("Bỏ qua? Khách sẽ không nhận gì." with "Bỏ qua" and "Không"). After A merges, switch this to `ConfirmDialog` and add a toast.
- An acted card collapses out over 180ms.

- [x] Tests for the hook: busy re-entry, the invalid mapping, and an escalation resolved elsewhere returning `invalid` (Review Focus 3). Commit.
- [x] Tests for the card: the primary label switches when edited, ⌘Enter sends, ignore needs confirmation. Commit.

### Task C2: Orders: per-platform labels, status chips, detail drawer

**Files:** Modify `orders/format.ts` (+ test), `OrdersView.tsx` and `OrdersTable.tsx` (+ tests). Create `orders/OrderDrawer.tsx` (+ test). Uses A's `Drawer` after the merge; until then build the content component `OrderDetail` first.

**Produces:** `orderStatusLabel(platform: Platform, status: OrderStatus): string`. Platform wording:
- Shopee `to_ship`/`ready`: "Chờ lấy hàng"
- TikTok: "Chờ vận chuyển"
- Lazada: "Chờ đóng gói"

Every other status falls back to `vi.orderStatus`. Check the `OrderStatus` enum for the real members and map only those.
- Filters: status chips with counts replace the status select. A search box matches the order ID and buyer name (`normalizeVi` from B2's `src/renderer/text/normalize.ts`; until it merges, use a local copy and delete it on merge). The date range is styled.
- A row click opens the drawer: items with variant × quantity and price, total, buyer, tracking number with a copy button, order date, and status. The buttons are "Mở hội thoại", and "Mở trên sàn", which opens the shop view.

- [x] Commits: labels, chips plus search, drawer.

### Task C3: Answer history and the "Chưa đúng" flow

**Files:** Modify `history/HistoryView.tsx` (+ test).
- Rows show the kind pill, buyer, shop badge and a two-line clamp of the answer, and expand on click.
- "Chưa đúng" opens a `Dialog` holding the buyer's question, Claude's answer and a textarea for the right answer. Saving shows the toast "Đã gửi đề xuất vào Sổ tay".

- [x] Commit.

### Task C4: Handbooks: guided shop info for the owner

**Files:** Create `handbooks/ShopInfoForm.tsx`, `handbooks/shop-info.ts` (+ test). Modify `HandbooksView.tsx` (+ test).
- `shop-info.ts` has these functions:
  - `renderShopInfo(info: ShopInfo): string` produces a markdown block wrapped in `<!-- shop-info:start -->` and `<!-- shop-info:end -->`.
  - `upsertShopInfo(handbook: string, info: ShopInfo): string` replaces the existing block or appends one.
  - `parseShopInfo(handbook: string): ShopInfo | null`
- `ShopInfo` fields, all optional strings:
  - `hours` (giờ trả lời tin)
  - `shippingTime` (thời gian giao)
  - `returns` (đổi trả)
  - `warranty` (bảo hành)
  - `induction` (sản phẩm nào dùng được bếp từ)
  - `materials` (chất liệu: inox 304, chống dính…)
  - `care` (cách dùng và vệ sinh: máy rửa bát, nhiệt độ)
  - `gifts` (quà tặng / khuyến mãi đang chạy)
- A "Thông tin shop" tab per shop scope shows the form with cookware-specific placeholders. Saving goes through the existing `handbooks.save` with the upserted content. Blank fields are left out of the block.
- The markdown editor gets a "Xem trước" toggle. Render with a tiny internal renderer for headings, lists, bold and paragraphs only; no new dependency.

- [x] Tests: round trip parse(render(x)) equals x; upsert replaces the block and keeps the text around it; blank fields are omitted. Commit the logic, then the form, then the preview.

### Task C5: Activity view

**Files:** Modify `activity/ActivityView.tsx` (+ test).
- Events are grouped by day. Each row has an icon by kind (sent, escalated, blocked, login, settings) and is filtered with chips. Relative time, with the full time on hover.

- [x] Commit. (Done by the orchestrator. Under a day heading, the clock time (HH:mm) reads better than "5 phút trước", so rows show that, with the full date and time on hover. A follow-up commit gives approvals, history, activity and orders one shared `EmptyState`.)

---

## Wrap-up (orchestrator)

- [ ] Merge all three tracks into `ui-redesign`, run the full `pnpm lint && pnpm typecheck && pnpm test && pnpm e2e`, and review the tour screenshots.
- [ ] Then real-shop adaptation: Phase 7 recon on the owner's non-sensitive Shopee shop, with the owner logging in himself. Adjust platform-specific UI from what we see there.

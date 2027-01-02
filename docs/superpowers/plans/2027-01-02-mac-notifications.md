# Mac notifications: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Work through the tasks in order, ticking each checkbox. At least one commit per task.

**Goal:** The owner hears about what needs him, once, at the right time, and a click opens it.

**Architecture:** Sources in core read what is wrong now; `OwnerAlerts` stores it, applies the rules and hands finished messages to outlets. `src/main/owner-alerts.ts` is the Mac outlet. Tổng quan reads the same list.

**Tech stack:** TypeScript, better-sqlite3, zod, Electron `Notification`, React, vitest, Playwright.

**Spec:** `docs/superpowers/specs/2027-01-02-owner-alerts-design.md`

## Global constraints

- `src/core/owner-alerts/` imports no Electron, main or renderer.
- Owner-facing text is Vietnamese: notifications in `src/shared/labels.vi.ts`, the window's in `src/renderer/i18n/vi.ts`.
- Defaults: wait 15 minutes, quiet 22:00 to 07:00, summaries 08:00 and 21:30.
- The repo is public: invented data only. Nothing touches real shops or the live database.
- `pnpm lint && pnpm typecheck && pnpm test` is green at every commit.

## Review focus

- Settings saved by an older version have no alert fields: they are kept, and the new fields get their defaults.
- The Mac was off at 08:00: the summary comes late, once, after the shops had time to be read.
- A source fails or can't tell: open problems stay, and nothing is told twice when it works again.
- A shop flaps between logged in and out: one alert per 15 minutes, but one that stays out is told.
- Quiet hours in the middle of the day: what came in isn't held until the next morning.

## Tasks

### Task 1: Settings
**Files:** `src/core/stats/service-settings.ts` and its test.
**Produces:** `ALERT_KINDS` (`draft waiting failed return order stock shop claude`), `AlertKind`; `ServiceSettings` gains `alerts: Record<AlertKind, boolean>`, `morning: string | null`, `evening: string | null`.
- [x] Tests: defaults (15, all on, 08:00, 21:30); JSON of the old shape keeps its values and gets the new defaults.
- [x] Implement; commit.

### Task 2: The list and its rules
**Files:** create `src/core/store/migrations/032_owner_alerts.sql`, `src/core/owner-alerts/{types,alert-store,schedule,words,owner-alerts}.ts` with tests; modify `src/shared/labels.vi.ts`, `src/core/events.ts` (`alerts.changed`, `alert.open`).
**Produces:** `Problem`, `Found`, `Source { name, every, on, read(): Found[] | null }`, `AlertMessage { kind, title, body, open }`, `AlertTarget`; `new OwnerAlerts({ db, bus, settings, sources, day, shopName, onError, now })` with `start()`, `stop()`, `onAlert(fn)`, `look(names?)`, `tick()`, `open()`.
- [x] Tests, with a fake clock and fake sources: once and after a restart; solved; grouped; each kind in quiet hours; the 3-hour and 24-hour return; summary-only kinds; a kind that is off; both summaries, late, moved and off; the five lines of the review focus.
- [x] Implement; commit the store and schedule, then words, then rules.

### Task 3: Sources
**Files:** create `src/core/owner-alerts/{sources,duty}.ts` with tests; modify `outbox.ts` (`failed_at`), `unusual-orders.ts` (`news`, no quiet hours), `service-watch.ts` (`check()` returns waits with `sure`), `telegram/notifier.ts` (uses `duty.ts`).
**Consumes:** `Source`, `Found` from Task 2.
- [x] Tests per source on real stores: what opens it, what solves it, what isn't news. The Telegram tests stay green unchanged.
- [x] Implement one source group per commit.

### Task 4: The Mac outlet
**Files:** create `src/main/owner-alerts.ts` and test; modify `main.ts`, `service-ipc.ts`; delete `notifications.ts`, `service-notifications.ts`, `return-watch.ts`, `stock-watch.ts`, `core/tracking/deadlines.ts` and their tests.
- [x] Test: a message is shown, a click brings the window forward and emits `alert.open`, a buyer message shows nothing.
- [x] Implement; commit.

### Task 5: The window
**Files:** `App.tsx`, `OrdersView.tsx`, `TrackView.tsx`, `Todo.tsx`, `sources.ts`, `overview.ts`, `ServiceSettings.tsx`, `vi.ts`, their tests.
- [x] Tests: each `AlertTarget` opens its page; the four new lines and where they lead; the new settings save.
- [x] Implement targets, then Tổng quan, then settings; a commit each.

### Task 6: End to end, and the documents
**Files:** create `test/e2e/alerts.e2e.ts`; modify the iPhone, main, overview-money and order-tracking specs, the roadmap, AGENTS.md.
- [x] With a fake shop: a draft notifies, its click opens the chat; a buyer message doesn't notify; a restart doesn't repeat it; screenshots of Tổng quan and the settings.
- [x] Full checks: lint, typecheck, test, e2e.

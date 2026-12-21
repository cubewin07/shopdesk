# Phase 7: Rollout Stages per Shop — Implementation Plan

> **For agentic workers:** implement task by task, test first, and commit after each task (and each distinct step). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every shop gets a rollout stage in Settings. Today the shadow week and approve-all only exist for ShopManager, switched in a JSON file. This phase gives them to any connector, so the own Shopee and TikTok connectors (phases 9–11) start in Chạy thử, and the owner moves each shop forward himself.

**Why now:** On 2026-12-21 the user decided ShopDesk reads and answers Shopee and TikTok by itself (roadmap "Direction change"). This phase needs no real platform, so it can be built and tested on the fake platform while the recon (phase 8) waits for the owner's time.

**Spec:**
- `docs/superpowers/specs/2026-12-05-shopdesk-design.md` §6.4 (outbox) and the decision log (2026-12-21 rows)
- the features to keep come from `2026-12-21-shopmanager-shadow-week.md` and `2026-12-21-shopmanager-approve-all.md`

## The stages

| Stage (UI) | Stored as | Claude and templates | What reaches buyers |
|---|---|---|---|
| **Chạy thử** | `dry_run = 1`, `mode = 'auto'` | act as in Tự động, so the digest shows what auto would do | nothing: every send is recorded as `dry_run` |
| **Duyệt hết** | `dry_run = 0`, `mode = 'draft_only'` | only draft | the owner's taps and his own replies, plus the delayed holding message (2026-12-21 decision) |
| **Tự động** | `dry_run = 0`, `mode = 'auto'` | send routine replies | as today |
| **Tắt** | `mode = 'off'` | nothing | the owner's own replies only |

Rules:
- **New shops** on a real platform (Shopee, TikTok, Lazada) start in Chạy thử. Fake shops start in Duyệt hết, as today.
- **Tự động can't be chosen straight from Chạy thử.** A shop goes through Duyệt hết first, the same "leaving the shadow week never auto-sends" rule as before.
- Web-only shops (no connector) keep only Tắt available, as now.
- **ShopManager shops stay as they are.** `shopmanager.local.json` still dry-runs them, and phase 12 removes them. The per-shop stage also applies to them, and it can only make things safer.

## Global constraints

- **Dry run sits at the outbox,** before any connector, so no connector can forget it. A shop in Chạy thử never reaches `sendText`.
- Only `OutboxProcessor` reaches `sendText`. The gate and guard can only make things safer.
- The existing mode IPC stays for one release; the UI moves to stages.
- Commits are under ~300 lines each, with lint, typecheck and tests green.

## Task 1: the stage in the store

- [x] Migration `015_dry_run.sql` adds `shops.dry_run INTEGER NOT NULL DEFAULT 0`. Existing native shops on real platforms get `dry_run = 1`. They are web-only today, so nothing changes for the owner.
- [x] `Shop.dryRun`, plus `shopStage(shop)` and `stagePatch(stage)` in `core/domain.ts`, mapping the table above. Tests.
- [x] `ShopsRepo.create` sets `dry_run = 1` for real platforms. Tests.
- [x] Commit.

## Task 2: dry run at the outbox

- [x] `OutboxProcessor`: when the item's shop has `dryRun`, it records the item as failed `dry_run` (audited by `outbox.failed` with that cause). It never calls the connector, and the pacing slot is still taken. Tests: the connector's `sendText` is never called, and the existing dry-run display and notifier behaviour hold.
- [x] Commit.

## Task 3: setting the stage

- [x] `ShopManager.setStage(id, stage)`:
  - applies `stagePatch`
  - refuses `auto` from Chạy thử (`stage_skip`), and anything but Chạy thử or Tắt for web-only shops (`web_only`)
  - audits `shop.stage_set` (operator)
  - emits `shop.updated`

  IPC `shops:setStage` (zod), preload and api. Tests.
- [x] Commit.

## Task 4: Settings shows stages

- [x] The shop card's three mode buttons become four stage buttons: Chạy thử / Duyệt hết / Tự động / Tắt, each with a one-line Vietnamese hint. Tự động is disabled in Chạy thử, with the hint "Chuyển sang Duyệt hết trước". Tests.
- [x] ShopRail and the shop status show "Chạy thử" for shops in that stage. Tests.
- [x] Commit.

## Task 5: the shadow notes follow the shop's stage

- [x] `inShadowWeek(shop, smDryRun)` becomes true for `shop.dryRun`, or for a ShopManager shop while ShopManager dry-runs. The shop page note and the reply-box note use it. Tests. A web-only shop keeps its web-only note instead.
- [x] Commit.

## Task 6: one evening digest across stages

- [ ] `shadowDigest` and `approvalDigest` take the list of shop ids instead of the ShopManager/Sapo SQL. Tests are updated.
- [ ] `composeRolloutDigest` builds one message:
  - a Chạy thử section for shops in Chạy thử (and ShopManager shops while ShopManager dry-runs)
  - a Duyệt hết section for real shops in Duyệt hết
  - a per-shop name line when more than one shop is in a stage
  - nothing when no real shop is in either stage

  Tests.
- [ ] Commit.

## Task 7: the connector contract learns send-and-confirm

- [ ] `contract.ts`: a connector whose send outcome is unknown must return `unconfirmed`, never a plain error. The fake connector gets a test hook for it, and the contract test covers it.
- [ ] Commit.

## Task 8: verify

- [ ] `pnpm lint && pnpm typecheck && pnpm test` and `pnpm e2e` are green. An e2e test covers setting a fake shop to Chạy thử: a reply shows "Chạy thử: chưa gửi cho khách", and the fake connector received nothing.
- [ ] In the running app, Kimcook and TikTok show Chạy thử (web-only, so only Tắt can be changed), and the fake shop can move through the stages.

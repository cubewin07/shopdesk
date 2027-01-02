# Clear shop alerts: design and plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A warning about a shop says what is wrong and what to do, and a shop is never blamed for the Mac's network or for Shop Manager.

**Architecture:** `Shop.problem` holds the cause next to `status`. ConnectorHost sets it, `src/shared/labels.vi.ts` words it once, and the shop list, banner, inbox, Tổng quan and the alert list all read it.

**Spec:** Approved by the user on 2027-01-02 ("Build all of it"). Builds on `2027-01-02-owner-alerts-design.md` and wins over it for shops (its §3 row `shop`).

## Why

The log of 2026-12-29 to 2027-01-02: 19 times all three Shopee shops were marked broken in the same minute (`HTTP 0`), mostly while the Mac was half awake at night. Shop Manager being closed was reported as "logged out". Every other failure read "connection error, log in again". After a restart "needs verification" became "log in again".

## Causes and when they are told

| `ShopProblem` | Set when | Told |
|---|---|---|
| `logged_out`, `verification_required` | the platform says so | right away, per shop |
| `messages`, `orders`, `products` | that part could not be read | after 15 minutes, per shop |
| `unreachable` | the page's requests can't be made, though the Mac is online | after 15 minutes, once for all shops |
| `changed` | a payload doesn't have the format we know | right away, once per platform |
| `shopmanager_closed`, `shopmanager_refused` | Shop Manager doesn't answer, or refuses the key | after 5 minutes, once for all shops |
| (none) | the Mac is offline | after 10 minutes, once; no shop is marked |

- **Waiting** counts from when the problem opened or the Mac woke, whichever is later. A problem solved before that is never told, and isn't in a summary.
- **Nobody at the Mac** (no input for 10 minutes): the network alerts wait. A Mac that wakes itself at night is offline for minutes at a time.
- **While offline** only logins, verification, `changed` and Shop Manager are listed; the rest comes back by itself.
- A login that is needed outranks everything else about that shop.
- "ShopDesk tự thử lại" has to be true: a lost chat channel reloads the hidden page at each session check until it is back, and a part that failed offline is read again once the session is confirmed.

## Global constraints

- Telegram gets nothing new.
- UI strings are Vietnamese; words shared with the alerts live in `src/shared/labels.vi.ts`.
- No sends are touched.

## Review focus

- The Mac wakes at night without a network: no shop marked, nothing told.
- Shop Manager closes while a TikTok shop also needs a login: the login stays, also after Shop Manager is back.
- Two parts fail and one recovers: the warning names the one that is left.
- A shop marked before the update has no cause: it still gets sensible words.
- The second TikTok shop notices Shop Manager seconds after the first: still one notification.

## Tasks

- [x] **1. The cause.** `ShopProblem`, `Shop.problem`, `shopProblem(shop)` in `domain.ts`; migration `033_shop_problem.sql`; `ShopsRepo.update` takes `problem` and clears it when only `status` is given.
- [x] **2. Connectors say the cause.** `connector.error` carries `problem`; `UnreachableError`, `problemFrom(error, part)`; Shop Manager closed or refused is no logout; Shopee gets a lost chat channel back.
- [x] **3. ConnectorHost keeps it.** Causes per failed part, nothing marked while offline, read again afterwards.
- [x] **4. Alerts.** `Found.after` (ms), problem kind `shops`, the new words, offline as a source.
- [x] **5. Screens.** Shop list, banner, inbox note, Tổng quan.
- [ ] **6. Verify.** lint, typecheck, unit, e2e; the owner-alerts design and the main spec point here.

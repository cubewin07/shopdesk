# Phase 8: Shopee Recon Plan

> **For agentic workers:** Steps use checkbox (`- [ ]`) syntax. Tasks 1–2 are product code (TDD); Tasks 3–5 are recon work with the owner, whose deliverables are a document and sanitized fixtures.

**Goal:** Learn exactly how Kimcook's Shopee Seller Center (Vietnam) reports login state, loads conversations, receives new messages, sends messages, and lists orders and products, so that Phase 9 (reading) and Phase 10 (sending) are written against facts. This resumes `2026-12-05-phase-0-shopee-recon.md`, whose questions Q1–Q10 are answered here.

**Why a recorder inside ShopDesk:** Kimcook is already logged in inside ShopDesk, on its own partition and proxy. The Phase 0 spike opened a separate partition, which would need another login and would not show the traffic exactly as ShopDesk's own views see it. The recorder is dev-only and off unless an environment variable turns it on.

**Spec:** `docs/superpowers/specs/2026-12-05-shopdesk-design.md` §6.2, §4. Roadmap row 8.

## Global constraints

- **Watch only.** The recorder never sends a request or changes a page. The agent does not click anything in Kimcook's Seller Center except to navigate between pages the owner points to; the **owner** clicks through chats, orders and products.
- **Sending is recorded only for messages between our own buyer account and Kimcook.** The owner logs in to the buyer account themself. Never reply to, or send from, a real buyer's conversation.
- **The human logs in** and handles any CAPTCHA or OTP. The agent never asks for, types or stores passwords, OTPs, cookies or tokens.
- **Captures stay local and git-ignored** (`spikes/shopee-recon/captures/`). Login, auth and OTP URLs are not recorded. Cookie, authorization and CSRF header values are never written; JSON fields named like tokens, passwords, secrets or cookies are replaced with `<redacted>`.
- **Only sanitized fixtures are committed** (`test/fixtures/shopee/`): buyer names → `buyer_1…`, IDs → stable fake IDs, no phone numbers, addresses, avatars or image URLs. Check `git status` before every commit.

## Task 1: Recorder core (redaction and filtering)

- [x] `src/main/recon/redact.ts`, pure and tested:
  - `isRecordable(url)`: Shopee hosts only (`shopee.vn` and its CDN/API siblings), never login/auth/OTP/captcha/password URLs.
  - `safeHeaders(h)`: header names only; `cookie`, `set-cookie`, `authorization` and `x-csrftoken` → `<redacted>`; other `x-*` / `af-*` values cut to 12 characters (enough to spot signed headers, not to reuse them).
  - `redactBody(text)`: if it parses as JSON, replace values of keys matching token/password/secret/cookie/csrf/session/otp with `<redacted>`, recursively; otherwise return as is, capped at 200 KB.
  - socket.io frames (digits before JSON) are redacted the same way.
- [x] Commit.

## Task 2: Recorder wiring (dev only)

- [x] `src/main/recon/recorder.ts`: attaches `webContents.debugger` to a shop's workspace, worker and pop-up windows and appends JSONL lines (`http`, `ws_open`, `ws_recv`, `ws_send`, `ws_close`, `nav`) using Task 1's helpers.
- [x] `ElectronViewHost` gains an `onShopWebContents(shop, wc, label)` hook, called for the workspace, the worker and every pop-up.
- [x] `main.ts` turns the recorder on only when the app is **not packaged** and `SHOPDESK_RECON_DIR` is set; `SHOPDESK_RECON_SHOP` limits it to one shop by display name. The log says where it records.
- [x] `spikes/shopee-recon/analyze.js` keeps working on the new files (same line shape).
- [x] Found while recording: Seller Center runs chat in a **shared worker** (`banhang.shopee.vn/chateasy/worker.js`) that a page's own debugger cannot reach, and calls regional hosts (`seller.shopee.sg`, `*.shopee.com`). So the recorder also follows a page's workers, notes the hosts of skipped traffic, and in recon mode opens a DevTools port on 127.0.0.1 (random port, unpackaged app only) to attach to **Shopee shared workers only**.
- [x] Commit.

## Task 3: Record Kimcook with the owner (Q1–Q6, Q8–Q10)

Start ShopDesk with `SHOPDESK_RECON_DIR=spikes/shopee-recon/captures SHOPDESK_RECON_SHOP=Kimcook pnpm start`. The owner, in Kimcook's view:

- [x] **Q1 Login state:** reload Seller Center. Which response proves logged in, and where are the shop's ID and name?
- [x] **Q2 Chat page:** open the chat (webchat). Note its URL and whether it opens in the page, a pop-up or a new tab, and whether it works on its own (so the worker view can be parked there).
- [x] **Q3 New messages:** with chat open, the owner sends a message **from our buyer account** to Kimcook. WebSocket, polling or push? Record the frame or response: conversation ID, message ID, sender, type, text, timestamp.
- [ ] **Q4 List and history:** scroll the conversation list and an old thread. Which calls, and which pagination parameters?
- [x] **Q5 Message kinds:** (text, product card, sticker recorded; image/order card/locked/non-buyer still open) from the buyer account, send text, an image, a product link and an order card. Note how each looks, and how Shopee's own auto-reply/chatbot looks (→ `platform_bot`). Also note how locked chats and non-buyer (shop ads, vouchers, system) conversations are marked.
- [ ] **Q6 Replies from elsewhere:** the owner replies to the buyer account from the Shopee Seller phone app. Does the echo arrive in ShopDesk's view?
- [ ] **Q8 Orders:** open the order list and one order. Which calls, and which status values (mapped to the spec's normalized statuses, including return, refund and cancel)?
- [ ] **Q9 Products:** open the product list and one product. Which calls give variants, price and stock?
- [ ] **Q10 Limits:** the length limit, the consecutive-message limit and the reply window if visible; which banned-word or phone-number warnings Shopee shows.

**Outcome (2026-12-21):** opening the buyer's thread in Webchat through DevTools input raised Shopee's "Verification can't be completed" dialog, so recon stopped there. Q4, Q6, Q7, Q8 detail, Q9 and Q10 move to the start of Phase 9 (in-page, no DevTools input) and Phase 10 (the owner sends one reply by hand). See `docs/platforms/shopee.md` → Bot detection and Decision.

## Task 4: Record one send (Q7), buyer account only

- [ ] In Kimcook's chat with **our buyer account only**, the owner types and sends one short reply from Seller Center's own chat box. Record the request: endpoint, body, and which headers look signed or anti-bot.
- [ ] Do **not** replay it in this phase. Whether an in-page `fetch` replay works is tested in Phase 10, against the buyer account only.

## Task 5: Findings, fixtures and decision

- [x] `docs/platforms/shopee.md`: answers to Q1–Q10 with the endpoints and payload shapes (field names and meanings, never real values).
- [ ] `test/fixtures/shopee/`: sanitized samples for the conversation list, a thread page, a new-message frame of each kind, a send request/response, an order list, an order detail and a product list.
- [x] A **Decision** section: how Phase 9 detects new messages (passive WebSocket/XHR in the worker view), how it backfills, how Phase 10 sends (in-page `fetch` or UI automation, against the spec's criteria: confirmable echo, low detection risk, survives reloads), how it confirms an uncertain send, and the risks seen.
- [ ] Update `config/policy/platforms.yaml` limits marked "verify in Phase 7/8" if Q10 answered them.
- [ ] `git status` shows no captures; commit docs and fixtures.

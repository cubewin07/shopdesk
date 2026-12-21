# Phase 11: TikTok Shop recon and connector

**Goal:** ShopDesk reads and answers the owner's TikTok Shop itself, inside its logged-in shop view, the way
Phases 8–10 did for Shopee. Same safety rules; TikTok shops start in Chạy thử.

**Spec:** §6.4 (outbox pipeline), §10 (connectors), decision log 2026-12-21 (own connectors; no debugger on
shop pages; never forge platform signatures; Lazada stays web-only).

**Lessons carried over from Shopee**
- No debugger on a shop page (Shopee's anti-bot noticed it). Recon uses the in-page probe only.
- Never open or reply to a real buyer's chat. Only chats with our own TikTok buyer account.
- Shapes only in recon captures: paths, key names, value types. No tokens, cookies or message text.
- A signed send API is never called directly; if sends are signed, type into the seller center's own chat box.
- A hidden sender page must paint (offscreen rendering), and a slow send must not trigger a second draft.

## Task 1: Probe for any platform

- [x] `SHOPDESK_CHAT_PROBE_MATCH` (a regex) chooses which fetch/XHR paths are recorded; the default stays
      Shopee's `/webchat/api/`.
- [x] The probe also wraps `WebSocket`: host and path, direction, frame kind (text/binary) and size, and the key
      shape of JSON text frames. Binary frames are never decoded.
- [x] Tests; commit.

## Task 2: Watch-only recon of the seller center

- [x] With the probe on for the TikTok shop, open the seller center home, the order list, the product list and
      the chat list (no conversation opened). Record: login check, shop identity, chat list and unread calls,
      the live channel, order and product calls, and which ones are signed.
- [x] Write `docs/platforms/tiktok.md` (hosts, login, chat, orders, products, bot detection). Commit.

## Task 3: Buyer messages (our buyer account)

- [ ] The owner logs in to our TikTok buyer account in Chrome themselves. From it, send the shop a text, a
      product card and a sticker. Record how they arrive on the seller side. Commit findings.
- [ ] One reply from the seller center to the buyer account, sent by hand, to record the send and how the shop's
      own replies come back.

## Task 4: Decision

- [ ] How ShopDesk reads (push channel, polling the unsigned list) and sends (API or typing), written into
      tiktok.md and the spec decision log. Commit.

## Task 5: Reading

- [ ] `src/connectors/tiktok/`: payload schemas and mappers from sanitized fixtures, live messages to Hộp thư,
      session check with logged-out alerts, products and orders as far as unsigned calls allow.
- [ ] Contract tests (read-only); `hasDataConnector` includes TikTok. Commit per step.

## Task 6: Sending

- [ ] `sendText` by the method chosen in Task 4, confirmed by the platform's copy of our own message.
- [ ] TikTok shops may leave Chạy thử. Contract test without `readOnly`. Commit.

## Task 7: Real check, docs, push

- [ ] TikTok shop in Duyệt hết: a hand reply and an approved draft to our buyer account arrive once. Back to
      Chạy thử.
- [ ] `pnpm lint && pnpm typecheck && pnpm test`, `pnpm e2e`. Update tiktok.md, the roadmap and this plan.
      Push and update PR #16.

**Paused 2026-12-22 at Task 3** (no way to send a buyer message without the TikTok app); see `docs/platforms/tiktok.md` → Paused.

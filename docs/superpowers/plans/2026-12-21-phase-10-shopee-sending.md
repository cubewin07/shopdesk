# Phase 10: Shopee connector, sending

**Goal:** ShopDesk sends replies to Shopee buyers itself, from inside the shop's own logged-in page. Every send goes through the outbox pipeline. The pushed copy of our own message confirms it, and there are no double sends. Tested only between our buyer account ("cubewin") and Kimcook.

**Roadmap row:** 10. **Spec:** §6.4 (outbox, send and confirm), §6.5 (freshness).

## What we know (docs/platforms/shopee.md → Phase 10 findings)

- Sending is chat HTTP under `/webchat/api/v1.2/…`. It uses the chat session's bearer token from the page's `mini-session` storage plus `csrf_token` / `SPC_CDS_CHAT` query values, and carries no anti-bot signatures. A `90309999` error means Shopee wants a captcha.
- The send call goes through a chat module that only loads with the chat panel, so its exact body isn't in the code we have. **The body must be captured, never guessed.**
- **A debugger attached to a shop page triggers Shopee's verification prompt.** Recon of the send has to happen inside the page.
- The shop's own replies are pushed back through the chat worker within seconds (`send_by_yourself: true`), and Phase 9 stores them as `seller_human`. That push is the send confirmation.

## Safety rules for this phase

- Only the outbox calls `sendText`. The Chạy thử check stays in the outbox before the connector.
- The chat session token, `csrf_token` and `SPC_CDS_CHAT` are read and used inside the page. They're never returned to the main process, logged or stored.
- The script only allows the exact send path, to a conversation ShopDesk has seen, with text only.
- Captcha or verification → `{ ok: false, error: 'verification_required' }`, never retried, and the session state changes so the owner is alerted.
- An unclear result (timeout, a non-JSON answer) → wait for the pushed copy; if none comes, `unknown`, never retried (the double-send rule from Phase 7).
- No automated clicking or typing in Seller Center. No debugger.

## Tasks

### Task 1: In-page probe for chat requests (dev only)

- [ ] `src/main/recon/chat-probe.ts`: when `SHOPDESK_CHAT_PROBE=<shop display name>` is set and the app isn't packaged, every shop page and pop-up of that shop gets a script on `dom-ready` that wraps `fetch` and `XMLHttpRequest` for `/webchat/api/` URLs. For each call it logs, through a prefixed `console.log`:
  - method and path, without the query
  - query parameter names
  - header names
  - the body's shape: key names and value types, with only the values of `type`-like keys kept
  - the status and the response's shape

  It never records values. The main process writes these lines to `spikes/shopee-recon/captures/chat-probe-*.jsonl`.
- [ ] Tests: shape extraction and redaction in a vm, with no values leaking.
- [ ] Commit.

### Task 2: Capture one send (owner's buyer account only)

- [ ] Start ShopDesk with the probe for Kimcook. Send one reply from Seller Center's chat panel to "cubewin" only.
- [ ] Write the send request's shape, the response's shape and the error answers into shopee.md. Add a sanitized fixture `test/fixtures/shopee/send-response.json`.
- [ ] Commit.

### Task 3: Send script

- [ ] `src/connectors/shopee/send-script.ts`: builds the in-page script for one text message, from the shape captured in Task 2. It reads the session token inside the page, sends, and returns only `{status, code, messageId?, requestId}`. Allow-list for the path, conversation and text. Tests in a vm with a fake `fetch` and fake storage.
- [ ] Commit.

### Task 4: `sendText` with send-and-confirm

- [ ] `ShopeeConnector.sendText(conversationId, text)`:
  1. Seller Center must be logged in.
  2. Run the send script.
  3. Map the answer: 200 with a message id → wait up to 10 s for the pushed copy, then `ok` either way (the id is proof). Captcha → `verification_required`. A clear refusal (4xx with a known code) → `{ ok: false, error }`, retryable by the outbox. Anything unclear → wait for the push; if it comes, `ok`; otherwise `unknown`.
- [ ] Matching the pushed copy: same conversation, `send_by_yourself`, same text, after the send started (and the request id, if Task 2 shows it's echoed).
- [ ] Shopee shops may send once the connector can (`canSend`). Kimcook still starts in Chạy thử.
- [ ] Contract test without `readOnly`, plus unit tests for every branch.
- [ ] Commit per step.

### Task 5: Real check on Kimcook (buyer account only)

- [ ] Put Kimcook in Duyệt hết. In Hộp thư, reply to "cubewin" by hand: the buyer account receives it once, and ShopDesk marks it sent.
- [ ] Approve one Claude draft to "cubewin" from Cần duyệt or Telegram: received once.
- [ ] Put Kimcook back in Chạy thử afterwards.

### Task 6: Checks, docs, push

- [ ] `pnpm lint && pnpm typecheck && pnpm test`, then `pnpm e2e`. Update shopee.md, the roadmap and this plan. Push and update PR #16.
- [ ] The rollout (a week in Chạy thử → Duyệt hết → Tự động) is the owner's, run with the daily digest.

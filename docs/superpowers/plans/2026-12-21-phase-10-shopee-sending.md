# Phase 10: Shopee connector, sending

**Goal:** ShopDesk sends replies to Shopee buyers itself, from inside the shop's own logged-in page. Every send goes through the outbox pipeline. The pushed copy of our own message confirms it, and there are no double sends. Tested only between our buyer account ("cubewin") and Kimcook.

**Roadmap row:** 10. **Spec:** §6.4 (outbox, send and confirm), §6.5 (freshness).

## What we know (docs/platforms/shopee.md → Phase 10 findings)

- Sending is chat HTTP under `/webchat/api/v1.2/…`. Task 2 showed it is **signed** (anti-bot headers and a device fingerprint), so ShopDesk sends by typing into Seller Center's own chat box. A `90309999` error means Shopee wants a captcha.
- The send call goes through a chat module that only loads with the chat panel, so its exact body isn't in the code we have. **The body must be captured, never guessed.**
- **A debugger attached to a shop page triggers Shopee's verification prompt.** Recon of the send has to happen inside the page.
- The shop's own replies are pushed back through the chat worker within seconds (`send_by_yourself: true`), and Phase 9 stores them as `seller_human`. That push is the send confirmation.

## Safety rules for this phase

- Only the outbox calls `sendText`. The Chạy thử check stays in the outbox before the connector.
- The chat session token, `csrf_token` and `SPC_CDS_CHAT` are read and used inside the page. They're never returned to the main process, logged or stored.
- The script only allows the exact send path, to a conversation ShopDesk has seen, with text only.
- Captcha or verification → `{ ok: false, error: 'verification_required' }`, never retried, and the session state changes so the owner is alerted.
- An unclear result (timeout, a non-JSON answer) → wait for the pushed copy; if none comes, `unknown`, never retried (the double-send rule from Phase 7).
- No debugger on shop pages. Input only through trusted Electron input events, into the hidden worker page, after the safety checks in Task 4.

## Tasks

### Task 1: In-page probe for chat requests (dev only)

- [x] `src/main/recon/chat-probe.ts`: when `SHOPDESK_CHAT_PROBE=<shop display name>` is set and the app isn't packaged, every shop page and pop-up of that shop gets a script on `dom-ready` that wraps `fetch` and `XMLHttpRequest` for `/webchat/api/` URLs. For each call it logs, through a prefixed `console.log`:
  - method and path, without the query
  - query parameter names
  - header names
  - the body's shape: key names and value types, with only the values of `type`-like keys kept
  - the status and the response's shape

  It never records values. The main process writes these lines to `spikes/shopee-recon/captures/chat-probe-*.jsonl`.
- [x] Tests: shape extraction and redaction in a vm, with no values leaking.
- [ ] Commit.

### Task 2: Capture one send (owner's buyer account only)

- [x] Start ShopDesk with the probe for Kimcook. Send one reply from Seller Center's chat panel to "cubewin" only.
- [x] Write the send request's shape, the response's shape and the error answers into shopee.md. Add a sanitized fixture `test/fixtures/shopee/send-response.json`.
- [ ] Commit.

### Task 3: Map Seller Center's chat panel (read-only)

Sending is signed (Task 2), so ShopDesk types into Shopee's own chat box (owner decision, 2026-12-21).
- [x] With the cubewin chat open, read the panel's DOM structure from inside the page (no debugger): the chat entry button, the conversation search box, list items with buyer names, the open chat's header name, the message input and the send button. Record selectors, roles and stable attributes in shopee.md. Never record message text.
- [x] Commit.

### Task 4: Chat-box sender

- [ ] `src/connectors/shopee/chat-box.ts`: in-page scripts that only *read* the layout (find an element by the Task 3 rules and return its centre, read the open chat's buyer name, read the input's value). All input goes through the page handle's trusted `sendInputEvent` / `insertText`.
- [ ] `PageHandle` gets `sendInput` (mouse click at a point, key press) and `insertText`. ElectronViewHost implements them with `webContents.sendInputEvent` and `insertText`. No debugger.
- [ ] Steps for one send, each checked before the next:
  1. Open the chat panel.
  2. Search for the buyer's exact name and open the matching chat.
  3. **Confirm the header shows exactly that buyer.**
  4. Clear the input, insert the text, **confirm the input holds exactly the text**.
  5. Press Enter.
  6. Wait for the pushed copy (same conversation, `send_by_yourself`, same text).

  Any failed check → `{ ok: false, error: 'layout_changed' | 'wrong_chat' | 'text_mismatch' }` before Enter (safe to retry). After Enter with no pushed copy within 15 s → `unknown` (never retried).
- [ ] One send at a time per shop. The owner's visible page is never touched.
- [ ] Captcha or verification shown → `verification_required` and a session change.
- [ ] Tests with a fake page.
- [ ] Commit per step.

### Task 4b: `sendText` and `canSend`

- [ ] `ShopeeConnector.sendText` uses the sender. Shopee shops may send (`canSend`). Kimcook still starts in Chạy thử.
- [ ] Contract test without `readOnly`.
- [ ] Commit.

### Task 5: Real check on Kimcook (buyer account only)

- [ ] Put Kimcook in Duyệt hết. In Hộp thư, reply to "cubewin" by hand: the buyer account receives it once, and ShopDesk marks it sent.
- [ ] Approve one Claude draft to "cubewin" from Cần duyệt or Telegram: received once.
- [ ] Put Kimcook back in Chạy thử afterwards.

### Task 6: Checks, docs, push

- [ ] `pnpm lint && pnpm typecheck && pnpm test`, then `pnpm e2e`. Update shopee.md, the roadmap and this plan. Push and update PR #16.
- [ ] The rollout (a week in Chạy thử → Duyệt hết → Tự động) is the owner's, run with the daily digest.

# Phase 0: Shopee Recon (Spike) Plan

> **For agentic workers:** This is a **throwaway spike**, not product code. No TDD. The deliverables are a document and sanitized fixtures. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Learn exactly how Shopee Seller Center (Vietnam) loads conversations, receives new messages, sends messages, and lists orders and products, so that the Phase 2 and 3 plans can be written against facts.

**Architecture:** A tiny standalone Electron script (`spikes/shopee-recon/`, never imported by the app) opens Seller Center in a persistent partition and attaches CDP (`webContents.debugger`). It logs every XHR/fetch response and WebSocket frame whose URL or payload looks like chat, order or product traffic to JSONL files under `spikes/shopee-recon/captures/`. **That folder is git-ignored** because it contains real data.

**Spec:** `docs/superpowers/specs/2026-12-05-shopdesk-design.md` §6.2, §4

## Global Constraints

- Use **only the test shop**, which is on the operator's personal Shopee account. Test messages are sent **from a second buyer account to the test shop**, never to or from real customers.
- **The human logs in and solves any CAPTCHA or OTP themselves** in the spike window. The agent never types, stores or asks for passwords. Credentials must never appear in the repo, in captures or in memory.
- Captures stay local and git-ignored. Only **sanitized** fixtures get committed: buyer names → `buyer_1`, IDs → stable fake IDs, phone numbers, addresses and avatars removed.
- Observe first. Active calls (step 5) are rate-limited to 1 request every 3 or more seconds, with fewer than 30 requests total.

## Review Focus

- Captures leaking into git: check `git status` before every commit.
- Payload fields that look like signatures or anti-bot tokens (`x-sap-*`, `x-csrftoken`, `af-ac-enc-*` style headers). Record which requests carry them, because that decides the send method.

---

### Task 1: Recon harness

**Files:**
- Create: `spikes/shopee-recon/main.js`
- Create: `spikes/shopee-recon/README.md`
- Modify: `.gitignore` (add `spikes/**/captures/`)

- [ ] **Step 1:** Write `main.js`. It opens a `BrowserWindow` with partition `persist:recon-shopee`, a Chrome user-agent (no `Electron` token) and `https://banhang.shopee.vn/`. It attaches `webContents.debugger` (`'1.3'`), enables `Network`, and appends one JSONL line per response and per WebSocket frame. Each line has: `ts`, `type` (`http` | `ws_recv` | `ws_send`), `url`, `method`, `status`, request headers (names only, plus values of `x-*` headers truncated to 12 characters), and the body (`Network.getResponseBody`, capped at 200 KB).
- [ ] **Step 2:** Run it with `npx electron spikes/shopee-recon/main.js`. Expected result: a window opens on the Seller Center login page and the captures file grows.
- [ ] **Step 3:** **The human** logs in to the test shop and handles verification.
- [ ] **Step 4:** Commit the harness (without captures): `git commit -m "spike: shopee recon harness"`.

### Task 2: Answer the recon questions

For each question, record the answer in `docs/platforms/shopee.md` with example URLs and payload shapes (sanitized). Save one sanitized sample per shape to `test/fixtures/shopee/<name>.json`.

- [ ] **Q1 Login state:** which URL or response proves logged-in vs logged-out vs verification-required? Where are the shop's own ID and name?
- [ ] **Q2 Chat page:** what's the URL of the full-page chat (webchat)? Does it work as a standalone page, so the worker view can be parked on it?
- [ ] **Q3 New message transport:** with the chat page open, send a message from the buyer account. Did it arrive over WebSocket, polling or push? Record the frame or response shape: conversation ID, message ID, sender, type, text and timestamp.
- [ ] **Q4 Conversation list and history:** which calls load the list and the older messages? What are the pagination parameters?
- [ ] **Q5 Message kinds:** send a text, an image, a product link and an order card from the buyer side. Record how each is represented. Also record what Shopee's auto-reply or chatbot message looks like, because it must map to `platform_bot`.
- [ ] **Q6 Human replies:** reply from the Shopee Seller mobile app. Does the echo arrive in the worker view? (This is needed so humans' replies are seen and double replies avoided.)
- [ ] **Q7 Sending:** send a reply from the chat UI and capture the request. Note: endpoint, body, and **which headers look signed or anti-bot**. Then try replaying the same body via `fetch` inside the page (once). Record whether it succeeds.
- [ ] **Q8 Orders:** which calls back the order list and order detail? Record the status values (map them to the spec's normalized statuses, including return, refund and cancel states).
- [ ] **Q9 Products:** which calls back the product list and a product's variants, price and stock?
- [ ] **Q10 Limits and rules:** verify the length limit, the consecutive-message limit and the reply window if they're visible. Record which banned-word or phone-number warnings Shopee shows.

### Task 3: Decision and wrap-up

- [ ] **Step 1:** In `docs/platforms/shopee.md`, write a **Decision** section:
  - the detection method (passive WebSocket/XHR)
  - the send method: in-page `fetch`, or UI automation (`Input.insertText` + clicking send), chosen against the spec's criteria (confirmable echo, low detection risk, survives reloads)
  - backfill calls
  - risks you noticed
- [ ] **Step 2:** Run `git status` and confirm that no captures or credentials are staged. Commit the docs and fixtures: `git commit -m "docs: shopee recon findings and fixtures"`.

# Shopee Seller Center (VN): recon notes

Phase 8 (`docs/superpowers/plans/2026-12-21-phase-8-shopee-recon.md`). These notes come from recordings of Kimcook's own logged-in ShopDesk views made by the dev-only recorder (`src/main/recon/`). They give **field names and meanings only**, never real values. Raw captures stay in the git-ignored `spikes/shopee-recon/captures/`.

Status: **in progress**. Q1, Q2 and the live-transport part of Q3 are answered. The rest needs the owner (buyer-account messages, orders, products).

## Hosts

- `banhang.shopee.vn`: Seller Center pages and most `api/…` calls.
- `seller.shopee.sg`, `*.shopee.com`, `report.chatbot.shopee.sg`: regional infrastructure Seller Center VN also calls (telemetry, router info, TSP init).
- `chatbot.shopee.vn`, `chatbot.seller.shopee.vn`: Shopee's own chatbot (config, templates, "is chat enabled").
- `seller-push-ws.shopee.vn`: the live-message WebSocket (see Q3).
- `deo.shopeemobile.com`: static translation bundles (`vi.colNNNN.json`).

Every `banhang.shopee.vn/api/…` call carries a `SPC_CDS` query parameter, a per-session UUID. Treat it as session data: never log it outside captures, and never put it in fixtures.

## Q1: Login state

- `GET /api/selleraccount/shop_info/`: `{ code, message, data: { shop_id, shop_region, name, … } }`. `code === 0` with `data.shop_id` means logged in, and gives the shop's own ID and name.
- `GET /api/selleraccount/user_info/`: `{ code, data: { user_id, user_name, … } }`, the seller account. It also carries `phone` and `portrait`; never store or log those.
- `GET /api/miscellaneous/window/user_check/`: `{ code, data: bool }`.
- Logged out: Shopee redirects to `accounts.shopee.vn/seller/login?next=…`. This was seen in the old Shopee shop named "test", which **is logged out**.
- Still open: the response shape when the session has expired but the page hasn't redirected yet, and what verification-required looks like.

## Q2: Chat page

- Seller Center's floating chat panel (bottom-right bubble) has a **Webchat** link that opens `https://banhang.shopee.vn/new-webchat/conversations` as a **pop-up window** (ShopDesk's pop-up policy opens it on the shop's own session).
- **Chat runs in a shared worker**: `https://banhang.shopee.vn/chateasy/worker.js?v=…` (type `shared_worker`), shared by the floating panel and Webchat. A page's own DevTools session cannot see its traffic. The recorder reaches it only through a browser-level DevTools connection, which is dev-only.
  - Consequence for Phase 9: a production connector can't rely on a DevTools port. It will need to read chat either through the page↔worker `MessagePort` messages, through the worker's HTTP API called from a page, or from the UI. This is decided once Q3/Q4 show the message shapes.

## Q3: Live messages (transport)

- The shared worker opens `wss://seller-push-ws.shopee.vn/socket.io/?region=vn&_v=new&EIO=3&transport=websocket`: **socket.io, Engine.IO v3**.
  - `0{sid, upgrades, pingInterval, pingTimeout}` → `40` (connected) → the client emits `420["<5-char event>"]`, the server acks `430["<small JSON>"]`; then `2`/`3` ping/pong.
  - No auth token is visible in the frames, so the socket is authorized by the session cookies on the handshake.
- Still open: the frame for a new buyer message (needs a message from our buyer account), and the frame for a message sent from elsewhere (Q6).

## Q4–Q10

Not recorded yet.

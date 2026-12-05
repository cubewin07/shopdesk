# ShopDesk

All your Shopee, TikTok Shop and Lazada shops in one desktop app, with a unified customer inbox and Claude answering buyers. Routine questions get instant replies; refunds, complaints and anything risky go to the owner's phone for approval.

**Status:** Phases 1–4 are done: shops, the unified inbox with safe replies, browser essentials, orders and products, and Claude on duty over MCP with approvals, handbooks and an activity log. Real platforms come later (see the roadmap); for now everything runs against a built-in **fake shop** (🧪 Thử nghiệm).

## Run it (macOS)

```bash
pnpm install
node node_modules/electron/install.js   # only if Electron's binary wasn't downloaded
pnpm rebuild:native                     # build better-sqlite3 for Electron
pnpm start
```

## Add a shop

1. Click **+ Thêm shop** at the bottom of the left rail.
2. Pick the platform (**Sàn**) and a name (**Tên shop**). A proxy is optional.
3. The shop's seller site opens inside the app. Log in yourself. ShopDesk never asks for or stores passwords.
4. Manage shops (Claude mode, remove) under **Cài đặt**.

Pick **🧪 Thử nghiệm** to try the app without any real account.

## Use a shop like a browser

Clicking a shop opens its real Seller Center. Everything you can do there in Chrome works here too.

- **Toolbar:** ← → back and forward, ⟳ reload (✕ stops loading), ⌂ the shop's Seller Center home, and an address bar (type an address and press Enter).
- **Keyboard:** ⌘[ and ⌘] go back and forward, ⌘R reloads the shop page, ⌘P prints the page (for example a shipping label), and ⌘C/⌘V copy and paste.
- **Pop-ups and "open in new tab" links** open in their own window, logged in as the same shop. The window title starts with the shop name. Removing a shop closes its windows.
- **Downloads** (order exports, labels) go straight to your **Downloads** folder. A second file with the same name is saved as `name (1).ext`, so nothing is overwritten. A notice above **+ Thêm shop** has a **Mở thư mục** button.
- PDF labels open in the built-in viewer, where ⌘P prints them.
- Links to other apps (email, Zalo app links) are blocked on purpose: a website should not be able to launch programs on this Mac.

## Run Claude on duty

ShopDesk runs a local MCP server (only reachable from this Mac) that Claude Code connects to.

1. Open **Cài đặt → Kết nối Claude (MCP)**, click **Sao chép**, and run the copied `claude mcp add …` command once in Terminal. The command contains a secret key; **Đổi mã** replaces it, and Claude Code must then be added again with the new command.
2. In Claude Code, type `/mcp__shopdesk__on_duty`. Claude reads each shop's handbook and then waits for buyers.
3. Each shop has a **Chế độ Claude** in Settings:
   - **Tự động:** routine questions are answered automatically.
   - **Chỉ soạn nháp** (the default for new shops): every reply waits in **Cần duyệt**.
   - **Tắt:** Claude leaves the shop alone.
4. Returns, refunds, complaints, discounts, cancellations, risky orders and anything Claude is unsure about go to **Cần duyệt**. The buyer first gets a short "please wait" message. For each item you can choose:
   - **Gửi:** send Claude's draft.
   - **Sửa và gửi:** send your own text.
   - **Bảo Claude:** tell Claude how to answer.
   - **Bỏ qua:** no reply.

   Nothing is ever sent on its own after a timeout; unanswered items expire after 12 hours.
5. **Sổ tay** holds the handbooks Claude follows. There is one shared handbook, one per platform and one per shop: tone, products, size charts, shipping and return policies, and the "please wait" message. Claude's suggested additions appear under the editor for you to accept or skip.
6. **⏸ Tạm dừng Claude** (top right) stops all of Claude's sends at once. **Nhật ký** shows everything Claude, the operator and the app did.

A long duty session grows Claude's context; restart it once a day.

## Test

```bash
pnpm lint && pnpm typecheck
pnpm test          # unit tests (run under Electron's Node)
pnpm e2e           # packages the app, then Playwright drives it with a fake shop
```

## Docs

- Design: [`docs/superpowers/specs/2026-12-05-shopdesk-design.md`](docs/superpowers/specs/2026-12-05-shopdesk-design.md)
- Roadmap: [`docs/superpowers/plans/2026-12-05-roadmap.md`](docs/superpowers/plans/2026-12-05-roadmap.md)
- Agent instructions: [`AGENTS.md`](AGENTS.md)

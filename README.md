# ShopDesk

All your Shopee, TikTok Shop and Lazada shops in one desktop app, with a unified customer inbox and Claude answering buyers. Routine questions get instant replies; refunds, complaints and anything risky go to the owner's phone for approval.

**Status:** Phases 1–5 are done: shops, the unified inbox with safe replies, browser essentials, orders and products, Claude on duty over MCP with approvals, handbooks and an activity log, and the owner's phone through Telegram. Real platforms come later (see the roadmap); for now everything runs against a built-in **fake shop** (🧪 Thử nghiệm).

## Install it (macOS)

For the real shops. Each Mac builds its own copy from GitHub's `main`, so it needs git (`xcode-select --install`), Node and pnpm.

```bash
pnpm app:install
```

This puts **ShopDesk** in Applications and opens it like any other app. Run it again to update, or use **Cài đặt → Cập nhật** inside ShopDesk. The first install, and any update, may ask for the Keychain: press **Always Allow**, or ShopDesk can't read its saved keys and shop logins. Its window appears once you have answered.

- The source it builds from is in `~/.shopdesk/source`, and the version before the last update in `~/.shopdesk/previous`.
- Both ways of updating first copy the database to `backups` in the data folder (`~/Library/Application Support/ShopDesk`) and keep the newest three. If that fails, nothing is updated.
- Logins and data stay on each Mac. Let Claude answer the real shops on **one Mac only**: two copies don't know about each other.
- Don't send the app to another Mac; build it there. macOS blocks a copied one.
- **Góp ý** (bottom of the left rail) posts a bug, a change or a feature request as a **public** issue on this repo. Each Mac needs `gh` once: `brew install gh`, then `gh auth login` with an account that can push here (other accounts can post, but GitHub drops the label).

## Develop (macOS)

`pnpm start` runs the code in this folder on separate data (`~/Library/Application Support/ShopDesk Dev`). Use fake shops there; it never opens the installed app's data.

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
4. Returns, refunds, complaints, discounts, cancellations, risky orders and anything Claude is unsure about go to **Cần duyệt**. Nothing goes to the buyer straight away. If nobody answers within the wait time (**Cài đặt → Duyệt tin**: 5, 10, 15 or 30 minutes, or **Không gửi**; default 10), the buyer gets the short "please wait" message from the Sổ tay. Answer in time and the buyer gets only the answer. Each card shows the countdown, the buyer's orders and why it is waiting. For each item you can choose:
   - **Gửi:** send Claude's draft.
   - **Sửa và gửi:** send your own text.
   - **Bảo Claude:** tell Claude how to answer.
   - **Bỏ qua:** no reply.

   Apart from that one "please wait" message, nothing is ever sent on its own after a timeout; unanswered items expire after 12 hours.
5. **Lịch sử trả lời** lists every answer Claude got to a buyer, and how: **Tự động**, **Bố duyệt**, **Bố sửa** or **Theo lời bố**. Click a row to open the chat. If an answer was wrong, **Chưa đúng** lets you type the right one; it becomes a Sổ tay suggestion so Claude answers correctly next time. Nothing is sent to the buyer from this page.
6. **Sổ tay** holds the handbooks Claude follows. There is one shared handbook, one per platform and one per shop: tone, products, size charts, shipping and return policies, and the "please wait" message. Claude's suggested additions appear under the editor for you to accept or skip.
7. **⏸ Tạm dừng Claude** (top right) stops all of Claude's sends at once. **Nhật ký** shows everything Claude, the operator and the app did.

A long duty session grows Claude's context; restart it once a day.

## Owner's phone (Telegram)

Everything waiting in **Cần duyệt** also goes to the owner's Telegram, so he can answer from his phone.

1. **Create a bot.** On Telegram, open **@BotFather**, send `/newbot` and pick a name. BotFather replies with a bot token (`123456789:AA…`).
2. **Give ShopDesk the token.** Open **Cài đặt → Telegram**, paste the token and click **Lưu**. ShopDesk keeps it encrypted on this Mac and never shows it again. **Xóa mã bot** removes it.
3. **Pair the owner's phone.** Click **Tạo mã ghép nối**. On the owner's phone, open the bot and send `/start <code>` (valid for 10 minutes). Only paired private chats can see shop data or act; group chats are ignored.
4. **Use it.** **Gửi tin thử** checks that messages arrive.
   - Each escalation arrives as a card: shop, buyer, the buyer's messages, linked orders, the reason and Claude's draft.
   - The buttons are **✅ Gửi · ✏️ Sửa · 🤖 Bảo Claude · ❌ Bỏ qua**. **Sửa** and **Bảo Claude** ask him to type a reply. Text with a phone number, link or banned word is refused with the reason, and the bot waits for a new version.
   - After he answers with his own text, **📌 Ghi nhớ** turns it into a handbook suggestion for you to accept in **Sổ tay**.
   - Whoever acts first wins: the app and the phone stay in sync.
5. **Reminders and alerts.**
   - A reminder after 30 minutes without an answer.
   - Alerts when a shop needs login or verification, has a connection error, or a message fails to send.
   - An alert when Claude has stopped working for over 10 minutes.
   - Alerts when the Mac is about to sleep or has its network back.
6. **Commands:**
   - `/status`: shops, counts, and whether Claude is paused and on duty
   - `/pending`: send the cards again
   - `/pause` and `/resume`
   - `/cancel`

`SHOPDESK_TELEGRAM_API_ROOT` exists only so the tests can use a fake Telegram server; leave it unset.

## Autopilot: Claude without a window

ShopDesk can call Claude itself through the Claude API, so no Claude Code or Claude Desktop window has to stay open. Each message the autopilot handles costs a little API money.

1. **Get an API key** at platform.claude.com → API keys.
2. **Give ShopDesk the key.** Open **Cài đặt → Claude tự động**, paste the key and click **Lưu**.
   - ShopDesk checks the key, keeps it encrypted on this Mac and never shows it again.
   - **Xóa khóa API** removes it.
3. **Choose who answers each shop.** Under **Ai trực shop nào**, pick **Tự động** or **Claude Code (MCP)** for each shop. A shop is answered by one or the other, never both: the MCP session no longer sees autopilot shops.
4. **Switch it on** with **Bật Claude tự động**.

How it works:
- **Safety.** The autopilot reads the shop's handbook, the conversation and the buyer's orders, and may look up products and orders of that shop only. It then decides to reply, escalate or leave the conversation. Its replies go through the same safety pipeline as every other reply. Anything sensitive or uncertain goes to **Cần duyệt** and the owner's phone, as before.
- **Problems.** If the key is rejected, Claude can't be reached, or the daily limit is hit (300 runs by default), nothing is sent, the autopilot says so in Settings and Telegram, and buyers wait for a person.
- **Cost.** **Hôm nay** shows today's runs and an approximate cost.
- **Model.**
  - The default is Claude Opus 5.6. Anthropic keeps its requests for 30 days, so it doesn't work for an organization with zero data retention.
  - Sonnet 5.6 and Haiku 5.5 are cheaper. Switch only after comparing them on the eval set:

    ```bash
    ant auth login   # or set ANTHROPIC_API_KEY
    SHOPDESK_EVAL=1 pnpm eval:autopilot                                    # Opus 5.6
    SHOPDESK_EVAL=1 SHOPDESK_EVAL_MODEL=claude-haiku-5-5 pnpm eval:autopilot
    ```

  - The eval runs the demo conversations in `eval/autopilot/cases/` through the real API. **It costs money** (a few cents per run). It prints the pass rate and cost, and saves results to `eval/autopilot/results/` (not committed).

`SHOPDESK_ANTHROPIC_BASE_URL` exists only so the tests can use a fake Claude API; leave it unset.

## Shopee and TikTok through ShopManager (AutoShopee)

ShopDesk can use AutoShopee **Shop Manager** as its engine for Shopee and TikTok. Chats, orders, products and sends all go through Shop Manager's local MCP server. Sapo is then used **only to notice new buyer messages**. Lazada and Zalo aren't covered.

1. **Keep Shop Manager open and logged in.** Its MCP server listens on `127.0.0.1:23090`.
2. **The access key.** On first start, ShopDesk copies the ShopManager key from Claude Code's settings (`~/.claude.json`, server `shopmanager`) into its own encrypted store. The key is never shown or logged.
3. **Shops.** Each connected Shopee and TikTok shop in Shop Manager becomes a ShopDesk shop in **Chỉ soạn nháp** mode. Its workspace opens the platform's seller page; the login there is ShopDesk's own, separate from Shop Manager's.
4. **Detection.**
   - With the Sapo extension installed and the Sapo inbox tab open, each new buyer message reaches ShopDesk at once. ShopDesk waits 20 s in case the buyer is still typing, then reads the conversation from Shop Manager.
   - Shop Manager is also polled every 90 s as a backup.
   - When Shop Manager hasn't synced a conversation yet (common for TikTok today), ShopDesk tries again after 2 and 5 minutes, then warns the owner on Telegram.
5. **Dry run is on.** Approved replies are written to the activity log (`shopmanager.dry_run_send`) and are **not sent**. To send for real, create `shopmanager.local.json` in the app's data folder with `{ "dryRun": false }`. Optional keys:
   - `pollMs`: 30000 to 3600000
   - `allowShops`: Shop Manager shop ids
   - `enabled: false`: turns the engine off

## Chat autopilot in a terminal (no ShopDesk app)

`scripts/sapo-claude.sh` runs the chat autopilot as a plain process in Terminal, for while ShopDesk itself is still being tested. It needs AutoShopee **Shop Manager** open and logged in. Ctrl+C stops it.

1. **Log Claude Code in once.** In Terminal, run `claude` and type `/login`. The runner calls `claude -p` with this login.
2. **Point the Sapo extension at it.** Run `scripts/sapo-claude.sh --setup`, paste the **Địa chỉ** and **Mã kết nối** it prints into the ShopDesk Sapo extension's **Tùy chọn**, then reload the Sapo inbox tab. It uses port 47830, so it doesn't clash with the ShopDesk app.
3. **Run it:** `scripts/sapo-claude.sh`.

How it works:
- **Detection.** The Sapo extension reports each new buyer message on Shopee and TikTok. After 20 s, the runner finds the chat in Shop Manager. Shop Manager is also checked every 90 s, in case Sapo misses a message. Chats that were already waiting at start are left alone.
- **Claude.** Only when the buyer is really still waiting, the runner starts `claude -p` (default model Haiku 5.5, `--model` to change). Claude gets the handbooks in `config/handbooks/` and Shop Manager's **read** tools only: messages, orders and products of that shop. It answers with one decision: reply, escalate or skip. Each buyer message gets at most one Claude run.
- **Safety.** ShopDesk's sensitivity gate and content guard check every reply. They can only turn a reply into an escalation.
- **Sending.** By default nothing is sent to buyers: replies arrive on Telegram as **NHÁP**. With `--send`, routine replies are sent through Shop Manager, and Telegram only gets 🔔 **CẦN ANH XỬ LÝ** for chats that are sensitive or that Claude couldn't decide: who, what the buyer wrote, why, and a suggested reply. Before sending, Shop Manager re-reads the chat, and the reply is dropped if the shop already answered or the buyer wrote again.
- **Telegram** goes through ShopDesk's own bot. `scripts/shopdesk-telegram-send.cjs` runs under ShopDesk's Electron to unlock the bot key from ShopDesk's store, so the key is never copied out. The ShopDesk app doesn't need to be open.
- **When AutoShopee changes its key.** The runner sends one Telegram message and opens a window on this Mac. Copy the key (or the whole `claude mcp add …` command) in Shop Manager → Menu chức năng → AI → MCP Server, then click **Đã copy**. The runner tests the key, saves it to `~/.claude.json`, empties the clipboard and carries on, without a restart. **Để sau** asks again in 30 minutes. To do it yourself at any time: `scripts/sapo-claude.sh --key`. The key is never logged or sent to Telegram.
- **When getting the new key doesn't work** (the key is refused 3 times, can't be saved, is saved but still refused, or the window keeps closing), a Claude Opus session looks for the fault, at most once a day and up to $5. It works in a separate copy of the code with no shop tools, no network, no access to key files and no push. Its report goes to Telegram and the runner pushes its fix to GitHub as its own branch `autofix/key-…` to review (only if it stays inside `src/` and has no key in it). It is never merged or deployed by itself.
- **TikTok chats AutoShopee doesn't have.** AutoShopee seems to sync only closed TikTok chats. When Sapo sees a buyer message that AutoShopee still lacks after about a minute, the owner gets a Telegram message naming the shop and time, and answers in TikTok. One per chat, again if the buyer writes 2 hours later or after the shop has answered.
- **Log.** Shown in the terminal and kept in `~/.config/shopdesk-sapo-claude/run.log`. It has no buyer text.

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

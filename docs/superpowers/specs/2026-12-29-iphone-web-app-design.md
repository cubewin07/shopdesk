# ShopDesk on the owner's iPhone: Design

- **Date:** 2026-12-29
- **Status:** Approved by the user on 2026-12-29. Step A is built; its checks on a real shop are open. Steps B to F are not built. Brought up to date with `main` at `ceb498d`.
- **Extends:** `2026-12-05-shopdesk-design.md` ("the main spec"). The changes it needs there are in §10.

The owner gets a ShopDesk icon on his iPhone. It opens on what needs him, lets him answer any chat ShopDesk can send to, and shows the day's figures. **It replaces the Telegram bot.** It is a web app served by ShopDesk on the Mac, not an App Store app.

## 1. Decisions

| Decision | By |
|---|---|
| The phone app is a **Home Screen web app**, not a native app | User, 2026-12-29 |
| It is a smaller app than the Mac's: overview, chats, and helping Claude answer | User, 2026-12-29 |
| Claude and the owner must never both answer the same question | User, 2026-12-29 |
| **The app replaces Telegram**, for a cleaner design and more room to customise. Telegram is removed once the app does everything it did (§6) | User, 2026-12-29 |
| The host is a Mac Studio that stays on and online | User, 2026-12-29 |
| The owner's iPhone runs the latest iOS, so older versions are not supported | User, 2026-12-29 |
| After the owner answers a chat, Claude may take that buyer's next question | User, 2026-12-29 |
| The Mac is the backend. No cloud server | Builder, approved 2026-12-29 |
| Everything marked *(pick)* below | Builder, open to change |

**Why the Mac is the backend.** The shop logins live in ShopDesk's own sessions, and Shopee replies are sent by typing into Seller Center on the Mac. A cloud server would still need the Mac, and buyers' messages would then sit on someone else's machine, which the main spec forbids (§3 anti-goals).

## 2. Scope

**In**
1. **Cần bố** (home): drafts to approve, then buyers waiting longest.
2. **Tin nhắn:** every shop's chats in one list, with the Mac's picker for one platform or shop; read and reply.
3. **Tổng quan:** revenue, orders and waiting buyers, per shop and in total.
4. **Notifications:** everything Telegram tells him today, plus buyers who wait too long.
5. **Tạm dừng Claude**, "Bảo Claude", "Ghi nhớ".
6. **Tùy chỉnh:** what this phone is told about, and when.

**Out:** the Mac app's settings, handbook editing, adding shops, moving a shop between stages, shipping and printing, Seller Center pages, the ratings page (Đánh giá) *(pick)*, more than a few people, Android testing.

**What the phone cannot fix**
- It knows only what the Mac knows. TikTok is readable only through ShopManager, and Lazada is web-only.
- Revenue is only as complete as the orders ShopDesk has read. It now reads Shopee's orders itself (not yet checked on a real shop), at most 80 from a long tab. The phone shows the same notes as the Mac when a shop's orders are incomplete or out of date, and a shop with only order counts says so.
- A shop that needs a login or a verification still needs someone at the Mac.

## 3. One answer per question

This is needed with or without a phone, and it is built first. Checked on 2026-12-29 against `a3ff807` with the real stores and outbox:

| Case | Today |
|---|---|
| Owner replied; Claude, still thinking, replies later (Tự động) | Dropped as `stale`. Correct |
| Same, in Duyệt hết | A draft is opened for a chat already answered |
| Claude's reply waits in the queue; owner sends one | **Buyer gets both** |
| Claude's reply waits in the queue; owner answers on Shopee itself | **Claude's still goes out** |
| Draft is pending; owner answers from the inbox; Gửi is tapped on the draft | **Buyer gets both** |

Causes: the owner's send doesn't look at Claude's queued replies, delivery re-checks only for new *buyer* messages, the sensitivity gate runs before the freshness check, and a direct reply doesn't close the draft.

### Rules

**What counts as an answer: a reply from a person at the shop**, sent from ShopDesk or on the platform. Claude's own messages never count here, the holding message included; the existing freshness check covers those.

Platforms label every shop message as a human's, ours too, sometimes before the send is marked done. So the label is never trusted, and each shop message is matched to our outbox:
- **By platform ID.** If that fails, by exact text, because ShopManager returns a made-up ID for every send. One outbox row explains one message at most, so a person who repeats yesterday's sentence still counts.
- **Matched to one of Claude's rows:** Claude's.
- **Matched to a person's row:** it answers what they had seen when they sent it. A buyer message that crossed it is still open.
- **No match:** a person typed it on the platform. Messages the platform marks as its bot's (`platform_bot`) never count.

**The shop's automatic greeting is not marked.** Shopee and TikTok deliver it as a person's (checked on 2026-12-30 in the stored chats: 125 of 127 greetings came within 3 seconds of the buyer's message, in the same words for every buyer). So a message is stored as `platform_bot` when it comes within 3 seconds of the buyer's and another buyer of the shop got the same words that fast, or when it is a card of an unknown kind that fast. The first buyer to get a new greeting is missed: there is nothing to compare it with yet.

**R1. The owner's reply wins.** When a reply from the owner or operator passes the guard and freshness checks, Claude's replies still `queued` for that chat become `superseded`, in the same transaction that queues the owner's. They don't count towards the consecutive-message limit. If the owner's reply is refused, Claude's stay as they were.

**R2. Checked again at the last moment.** Just before delivery, and before each retry, a reply from Claude is `superseded` if a person has replied since the message it answers.

**R3. Already leaving.** A reply in `sending` can't be recalled. The owner's send then returns `claude_sending` with Claude's text and queues nothing. His text stays in the box, he sees Claude's message arrive, and he presses Gửi again if he still wants to. Approving a draft skips this rule, because there only the holding message can be on its way.

**R4. A late Claude does nothing.** `sendReply` and `escalate` first check whether a person has already answered, or a person's reply is on its way. If so they return `stale`: no draft, no holding message. This can only drop a message, never send one. After "Bảo Claude", only replies sent since that instruction count, and one of those also cancels the instruction.

**R5. Answering closes the draft.** When a person answers a chat directly, in ShopDesk or on the platform, its pending draft is resolved as `answered`. A later Gửi on it is refused like any settled draft.

**R6. Typing holds the chat.** Typing in the reply box, on the phone or in the Mac app, holds that chat for **2 minutes** *(pick)*, renewed as he types.
- During a hold Claude can't send or open a draft there (`held`), and no holding message goes out.
- Starting a hold supersedes Claude's queued replies, so a held chat never blocks the shop's queue. Pressing Gửi while Claude is mid-send (R3) also starts one, so the rest of Claude's reply stops there.
- The hold ends when the owner sends, clears the text or settles the chat's draft, or 2 minutes after his last keystroke. If the buyer still has no answer, the chat is announced to Claude again. If the hold stopped Claude's reply after its first line had left and nobody wrote after all, the chat looks answered, so the rest becomes a draft for the owner.
- Only typing renews it. Text left in the box doesn't, or a half-written reply on a Mac that never sleeps would silence Claude for that buyer for good.
- Holds live in memory. A restart drops them, and the next keystroke restores them.

**R7. One tap, one message.** Every send from the phone carries a `requestId`. The Mac stores it with the reply, and the same ID again returns the first result. The phone never queues replies while offline, because the chat may have moved on: it keeps the text and says it wasn't sent.

**If the owner's own reply then fails,** the chat needs a reply again, he is told, and Claude may answer once no hold is left. Nothing superseded is ever revived.

**Remaining gap.** When the owner answers on Shopee itself, ShopDesk learns of it only when Shopee pushes the copy. A reply from Claude leaving in those seconds can't be stopped. Two things must be tested with our own buyer account before this reaches real shops: whether replies from the *Seller phone app* are pushed at all (`docs/platforms/shopee.md`, Q6), and whether a shop's automatic greeting and Shopee's Chat AI assistant arrive marked as the bot's. Unmarked, they would look like a person's answer and silence Claude for that buyer.

### Data
- `outbox`: new status `superseded` and new origin `owner_phone`. `escalations`: new status `answered`. Both tables have `CHECK` lists, so one migration in step A rebuilds them. R7's unique `client_request_id` column comes with step D.
- `superseded` is not a failure: no "Chưa gửi được" in the thread, no Telegram alert, no `delivery_failed` for Claude, and not "failed" in Lịch sử trả lời.
- The audit log records what was superseded and by whom.

## 4. How it fits together

```
 iPhone (Home Screen web app)                       Mac at the shop
┌───────────────────────────┐   private link    ┌──────────────────────────────────┐
│ React UI, Vietnamese      │  HTTPS, only the  │ Tailscale Serve                  │
│ service worker            │◄─ owner's devices─►│   └► 127.0.0.1  phone server    │
└───────────▲───────────────┘                   │        └► the same core as the   │
            │ notification                      │           Mac app and Telegram   │
     Apple's push service ◄── outgoing only ────│              └► outbox ► shops   │
                                                └──────────────────────────────────┘
```

| Part | Place | Job |
|---|---|---|
| Phone server | `src/phone-server/` | HTTP routes, live events, pairing check, push sending. No Electron imports, like `src/mcp/` |
| Host | `src/main/phone-host.ts` | Start, stop, port, keys, wiring |
| Owner alerts | `src/core/owner-alerts/` | Decides what the owner is told and when: throttling, reminders, the duty watchdog, open problems. Taken out of `TelegramNotifier`, so Telegram and the phone say the same during the switch |
| Phone UI | `src/phone/` | A second renderer entry in `forge.config.mts`, so it ships inside the app |
| Shared | `src/shared/` | `zod` shapes for every request and answer |

**Reused as is:** `nextUp()`, the overview report, Vietnamese labels, colours and fonts, message display, and `PairingCodes` (moved out of `src/telegram/`). Layouts are new, because the Mac's three-pane inbox doesn't fit a phone.

**Every reply goes through the existing pipeline** (`ReplyService.answer` for his own replies, `ReplyService.act` for drafts). The phone server never touches a connector.

### Reaching the Mac *(pick: Tailscale)*
- The phone server listens on `127.0.0.1` only. Tailscale Serve puts HTTPS in front of it, reachable only by the owner's own devices.
- Traffic is encrypted between phone and Mac. A Cloudflare Tunnel would be simpler for him, with no VPN app, but Cloudflare could read buyers' messages, so it is ruled out.
- On the iPhone, Tailscale's VPN On Demand can connect by itself when a `.ts.net` address is opened.
- **Cost:** Tailscale's free plan is for non-commercial use. A shop likely needs the paid plan, listed at $8 per user per month in December 2026. The user checks this before signing up.

### Requests

| Request | Purpose |
|---|---|
| `POST /api/pair` | Trade the one-time code for this phone's access |
| `GET /api/home` | Cần bố list, open problems, counts, shop health, whether Claude is on duty or paused |
| `GET /api/overview?period=` | The Mac's overview report |
| `GET /api/conversations`, `GET /api/conversations/:id` | List; thread with orders, draft, unsent replies and the shop's stage |
| `POST /api/conversations/:id/replies` | `requestId`, `text`, `basedOnMessageId` |
| `PUT` / `DELETE /api/conversations/:id/hold` | Renew or end a hold |
| `POST /api/escalations/:id` | `requestId`; send, edit, instruct or ignore |
| `POST /api/escalations/:id/remember` | "Ghi nhớ", as on Telegram: a handbook proposal, never applied by itself |
| `POST /api/claude/pause` | Pause or resume |
| `PUT` / `DELETE /api/push` | Turn notifications on or off for this phone |
| `GET` / `PUT /api/preferences` | This phone's Tùy chỉnh |
| `GET /api/events` | Live updates: IDs only, the phone then re-reads |

iOS suspends the app in the background, so on every return to the front it reconnects and re-reads instead of trusting missed events.

## 5. Screens

```
┌ Cần bố ─────────────┐ ┌ Chat ────────────────┐ ┌ Tổng quan ──────────┐
│ ● Mac đang chạy  ⏸  │ │ ‹ Khách Hà · Shopee  │ │ (Hôm nay) Hôm qua 7… │
│                     │ │ khách: Chảo 28 còn…  │ │ 18.420.000 ₫  +15%   │
│ Claude soạn sẵn   2 │ │ 🤖 Dạ còn ạ          │ │ 42 đơn · 18 chờ gửi  │
│ ┌─────────────────┐ │ │ khách: Bị móp, đổi…  │ │                      │
│ │ Khách Hà · 12 ph│ │ │ ┌ Claude soạn ─────┐ │ │ S1   9.200.000  21   │
│ │ "Bị móp, đổi…"  │ │ │ │ Dạ anh/chị gửi…  │ │ │ S2   Chỉ có số đơn 8 │
│ │ [Gửi] [Sửa] [⋯] │ │ │ │ [Gửi] [Sửa] [⋯]  │ │ │ LZ1  Chưa đọc được   │
│ └─────────────────┘ │ │ └──────────────────┘ │ │                      │
│ Khách chờ lâu     3 │ │ Claude đang nhường bố│ │ Sắp hết hàng       3 │
├─────────────────────┤ │ [ Nhập trả lời…   ➤ ]│ ├──────────────────────┤
│ Cần bố  Tin  T.quan │ └──────────────────────┘ │ Cần bố  Tin  T.quan  │
└─────────────────────┘                          └──────────────────────┘
```

- **Opens on Cần bố**, not on Tổng quan, because that is what he can act on *(pick)*.
- **Open problems** sit at the top of Cần bố: a shop that needs a login, a reply that failed, Claude not on duty. Each goes away when it is solved. Telegram kept old alerts to scroll through; a notification swiped away is gone, so the app has to hold them.
- **⋯** holds Bảo Claude and Bỏ qua.
- **Replies show their real state:** Đang gửi, Đã gửi, or Chưa gửi được with the cause and Thử lại. "Đã gửi" appears only once the platform confirmed it.
- **Chạy thử shops** say above the reply box that nothing reaches the buyer, because the outbox only records replies there, his own included.
- **Figures ShopDesk doesn't have** say so. They are never shown as 0.
- **Mac unreachable:** the last figures and Cần bố list stay, greyed, with "Không nối được với máy ở shop, số liệu lúc 14:32". Replying is off.
- **Look:** the enamelware look from the Mac app. Text at least 16 px, touch targets at least 44 px, and it follows the iPhone's text size.

## 6. Notifications, and replacing Telegram

**Changed 2027-01-02:** what is told right away, what waits for a summary, grouping and quiet hours are now decided in `2027-01-02-owner-alerts-design.md`, which wins where this section differs. The list is built and the Mac app uses it; the phone becomes one more outlet of it.

Everything Telegram does today, and where it goes. Telegram is not removed until every row works.

| Telegram today | In the app |
|---|---|
| Draft card with Gửi, Sửa, Bảo Claude, Bỏ qua, Ghi nhớ | Notification, then the same actions in Cần bố and in the chat |
| Card updates when the draft is settled elsewhere | Cần bố updates live |
| Reminder after 30 minutes | Notification, once |
| Shop needs a login or verification; connection error | Notification, and an open problem |
| A reply failed, with the cause; "chưa chắc đã gửi" | Notification, open problem, and the state in the chat |
| Claude stopped being on duty; Claude is back | Notification, and an open problem until it is back |
| Autopilot stopped, unreachable, over its daily limit, or refused | Notification, and an open problem |
| The Mac is about to sleep; the network is back | Notification |
| 21:30 summary | "Tổng kết hôm nay" notification that opens the summary in Tổng quan. The digests are Telegram HTML now and become data |
| `/status`, `/pending`, `/pause`, `/resume` | Cần bố, which also shows who is on duty per shop, and the pause button |
| ShopManager alerts | Same, until phase 12 removes ShopManager |
| Several paired chats | Several paired phones, for example the owner's and the builder's |

**New, which Telegram never had:** a buyer has waited 15 minutes with no draft and nobody typing, in every shop, Tắt included.

**What a notification says.** The shop and the reason, without the buyer's words: "Bếp Xinh: có nháp cần duyệt". One per chat, where a newer one replaces the older. The icon badge is the number of drafts.

**Tùy chỉnh, saved per phone:**

| Setting | Default *(pick)* |
|---|---|
| Which kinds of notification | All on |
| Which shops | All |
| Buyer waiting | 15 minutes (5, 15, 30, or never) |
| Quiet hours | 22:00 to 07:00, as on the Mac. During them nothing is pushed, but everything is still in Cần bố |
| Show the buyer's words on the lock screen | Off |

**How they are sent.** The Mac sends them to Apple's push service itself, with no Apple Developer account and no public address. iOS allows this only for an app **added to the Home Screen**, after a tap on "Bật thông báo", and every push must show a notification. We use Apple's declarative format (iOS 18.4 or later) only. It carries the page to open, which should avoid a reported WebKit bug where tapping a notification fails when the app was fully closed. Checked on his iPhone in step C.

**What gets worse without Telegram**
- Telegram needs no VPN. If Tailscale is off, he still gets notifications but can't open the app. It then says to turn Tailscale on.
- ShopDesk is then the only way he hears about anything, so step E keeps both for a week first.
- A Mac that is off can't report it. That was true of Telegram too. The later fix is a small outside service that notices when the Mac stops checking in.

**What gets better:** buyers' messages no longer pass through Telegram's servers.

## 7. Security

- **Pairing:** Mac → Cài đặt → Điện thoại shows a one-time code (10 minutes, 5 tries, as Telegram has now). It is typed into the installed app, not into Safari, because the two may not share storage.
- Each phone gets its own random token in an `HttpOnly`, `Secure`, `SameSite=Strict` cookie. The database keeps only its hash. Settings lists the phones, each with **Gỡ**, which takes effect at once.
- The network is not trusted alone: every request needs the token, even from inside the private link.
- Requests that change something need the app's own `Origin`. Unknown `Host` values are refused.
- Strict content policy with no outside scripts. Buyer text is shown as text, never as HTML.
- A push address from the phone is accepted only on Apple's push host, so the Mac can't be told to call anywhere else.
- The push signing key goes in `SecretStore`.
- The phone keeps only the last figures and Cần bố list, and forgets both when it is unpaired.
- Actions from the phone are audited as `owner`, with the phone's name.
- The phone can do only what the owner can already do from Telegram or the inbox. It can't change a shop's stage.

## 8. Build order

| Step | What | Done when |
|---|---|---|
| **A. One answer per question** | §3 on the Mac, including the hold in the Mac's reply box | The five cases in §3 have tests and the buyer gets one answer in each; `pnpm e2e` passes |
| **B. Read-only phone** | Phone server, pairing, Tailscale setup guide, the three screens without replying | On the owner's iPhone over mobile data, the figures and chats match the Mac's |
| **C. Notifications** | Owner alerts moved into core, every row of §6, Tùy chỉnh | Each alert of a fake shop reaches the locked iPhone, and tapping it opens the right page |
| **D. Answering** | Replies, drafts, Bảo Claude, pause, Ghi nhớ | On fake shops, then with our own buyer account: no double reply, including on a bad connection |
| **E. Telegram out** | A week with both on. Then Telegram is switched off, then deleted | The owner handled that week from the app without needing Telegram |
| **F. Photos** | Buyers' photos on the phone and the Mac, instead of a "photo" label | Recon first: the shape of Shopee's image messages hasn't been recorded |

A is worth shipping alone. Each step gets its own plan before any code.

**Step E deletes:** `src/telegram/`, its host, wiring, IPC, settings card and e2e test, the `grammy` package, the stored bot token and the two `telegram_*` tables.
**Step E keeps:** `telegram` in `config/policy/banned-words.yaml`, because buyers must still never be sent there, and old outbox rows with origin `owner_telegram`. `src/standalone/` and the `scripts/shopdesk-telegram-*` files have their own Telegram code and leave with ShopManager in phase 12.

**On the Mac Studio, once:** never sleep, start up again after a power cut, and log in by itself. With FileVault on, it waits for a password after a power cut and ShopDesk stays off until someone types it.

## 9. Testing

- **Core:** §3 as `vitest` cases with the real stores: a holding message already sent, the platform's copy arriving mid-send or after `unconfirmed`, replies of several lines, a hold that expires, the same `requestId` twice, the owner's reply refused by the guard.
- **Phone server:** no token, a removed phone, a wrong `Host` or `Origin`, and that it listens on `127.0.0.1` only.
- **Phone UI:** Playwright with WebKit at iPhone size, against fake shops, with the app started through `launch()`.
- **Owner alerts:** the existing notifier tests move with the code, so Telegram behaves the same until step E.
- **By hand on a real iPhone:** installing, pairing, notifications, a tap with the app closed, mobile data, airplane mode in the middle of a send.
- Never with real buyers. Real sends only between our buyer account and a shop.

**To confirm at the start of B:** which `Host` header Tailscale Serve passes on, whether the Home Screen app shares storage with Safari, and whether sign-in survives an app update.

## 10. Changes to other documents

- **Main spec §3:** "a mobile app" leaves the non-goals. G9 becomes the phone app. In the anti-goal "buyer data leaves the machine", the owner's own paired phone over an encrypted private link takes Telegram's place.
- **Main spec §6.7 (Telegram):** replaced by this design at step E. **§6.3 and §6.4:** the new statuses and R1–R7. **§6.10:** the phone server's rules. **§8:** the decisions in §1.
- **AGENTS.md:** the one-answer rule now. The architecture map and the rule that phone actions come only from paired phones come with the code in step B. The Telegram rule goes at step E.
- **Roadmap:** steps A to F as new phases.

## 11. Still open

1. **Tailscale's plan.** Check whether the shop needs the paid one before signing up (§4).
2. **Who else gets a phone paired**, besides the owner.

## Sources

- Apple: [web push for web apps](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers)
- WebKit: [web push on iOS](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados), [declarative web push](https://webkit.org/blog/16535/meet-declarative-web-push/), [notification tap bug 268797](https://bugs.webkit.org/show_bug.cgi?id=268797)
- Tailscale: [Serve](https://tailscale.com/docs/features/tailscale-serve), [VPN On Demand](https://tailscale.com/docs/features/client/ios-vpn-on-demand), [pricing](https://tailscale.com/pricing)

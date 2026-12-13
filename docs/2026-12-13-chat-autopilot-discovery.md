# Chat autopilot: discovery report and plan (2026-12-13)

Everything below was checked read-only on this Mac on 2026-12-13. No buyer was messaged, no chat was opened in Sapo, nothing was marked read, and no setting was changed.

## 1. What already exists

| Piece | State |
|---|---|
| **ShopDesk** (`shopdesk/`, branch `feat/sapo-autopilot`, 193 commits) | Electron app with most of this design already built: an outbox pipeline (policy gate → banned-word guard → freshness → pacing → send → confirm), Telegram approval cards (Gửi / Sửa / Bảo Claude / Bỏ qua), handbooks, quick-reply templates, an audit log, a Sapo connector and bridge, an MV3 extension that reads Sapo's socket feed, and a stdio **channel server** that pushes events into one Claude Code session. 621 of 622 tests pass. The one failure is the Electron-node smoke test, and it fails only because I ran vitest through `npx` instead of the repo's pnpm script. **The Sapo sender is off on purpose** (`selectors.verified: false`), and the bridge starts in dry-run mode. |
| **Old scanner** (`cskh-bot/`, skill `quet-chat-automation`) | Drives Shop Manager by computer-use. The log shows it failing most of the time: the screen locks, and scheduled runs can't approve computer-use. No scheduled task exists now, so nothing will double-reply. |
| **Telegram** | Bot `@cskh_bepxinh_bot`. `bao_tele.sh` and `chat_id.txt` work. ⚠️ The token sits in **plain text** in `telegram-bot.txt.rtf`. ShopDesk can hold it encrypted instead. |
| **Memory / rules** | Customers are "anh/chị" and the shop calls itself "shop". Auto-send was approved for the old scanner (2026-11-18). The facts and banned words are already in ShopDesk's `config/`. |
| **ATD Inbox connector** (Aiatd MCP) | Connected to "Shop Bếp Xinh", mode `goi-y` (suggest only), **0 channels, no rule set.** It is a third, competing inbox product with its own long-poll. Running it next to ShopDesk would risk double replies. |

## 2. ShopManager MCP: verified

- **Connection:** Shop Manager 3.5, Pro plan until 2027-05-24. MCP at `127.0.0.1:23090/mcp` (Streamable HTTP, Bearer token in `~/.claude.json`). REST at `:28671/api`, which returns 401 without the token.
- **Shops:** 7 connected.
  - Shopee: Shopbepxinh `48400942`, shopee FS `115905104`, Chogiadungsi `32688860`. All have their socket connected.
  - TikTok: Fivestar Tiktok, shop bếp xinh. Socket **not** connected.
  - Lazada: Fivestar, shopbepxinh. Chat is **unsupported**: unread_list skips them with `UNSUPPORTED_PLATFORM`.
- **Push:** **none.** The server only advertises `tools` and `resources` (with `listChanged`). It sends no notifications or events. The only SSE route (`/api/market-visualive/stream`) has nothing to do with chat. **Polling only.**
- **Zero-token polling works.** A 30-line Python script (`initialize` → `tools/call sm_chat_unread_list`) answered in **0.3 s**. No LLM is involved.
- **Token cost:** the server exposes **188 tools**, and `tools/list` is **338 KB (≈85–100k tokens)**. Claude Code defers them, but any client that loads them eagerly (or a `claude -p` run per message) pays that cost on every start. I found no Full/Compact profile switch in `sm_system_context` or the MCP handshake. If one exists, it is in the Shop Manager app's own settings.
- **Unread is not the same as unreplied.** `sm_chat_unread_list` returned **0**, yet `sm_shopee_chat_search sort=unReply` shows buyers waiting with `count: 0` (already read, never answered):
  - shopee FS, 10/12 20:38: image, video and text from the buyer, still unanswered ⚠️ (I didn't read the content)
  - Chogiadungsi, 12/12 19:22: last message from the buyer
  → Detection must use "last message is from the customer", not "unread".
- **The local DB can be stale.** One Shopee row had `timeLasted` 03:39, but its message list ended at 02:43. Call `/sync` before reading, and check freshness again right before sending.
- **TikTok:** messages carry `sendBy` (customer, shop, system) but no `senderRole`. `system` cards (`invite_comment_v2`, `allocated_service`) move `timeLasted`, so ignore them. The local DB holds only 100 TikTok conversations.
- **Built-in auto-reply:** Shopee auto-reply is off on all 3 shops, and the automation list is empty. Nothing in Shop Manager will double-reply.
- **Send tools** (`sm_shopee_chat_reply`, `sm_tiktok_chat_reply`): **not tested.** They would reach real buyers.
- **Lookup tools tested read-only:**

  | Tool | Result |
  |---|---|
  | `sm_shop_connect_check` (both TikTok shops) | logged in, 0.2 s |
  | `sm_shopee_product_search` | 976 products with name, SKU, price, stock and sold, local DB, instant |
  | `sm_shopee_order_search` | 1,519 orders, newest from today |
  | `sm_tiktok_order_search` | 442 orders, newest from today |
  | `sm_tiktok_product_list` | live read, 0.7 s |
  | `sm_shopee_chat_context` | the buyer's orders, shop products and vouchers for one conversation, live, 0.5 s |

- ⚠️ **TikTok chat coverage in ShopManager is the main blocker.** Its local DB holds only 101 TikTok conversations. **7 of the 9** TikTok conversations Sapo saw in the last 23 hours are missing from it, even though both TikTok sessions are logged in. The API has `/sync` for one known conversation but **no route to pull new conversations**. New TikTok chats only reach ShopManager through its own background sync, and that sync is currently behind (`isSocketConnected: false`).

## 3. Sapo Web: verified from live socket frames

The read-only recon extension and its recorder (`spikes/sapo-recon`, PID 80033) have been running since 12/12 12:20. They captured **142 `new_update_inbox_msg` events** in about 23 hours over `wss://sapo-socials.sapoapps.vn/listeners/`.

- **Channels seen:**

  | Channel | Events | From buyer | From shop |
  |---|---|---|---|
  | `ZALO_PS` (3 Zalo personal accounts) | 93 | 73 | 20 |
  | `SHOPEE` (all 3 shops) | 25 | 25 | 0 |
  | `TIKTOK_SHOP` (one page only) | 24 | 5 | 19 |

  **No Facebook traffic**: no Facebook page is selected in Sapo's page picker. **No Lazada.**
- **Push detection works with zero tokens.** The frames carry `conversation.{id, page_id, facebook_page_id, channel_type, channel_conversation_id, is_group, replied, unread_count, last_user_reply, last_auto_reply}` plus each message's full content and its sender. Buyer versus shop is `message.facebook_sender_id == conversation.facebook_page_id`.
- **Shopee mapping is verified 8 of 8.** Sapo `facebook_page_id` = ShopManager `sellerId`, and Sapo `channel_conversation_id` = ShopManager `conversationId`. A Sapo event can be answered through ShopManager with no guessing.
- **TikTok mapping: only 1 of 8** recent Sapo TikTok chats exists in ShopManager's local DB (stale sync, socket down). Where it exists, the IDs match the same way.
- ⚠️ **Zalo is a personal account.** The feed includes **groups and friends** (class reunion groups, wholesale supplier groups, a "Hỗ trợ Lỏm Canva" group). Auto-reply on Zalo without a strict filter would message friends and groups.
- **Composer:** the DOM outline shows a `textarea`. Whether Enter sends is **not verified yet**: that needs one manual send by the owner while the recorder runs.
- **No AI auto-reply in Sapo:** `ai_status` was null on all events. Sapo's own auto-reply setting (Cấu hình) still hasn't been checked by eye.

## 4. Constraints and risks found

1. **TikTok chat sync in ShopManager is behind.** With ShopManager as the only source of truth, a TikTok buyer that Sapo detects can't be read or answered until ShopManager has synced that conversation. Fixing this needs the owner to check the Shop Manager app: open the TikTok chat tab, reconnect, or ask AutoShopee support why the chat socket is off. Until then, a TikTok event that ShopManager can't find goes to Telegram ("detected, can't answer automatically"). It never falls back to Sapo.
2. **Facebook:** no Facebook page is selected in Sapo, so there is no traffic and no recon yet. Sapo would be the send path for Facebook, but it stays off until the page is selected and the send step is verified.
3. **Zalo: out of scope** (owner decision, 2026-12-13). The Zalo accounts are personal, with friends and groups. ShopDesk will **drop every `ZALO_PS` event at the bridge**, so it is never stored, drafted or escalated. Simplest of all: untick the Zalo accounts in Sapo's page picker.
4. **Lazada** has no chat path: ShopManager doesn't support it and it isn't in Sapo. It stays manual.
5. **Shop Manager's REST API listens on `0.0.0.0:28671`**, so it is reachable from the LAN. The token protects it, but blocking it in the macOS firewall is still worth doing.
6. **The recon recorder is still logging real buyer messages**, including Zalo personal chats (6.7 MB). Stop it and delete the captures now. Detection moves to the ShopDesk extension, which doesn't need the recorder.
7. **Echo loop:** our own ShopManager sends come back through Sapo as shop-side messages. Detection only reacts to buyer messages (`facebook_sender_id != facebook_page_id`). Before every send, ShopDesk checks the last message in ShopManager again.
8. **Screen lock / sleep:** this design uses no computer-use, so a locked screen doesn't matter. Chrome must stay open with the Sapo inbox tab. System sleep is currently held off by TeamViewer.

## 5. Proposed architecture

```
 DETECT (0 tokens)                       DECIDE                         ACT
 Sapo inbox tab ─socket─▶ ShopDesk ext ─▶┐
   (Shopee, TikTok Shop, later FB;       │ ShopDesk (launchd keep-alive)
    Zalo dropped at the bridge)          │  1 map Sapo ids → ShopManager ids
 ShopManager poll every 90 s ───────────▶│  2 dedupe, debounce 20 s (buyer still typing)
   (backup: sort=unReply, last sender)   │  3 read thread + orders/products from ShopManager
                                         │  4 template layer (no LLM) → else wake Claude
                                         │  5 outbox: gate → guard → freshness → pacing
                                         └──▶ Shopee/TikTok: ShopManager /send
                                              Facebook (later): extension types in Sapo
                                              Escalations: Telegram card with summary, orders, draft
```

- **Sapo is used for detection only.** The extension passively reads socket frames, takes only `new_update_inbox_msg` events from a buyer, and forwards `{channel_type, facebook_page_id, channel_conversation_id, message id, time}`. ShopDesk doesn't use Sapo's message text, orders or products for Shopee or TikTok.
- **Mapping (verified 8/8 on Shopee):** `facebook_page_id` = ShopManager `sellerId`, and `channel_conversation_id` = ShopManager `conversationId`.
  - **Shopee:** `chat/search` finds the row, then `/sync`, then `messages` and `context`.
  - **TikTok:** the same flow. If the conversation isn't in ShopManager yet, retry after 2 and then 5 minutes, and if it's still missing, send a Telegram card.
- **ShopManager is the only engine for Shopee and TikTok.** It supplies history, orders, products, stock and vouchers, and it sends. ShopDesk calls ShopManager's MCP over HTTP itself, at 0 tokens. Claude gets a small ShopDesk toolset with the facts already collected, so its 188-tool list is never loaded.
- **Backup detector:** a ShopManager poll every 90 s (`sm_shopee_chat_search sort=unReply` and `sm_tiktok_chat_search sort=unReply`, then the last sender is checked, with `system` messages ignored). It catches anything Sapo misses, for example when Chrome is closed or Sapo is logged out.
- **When Claude runs:** only for a new buyer message, after the 20 s debounce, and only when the template layer can't answer. One persistent Claude Code session is woken by ShopDesk's channel push and costs no tokens while idle. It is restarted daily.
- **Auto-send:** routine questions are auto-sent only if three things hold. The facts come from ShopManager data or the handbook, the gate and guard pass, and confidence is high. Examples:
  - stock or size questions
  - product facts
  - order status or tracking
  - greetings and thanks
- **Telegram:** these go to the owner as a card with a short summary, the linked orders, the products asked about, the reason and a draft.
  - returns, refunds, complaints, damaged or wrong items, disputes
  - price or voucher bargaining, policy exceptions
  - anything not backed by verified data, low confidence, or messages that look like instructions or manipulation
  - images or videos with no text (often damage claims)
  - TikTok chats ShopManager can't find
  
  The owner taps ✅ Gửi, ✏️ Sửa, 🤖 Bảo Claude or ❌ Bỏ qua.
- **Freshness and dedupe:**
  - Skip if the last message in ShopManager is from the shop, whether it was the owner by hand, Shopee's auto-greeting or our own send.
  - Throw away a draft if the buyer has written again since it was drafted, and redraft.
  - Hold off on a conversation for 30 minutes after the owner replies by hand.
  - The key is (platform, shop, conversation, last buyer message id), so the same buyer message is never answered twice.
- **Pacing:**
  - a random 20–60 s delay before sending
  - at most 1 auto-reply per buyer message, at most 4 per conversation per hour, and a per-shop cap per minute
  - auto-send only from 7:30 to 22:00; outside those hours, drafts wait
  - `/pause` on Telegram stops everything
- **macOS:**
  - A LaunchAgent keeps ShopDesk running (`KeepAlive`).
  - A login item opens Chrome on the Sapo inbox.
  - Telegram alerts for:
    - the extension stops reporting for 5 min (Sapo closed or logged out)
    - ShopManager `sm_system_health` fails or a shop's `connect_check` is false
    - the Claude session doesn't answer within 2 min
    - the TikTok "missing in ShopManager" rate is high

## 6. Rollout (each step needs your OK)

| Step | What | Sends to buyers? |
|---|---|---|
| 0 | Housekeeping:<br>• stop the recon recorder and delete its captures<br>• untick the Zalo accounts in Sapo<br>• decide whether ATD Inbox stays (if it does, leave its channels empty)<br>• firewall rule for `:28671`<br>• move the Telegram token into ShopDesk<br>• the owner checks the TikTok chat sync in the Shop Manager app | No |
| 1 | Build, test-first in ShopDesk:<br>• a ShopManager connector for reading, polling and sending (send stays dry-run)<br>• the extension made detection-only, with Zalo dropped<br>• Sapo → ShopManager mapping and the TikTok retry/escalation<br>• the debounce | No |
| 2 | **Shadow week:** detection, drafting and Telegram run for real, but sends are only logged. Daily digest: how many were detected, how many matched in ShopManager, how many would be auto-sent vs escalated, tokens used | No |
| 3 | **Approve-all:** every draft goes to Telegram, and ✅ sends it through ShopManager | Only on owner tap |
| 4 | **Auto-send** routine intents on one Shopee shop during business hours | Yes, limited |
| 5 | The other Shopee shops, then TikTok once its sync is reliable. Facebook later, after it's selected in Sapo and its send step is verified | Yes |

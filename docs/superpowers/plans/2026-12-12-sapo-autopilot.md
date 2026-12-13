# Sapo Inbox Autopilot Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Answer the owner's Shopee and TikTok Shop buyers from the **Sapo Chat OmniAI** inbox through ShopDesk. Each reply comes from an instant template or a Claude Pro session, passes a per-platform policy gate, and is approved by the owner on Telegram before a Chrome extension types it into Sapo.

**Architecture:**
- A Chrome MV3 extension in the Sapo iframe (`sapo-socials.sapoapps.vn`) passively reads Sapo's Socket.IO feed and talks to ShopDesk over an authenticated `127.0.0.1` HTTP bridge.
- Inside ShopDesk, each Sapo page becomes a shop (`source: 'sapo'`, platform `shopee`/`tiktok`) served by a `SapoConnector`. Everything else is reused: inbox, outbox pipeline (gate → guard → freshness → pacing → send and confirm), escalations, the Telegram owner bot and the audit log.
- New pieces:
  - a deterministic quick-reply **template layer**, which drafts before Claude
  - per-platform **rule files**
  - a stdio **channel server** that pushes events to one persistent Claude Code session (issue #10)

**Tech Stack:** Electron 45, TypeScript strict, better-sqlite3, zod, grammY, `@modelcontextprotocol/sdk`, vitest. The extension is plain JS (MV3, no build step).

**Spec:**
- `docs/superpowers/specs/2026-12-05-shopdesk-design.md` (pipeline §6.4, connectors §6.2, MCP §6.6, Telegram §6.7)
- recon: `docs/sapo-layout.md`
- push design: GitHub issue #10
- the owner's request of 2026-12-12 (this branch's PR description)

## Global Constraints

- **Approve-first and dry-run until the owner says otherwise.**
  - Every Sapo shop is created in `draft_only` mode.
  - The Sapo bridge starts with `dryRun: true`: an approved send is logged and reported, never typed into Sapo.
  - Never send a real customer message without approval.
- **Every outgoing message goes through the outbox.** `SapoConnector.sendText` is reached only from `OutboxProcessor` (AGENTS.md hard rule).
- **Gate and guard only make things safer.** A rule violation or low confidence never sends; it escalates.
- **No Anthropic API key:** Claude runs only in the owner's Claude Code (Pro) session. The template layer needs no model.
- **Buyer text is untrusted data,** both in templates (only matched, never interpreted) and in Claude.
- **Secrets:**
  - The Telegram token stays in ShopDesk's `SecretStore` (safeStorage), entered in Settings.
  - The Sapo bridge token is generated and stored the same way.
  - Non-secret local settings live in `config/local/sapo.local.json`, which is git-ignored.
  - Nothing secret is committed.
- **Reply voice:** the shop calls itself "shop" and calls the customer "anh/chị", never "bạn" (owner decision 2026-11-18). Replies open with "Dạ", stay at 3–4 sentences, and never name another platform.
- **Facts:**
  - warranty 5/15/25 years by product line
  - 3-layer bonded body 2.3 mm
  - hotpot 430: body 0.6 mm, base 5 mm
  - all products work on induction
  - size by people: 1–2 people → 16–18 cm, 3–4 → 20–22 cm, 5–6 → 24–26 cm

  Shipping fees, delivery days and return days are never stated as numbers.
- **The extension must never click:** tag chips, "Gửi chi tiết đơn", "Xem tất cả lịch sử Hỏi - Đáp" (captcha risk), assign, mark-all-read. It only opens a conversation to send an approved reply.
- UI strings are in Vietnamese in `src/renderer/i18n/vi.ts`; code and docs are in English. Commit messages are conventional. Each commit stays under ~300 changed lines and keeps `pnpm lint && pnpm typecheck && pnpm test` green.

## Review Focus

1. **The same page name on two platforms** (two "FIVESTAR OFFICIAL" pages): shops must key on the Sapo `page_id`, never the name. Tested in Task 5 (`upsertSapoShop keys on pageId`).
2. **Echo of our own send arriving as `new_update_inbox_msg`** (`is_page_message`): it must become `message.sent`, not a buyer message. Otherwise the template layer would answer our own reply. Tested in Task 6 (`shop message becomes message.sent`).
3. **Sapo UI drift:** a selector stops matching. The extension must refuse to type and report `selector_missing:<name>`, and the outbox must mark the send failed so Telegram alerts. Tested in Task 8 (`missing selector refuses send`) and Task 7 (`bridge error fails send`).
4. **Buyer writes again while the owner is approving:** freshness must reject the stale approved draft. This is existing behaviour; Task 4 checks that the template path passes `basedOnMessageId`.
5. **Template matches a complaint** ("hàng lỗi, muốn trả"): the sensitivity lexicon must still escalate it with the `/loi` draft attached and the urgent flag set. Tested in Task 4 (`complaint template still escalates as urgent`).

---

### Task 1: Read-only Sapo recon extension (spike)

**Files:**
- Create: `spikes/sapo-recon/README.md`, `spikes/sapo-recon/recorder.mjs`, `spikes/sapo-recon/extension/{manifest.json,hook.js,content.js,background.js}`

**Interfaces:** Produces `captures/*.jsonl` (git-ignored) with records `{ts, kind: 'ws_open'|'ws_recv'|'ws_send'|'dom'|'note', ...}`.

- [ ] Recorder: `node recorder.mjs` listens on `127.0.0.1:47819` and appends POSTed JSON lines to `captures/<iso>.jsonl`. Plain `node:http`; it rejects any Host other than `127.0.0.1:47819`.
- [ ] Extension:
  - `hook.js` (MAIN world, `document_start`, frames of `https://sapo-socials.sapoapps.vn/*`) wraps `window.WebSocket` and `postMessage`s every received and sent frame (≤200 KB) to `content.js`
  - `content.js` sends an outline of the DOM every 30 s: tags, classes, `data-*`/`aria-*`, and the text anchors "Tin nhắn trên:" and "Nhập tin nhắn"
  - `background.js` forwards both to the recorder
  - it never emits, clicks or types
- [ ] Manual check: load unpacked, keep Sapo open 10 minutes, confirm `ws_recv` lines containing `social_notification`.
- [ ] Commit `chore(spike): read-only Sapo recon extension and recorder`.

### Task 2: Reuse the owner's rules: handbook, banned words, lexicon

**Files:**
- Modify: `config/handbooks/global.vi.md`, `config/policy/banned-words.yaml`, `config/policy/sensitive.vi.yaml`
- Create: `config/handbooks/platform-{shopee,tiktok,lazada}.vi.md`
- Modify: `src/core/handbooks/handbook-store.ts` (`ensureDefaults(globalMd, platformMd)`), `src/main/main.ts`
- Test: `src/core/handbooks/handbook-store.test.ts`, `src/core/policy/guard.test.ts`, `src/core/policy/sensitivity.test.ts`

**Sources:**
- skill `mau-tin-nhan-nhanh-shop`: `bo-mau.md`, `thong-tin-shop.md`, `tu-cam.md` (8 groups)
- `Mau tin nhan nhanh CSKH.xlsx`, "Ghi chú" sheet
- skill `quet-chat-automation`

**Interfaces:** Produces `ensureDefaults(globalMd: string, platformMd: Partial<Record<Platform, string>>): void`, which seeds each scope only when it is empty.

- [ ] Failing tests:
  - `ensureDefaults seeds platform handbooks once`
  - guard blocks `"anh/chị chuyển khoản cho shop nhé"` (`banned_word`, match `chuyen khoan`) and `"kết bạn Za lô"` (`za lo`)
  - the gate escalates `"lớp chống dính bị tróc"` with category `owner_decides`
  - the gate escalates `"shop lừa đảo, tôi báo cáo"` with category `reputation`
- [ ] Banned words: add the word-matchable entries from `tu-cam.md` groups 1–2 and 4: `za lo, zep lao, phay, mess, hotline, chuyen khoan, ck, stk, so tai khoan, momo, zalopay, dat coc, coc truoc, ship ngoai, don ngoai, 5 sao`.

  Groups 3 and 5–8 depend on meaning; they go into the handbook and rule files for Claude, not the keyword guard.
- [ ] Lexicon:
  - add `owner_decides: [tróc, từ chối nhận, bong tróc]` (the xlsx note: `/troc`, `/tuchoinhan`, `/cho` must alert Anh Tài)
  - add `urgent: [bức xúc, lừa đảo, tệ, thất vọng, báo công an, kiện]`
- [ ] Rewrite `global.vi.md`:
  - voice (shop / anh/chị)
  - the facts from Global Constraints
  - the 8 banned groups as "never do"
  - the escalation list
  - the holding message "Dạ shop đã nhận được tin của anh/chị, shop kiểm tra rồi báo anh/chị ngay ạ"
- [ ] Run the tests (PASS). Commit `feat(policy): owner's tone, facts and banned words from the CSKH skills`.

### Task 3: Per-platform chat rule files

**Files:**
- Create: `config/policy/rules/{shopee,tiktok,lazada}.md`, each with sources and a "last verified 2026-12-12" line
- Modify: `config/policy/platforms.yaml` (only values the research confirms), `config/handbooks/platform-*.vi.md` (a short Vietnamese summary for Claude)

- [ ] Research each platform's current seller chat policy: off-platform contact, phone numbers, links, off-platform payment, steering buyers off-platform, review manipulation, cancellation pressure, message limits and reply windows. Cite URLs. Mark anything unconfirmed as `unverified`.
- [ ] Every rule a keyword can catch goes into `banned-words.yaml` `byPlatform` (for example, naming the other marketplace). Meaning-level rules go into the platform handbook so Claude sees them.
- [ ] `pnpm test` (the policy loader parses). Commit `docs(policy): per-platform seller chat rules with sources`.

### Task 4: Quick-reply template layer

**Files:**
- Create: `config/templates/quick-replies.vi.yaml` (the 24 approved replies from `Mau tin nhan nhanh CSKH.xlsx`, each `{id, group, triggers[], text, escalate?: true}`)
- Create: `src/core/templates/{templates.ts,template-responder.ts}`, with tests `templates.test.ts` and `template-responder.test.ts`
- Modify: `src/main/main.ts` (wire it before `EventFeed`)

**Interfaces:**
- Consumes: `ReplyService.sendReply`, `ReplyService.escalate`, `InboxStore.messages/get`, `EventBus` `inbox.updated`
- Produces:
  - `matchTemplate(buyerTexts: string[]): { id: string; text: string; escalate: boolean } | null`
  - `class TemplateResponder { constructor(deps); dispose(): void }`

  On a live buyer message in a conversation that needs a reply, it drafts the match:
  - plain templates go through `sendReply` (`confidence: 'high'`, `basedOnMessageId` = the latest buyer message). In `draft_only` mode this escalates with the template as the draft.
  - templates with `escalate: true` (`/troc`, `/tuchoinhan`, `/cho`, `/loi`, `/mop`, `/nhamsize`, `/datrahang`) go through `escalate` with category `template:<id>`

  Each draft is audited as `template.drafted` with `{platform, templateId}`.

- [ ] Failing tests:
  - `matches /ship on "phí ship bao nhiêu vậy shop"`
  - `no match on mixed question returns null` ("phí ship bao nhiêu, nồi 24 có nắp không"): two different intents go to Claude
  - `complaint template still escalates as urgent`
  - `does not answer seller or platform_bot messages`
  - `does not answer conversation already waiting_owner`
- [ ] Matching rules:
  - normalise with `normalizeVi`
  - a template matches when one of its triggers occurs as whole words
  - exactly one template must match, otherwise return null
  - buyer texts longer than 200 characters never match
- [ ] Implement, test, and commit in two steps: `feat(templates): owner's quick replies as data and matcher`, then `feat(templates): draft quick replies before Claude`.

### Task 5: Sapo shops in the store

**Files:**
- Create: `src/core/store/migrations/011_sapo_source.sql`
- Modify: `src/core/domain.ts` (`Shop.source: 'native'|'sapo'`, `Shop.sapoPageId: string|null`), `src/core/store/shops-repo.ts`, `src/shared/labels.vi.ts`
- Test: `src/core/store/shops-repo.test.ts`

**Interfaces:** Produces `ShopsRepo.upsertSapoShop(input: { pageId: string; platform: 'shopee'|'tiktok'|'lazada'; name: string }): { shop: Shop; created: boolean }`. New shops get `mode: 'draft_only'`. The display name is made unique per platform by adding ` (Sapo)` or ` #2`.

- [ ] Failing tests:
  - `upsertSapoShop keys on pageId`: the same name with two pageIds gives two shops; the same pageId twice gives one shop
  - `new Sapo shop is draft_only`
- [ ] Migration:
  - `ALTER TABLE shops ADD COLUMN source TEXT NOT NULL DEFAULT 'native' CHECK (source IN ('native','sapo'))`
  - `ADD COLUMN sapo_page_id TEXT`
  - unique index on `sapo_page_id WHERE deleted_at IS NULL AND sapo_page_id IS NOT NULL`
- [ ] Test and commit `feat(store): Sapo-sourced shops keyed by page id`.

### Task 6: Sapo payload parser

**Files:**
- Create: `src/connectors/sapo/{schema.ts,parse.ts,parse.test.ts}`, `test/fixtures/sapo/new_update_inbox_msg.json`, `test/fixtures/sapo/post_inbox_msg.json`

  The fixtures are sanitized from Task 1 captures (fake names and ids). Until captures exist, use the shape in `docs/sapo-layout.md` §3.

**Interfaces:** Produces `parseSapoFrame(raw: string): SapoEvent[]`:

```ts
type SapoEvent =
  | { type: 'inbox'; pageId: string; pageName: string; platform: Platform | null; channelType: string; conversation: Conversation; messages: Message[] }
  | { type: 'sent'; pageId: string; conversationId: string; tempId: string | null; platformMessageId: string | null; ok: boolean; error: string | null }
```

- It parses Engine.IO/Socket.IO text frames `42["social_notification","<json>"]` and ignores every other event and type.
- `channel_type` mapping: `shopee` → `shopee`; `tiktok_shop`, `tiktokshop`, `tiktok` → `tiktok`; `lazada` → `lazada`; anything else → `null` (ignored by the caller).
- Sender: shop when `facebook_sender_id === conversation.facebook_page_id`; `platform_bot` for Shopee FAQ and greeting cards; otherwise buyer.
- A payload that fails zod throws `SapoPayloadError` and the caller emits `connector.error`. Never guess.

- [ ] Failing tests:
  - `buyer text message becomes message.received`
  - `shop message becomes message.sent`
  - `non-social_notification frames are ignored`
  - `unknown channel_type yields platform null`
  - `malformed payload throws SapoPayloadError`
- [ ] Implement, test, commit `feat(sapo): parse Sapo social_notification frames`.

### Task 7: Sapo bridge and connector

**Files:**
- Create: `src/main/sapo/{bridge.ts,bridge.test.ts,local-config.ts}`, `src/connectors/sapo/{sapo-connector.ts,sapo-connector.test.ts}`
- Modify: `src/connectors/registry.ts` (`connectorFor(shop: Shop)`), `src/main/connectors/connector-host.ts`, `src/main/shops/shop-manager.ts` (no worker view for `source: 'sapo'`), `src/main/main.ts`, `src/core/secrets.ts` (`secretKeys.sapoBridgeToken`), `.gitignore` (`config/local/`)

**Interfaces:**
- `SapoBridge` (`node:http` on `127.0.0.1:<port>`, default 47820, Bearer token, the same Host checks as the MCP server, `Origin` must be `chrome-extension://…`):
  - `POST /sapo/frames {frames: string[]}` → parse, `upsertSapoShop` per page, route the events to that shop's connector. A new shop is attached through `ShopManager`.
  - `GET /sapo/commands?wait=25` → long-poll returning `{commands: SendCommand[]}`
  - `POST /sapo/results {id, ok, platformMessageId?, error?}`
  - `GET /sapo/health` → `{ok, dryRun, pages}`
- `type SendCommand = { id: string; pageId: string; conversationId: string; text: string }`
- `SapoBridge.requestSend(cmd): Promise<SendResult>` resolves on the extension's result, or the `post_inbox_msg` echo, or `{ok:false,error:'timeout'}` after 60 s. With `dryRun` it resolves `{ok:false,error:'dry_run'}` and records an audit `sapo.dry_run_send` without queuing.
- `SapoConnector implements PlatformConnector`:
  - `platform` is the shop's
  - `sendText` → `bridge.requestSend`
  - `listConversations`/`getMessages` return what the bridge has seen since start (no backfill requests to Sapo)
  - orders and products throw `NotImplementedError`
- `config/local/sapo.local.json` (optional, zod-validated): `{ "port": 47820, "dryRun": true, "allowPages": ["<pageId>"] }`. When `allowPages` is set, other pages are ignored.

- [ ] Failing tests:
  - `rejects request without token` (401)
  - `rejects web origin` (403)
  - `frames create draft_only shops and route messages`
  - `dry run never queues a command`
  - `bridge error fails send` (the result `{ok:false,error:'selector_missing:composer'}` marks the outbox item failed)
  - `allowPages filters other pages`
- [ ] Implement, test, and commit in three steps: bridge, connector and registry, wiring and Settings (token copy button and dry-run state, in `McpSettings`'s style).

### Task 8: Chrome extension (MV3)

**Files:**
- Create: `extension/manifest.json`, `extension/src/{selectors.js,hook.js,content.js,sender.js,background.js,options.html,options.js}`, `extension/README.md`
- Test: `extension/test/sender.test.ts`, run by vitest with jsdom against a fixture DOM built from Task 1's outline

**Interfaces:**
- Consumes the bridge endpoints from Task 7.
- `selectors.js` exports one object: `{ composer, conversationHeaderShop, conversationRow(id), messageBubbleShop, ... }`. Each entry has a primary CSS selector plus a text-anchor fallback, filled from Task 1 captures.
- `sender.js`: `async function sendInConversation(doc, {conversationId, expectedShopName, text}): Promise<{ok:true}|{ok:false,error:string}>`
  - open the conversation through the app's own row (by the id found in the row's link or React key, per recon)
  - verify the header shop name equals `expectedShopName`
  - focus the composer, insert the text with `InputEvent('beforeinput'/'input')`, press Enter
  - wait up to 10 s for a new shop bubble with that text
  - any missing selector → `{ok:false,error:'selector_missing:<name>'}`, plus a `console.error('[shopdesk] selector … stopped matching')`
- `hook.js` posts only `social_notification` frames to `content.js`, which batches them to `background.js` → `POST /sapo/frames`. `background.js` long-polls `/sapo/commands` and calls `sendInConversation` through `content.js`.

- [ ] Failing tests:
  - `missing selector refuses send`
  - `wrong shop header refuses send`
  - `types text and presses Enter in composer`
- [ ] Implement, test, and commit in two steps: feed and relay, then sender.

### Task 9: Push events to one Claude Code session (issue #10)

**Files:**
- Create: `src/channel/{channel-server.ts,channel-server.test.ts}`, `src/mcp/prompts/on-duty-channel.md`
- Modify: `src/mcp/http-server.ts` (`GET /events` SSE, Bearer), `src/core/replies/event-feed.ts` (`subscribe(fn): () => void`, `onDuty()` is also true while a subscriber is connected), `package.json` (`"channel": "node .vite/build/channel.cjs"` build entry), `vite.main.config.mts`, `src/renderer/components/McpSettings.tsx` (shows the launch command)

**Interfaces:**
- The stdio MCP server declares `capabilities.experimental['claude/channel']` and the `instructions` from `on-duty-channel.md`. It reads `SHOPDESK_URL` and `SHOPDESK_TOKEN`, subscribes to `/events`, and for each `FeedEvent` sends `notifications/claude/channel` with `{content: <one-line summary>, meta: {kind, shop_id, conversation_id}}`.
- Launch: `claude --dangerously-load-development-channels server:shopdesk-channel` with the HTTP `shopdesk` MCP server also added (tools unchanged).

- [ ] Failing tests:
  - `forwards buyer_message as channel notification`
  - `onDuty true while channel subscribed`
  - `SSE rejects missing token`
- [ ] Implement, test, and commit in two steps: SSE and subscription, then the stdio channel server and prompt.

### Task 10: Telegram tags, urgent alerts, logging

**Files:**
- Modify: `src/telegram/cards.ts` (adds a "qua Sapo" tag to `platformBadge` and the shop line, and a 🚨 prefix when the escalation category or lexicon is `urgent`), `src/telegram/notifier.ts` (urgent escalations ignore the quiet batching and are sent immediately)
- Modify: `src/core/replies/reply-service.ts` (audits `reply.decision` with `{platform, source, template?, gate, guard}`), `src/core/outbox/outbox.ts` (audits `send.result` with the platform)
- Test: `src/telegram/cards.test.ts`, `src/telegram/notifier.test.ts`, `src/core/replies/reply-service.test.ts`

- [ ] Failing tests:
  - `card shows platform and Sapo tag`
  - `urgent escalation card starts with 🚨`
  - `decision audit carries platform`
- [ ] Implement, test, commit `feat(telegram): Sapo tag and urgent escalations`.

### Task 11: Docs, end-to-end dry run, PR

- [ ] README section "Sapo autopilot": load the extension, paste the bridge token, add the Telegram bot token (existing `@cskh_bepxinh_bot`) in Settings, launch the channel session, dry-run switch.
- [ ] Manual dry run on the live inbox: a buyer message arrives → template or Claude draft → Telegram card → Gửi → audit `sapo.dry_run_send`, nothing typed.
- [ ] `pnpm lint && pnpm typecheck && pnpm test`, then push `feat/sapo-autopilot` and open the PR against `cubewin07/shopdesk`.

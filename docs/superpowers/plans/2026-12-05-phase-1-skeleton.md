# Phase 1: Skeleton Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A macOS Electron app where the operator can add, remove and switch shops. Each shop has an isolated persistent session, an optional proxy and its own embedded site. A `fake` platform shop works end to end, and core data lives in SQLite.

**Architecture:**
- **Pure core** (`src/core`, no Electron imports): domain types, the SQLite store, the event bus and the audit log.
- **Main process** (`src/main`): the `ShopManager`, which owns the per-shop `WebContentsView`s through an injectable `ViewHost` interface so it can be unit-tested.
- **Connectors** (`src/connectors`): the shared interface plus the `fake` connector.
- **Renderer** (`src/renderer`): React, Vietnamese UI. It talks to main only through a typed preload API.

**Tech Stack:** Electron (current stable via `create-electron-app`, `vite-typescript` template), Electron Forge, React, Tailwind CSS, `zod`, `better-sqlite3`, `pino`, `vitest`, Playwright (`_electron`), pnpm.

**Spec:** `docs/superpowers/specs/2026-12-05-shopdesk-design.md` (§6.0, §6.1, §6.2, §6.3, §6.9, §6.10, §6.13, §6.14)

## Global Constraints

- TypeScript `strict: true`. No `any` in `src/core` or `src/connectors`.
- `src/core/**` must not import `electron`, `src/main`, `src/renderer` or `src/connectors/*/` implementations. An ESLint `no-restricted-imports` rule enforces this.
- pnpm uses `node-linker=hoisted` (`.npmrc`).
- `better-sqlite3` is rebuilt for Electron. **Tests run under Electron's Node** (`ELECTRON_RUN_AS_NODE=1`) so there is only one native ABI.
- Partition name: `persist:shop-<shopId>`. Shop IDs are `crypto.randomUUID()`.
- User agent: Chrome UA without the `Electron/…` token. Locale `vi-VN`.
- Shop views use `backgroundThrottling: false`, no preload, `contextIsolation: true` and `sandbox: true`.
- App windows use `contextIsolation: true`, `sandbox: true` and `nodeIntegration: false`.
- All UI strings are Vietnamese and live in `src/renderer/i18n/vi.ts`.
- Secrets go only through the `SecretStore` interface. **If encryption isn't available, refuse to store and never write plaintext.**
- **Commits are small:** one commit per task at least, more if a task has distinct steps. Each commit has a conventional message (`feat:`, `fix:`, `test:`, `chore:`, `docs:`).

## Review Focus

1. **Duplicate shop names:** adding a second shop with the same display name on the same platform is rejected with a clear Vietnamese error, not a crash or a silent duplicate. Tested in Task 3.
2. **Removing the visible shop:** removing the shop currently shown hides its view and the main area falls back to the empty state, with no exception. Tested in Task 7.
3. **Bad or unreachable proxy:** the shop's view shows an error page, the app stays responsive, and proxy credentials are only answered for that shop's own partition. Tested in Task 7.
4. **Restart persistence:** after quitting and relaunching, shops are restored with the same partitions, so logins survive. Tested in Task 10 (end-to-end).
5. **Encryption unavailable:** saving a proxy password when `safeStorage.isEncryptionAvailable()` is false throws `SecretStoreUnavailableError`, and nothing is written. Tested in Task 5.

---

### Task 1: Scaffold the app and tooling

**Files:**
- Create (from template): `package.json`, `forge.config.ts`, `vite.*.config.ts`, `tsconfig.json`, `src/main.ts`, `src/preload.ts`, `src/renderer.ts`, `index.html`
- Then move them to: `src/main/index.ts`, `src/preload/index.ts`, `src/renderer/main.tsx` (update `forge.config.ts` and the Vite configs)
- Create: `.npmrc`, `vitest.config.ts`, `eslint.config.js`, `test/smoke.test.ts`

- [ ] **Step 1:** Scaffold into a temporary folder and copy the files in, because the repo isn't empty: `pnpm dlx create-electron-app@latest /tmp/sd-scaffold --template=vite-typescript`. Copy everything except `.git` into the repo root. Merge `.gitignore`.
- [ ] **Step 2:** Add `.npmrc` containing `node-linker=hoisted`. pnpm 10 skips dependency install scripts by default, so add `"pnpm": { "onlyBuiltDependencies": ["electron", "better-sqlite3", "esbuild"] }` to `package.json`. Otherwise the Electron binary and the native SQLite module are never built. Run `pnpm install`. Add React, Tailwind, `zod`, `better-sqlite3`, `pino`, `vitest`, `@electron/rebuild`, `@playwright/test`, ESLint and `typescript-eslint`.
- [ ] **Step 3:** Move the entry files into the `src/main`, `src/preload` and `src/renderer` layout and switch the renderer to React (`main.tsx` renders `<App/>`). Turn on `strict` in `tsconfig.json`.
- [ ] **Step 4:** Add the scripts:
  - `"test": "ELECTRON_RUN_AS_NODE=1 electron ./node_modules/vitest/vitest.mjs run"`
  - `"rebuild": "electron-rebuild -f -w better-sqlite3"`
  - `"lint": "eslint ."`
  - `"typecheck": "tsc --noEmit"`
- [ ] **Step 5:** Add the ESLint `no-restricted-imports` rule for `src/core/**` (blocking `electron`, `**/main/**`, `**/renderer/**`, `**/connectors/*/**`).
- [ ] **Step 6:** Write `test/smoke.test.ts`, asserting `expect(1 + 1).toBe(2)`. Run `pnpm rebuild && pnpm test`. Expected: 1 passed.
- [ ] **Step 7:** Run `pnpm start`. Expected: a window opens showing the React app's text "ShopDesk". Close it.
- [ ] **Step 8:** Commit: `chore: scaffold electron forge + react + vitest`.

### Task 2: Domain types

**Files:**
- Create: `src/core/domain.ts`
- Test: `src/core/domain.test.ts`

**Interfaces:**
- Produces:
  - `Platform = 'shopee' | 'tiktok' | 'lazada' | 'fake'`
  - `ShopMode = 'auto' | 'draft_only' | 'off'`
  - `ShopStatus = 'active' | 'needs_login' | 'degraded' | 'paused'`
  - `ProxyConfig = { scheme: 'http' | 'https' | 'socks5'; host: string; port: number; username?: string; hasPassword: boolean }`
  - `Shop = { id: string; platform: Platform; displayName: string; partition: string; proxy: ProxyConfig | null; mode: ShopMode; status: ShopStatus; platformShopId: string | null; color: string; createdAt: string }`
  - `NewShopInput = { platform: Platform; displayName: string; proxy?: Omit<ProxyConfig, 'hasPassword'> & { password?: string } }`
  - zod schemas `NewShopInputSchema` and `ProxyConfigSchema`
  - `partitionFor(shopId: string): string`

- [ ] **Step 1:** Write the failing tests:
  - `partitionFor('abc')` returns `'persist:shop-abc'`.
  - `NewShopInputSchema` rejects: an empty or whitespace `displayName`, a `displayName` over 40 characters, port `0`, port `70000`, and an unknown platform.
  - `NewShopInputSchema` accepts `{ platform: 'fake', displayName: 'Shop thử' }` and trims the name.
- [ ] **Step 2:** Run `pnpm test src/core/domain.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3:** Implement the types and schemas in `src/core/domain.ts`.
- [ ] **Step 4:** Run the tests. Expected: PASS. Commit: `feat(core): domain types and input schemas`.

### Task 3: SQLite store and shop repository

**Files:**
- Create: `src/core/store/db.ts`, `src/core/store/migrations/001_init.sql`, `src/core/store/shops-repo.ts`
- Test: `src/core/store/shops-repo.test.ts`

**Interfaces:**
- Consumes: Task 2 types.
- Produces:
  - `openDb(file: string | ':memory:'): Database`, which applies the numbered `.sql` migrations in order and tracks them in `schema_migrations(version INTEGER PRIMARY KEY)`.
  - `class ShopsRepo { constructor(db); list(): Shop[]; get(id): Shop | null; create(input: NewShopInput): Shop; remove(id): void; purge(id): void; update(id, patch: Partial<Pick<Shop,'displayName'|'mode'|'status'|'platformShopId'|'proxy'|'color'>>): Shop }`
    - `remove` is a soft delete: it sets `deleted_at`, and `list`/`get` ignore deleted shops, so conversation and order history is kept.
    - `purge` hard-deletes the shop and, through `ON DELETE CASCADE`, all its data.
  - `class DuplicateShopNameError extends Error`
- The migration `001_init.sql`:
  - creates **all** the spec's §6.3 tables (`shops` plus a `deleted_at` column, `conversations`, `messages`, `orders`, `products`, `handbooks`, `escalations`, `outbox`, `audit_log`, `settings`) with the columns listed there
  - adds `UNIQUE(shop_id, platform_conversation_id)` on conversations, and `UNIQUE(shop_id, platform_message_id)` on messages (add a `shop_id` column to messages for this)
  - adds a partial unique index `ON shops(platform, display_name) WHERE deleted_at IS NULL`
  - uses `ON DELETE CASCADE` on every `shop_id` foreign key, and turns `foreign_keys` on

- [ ] **Step 1:** Write the failing tests (with `':memory:'`):
  - `create` returns a shop with `mode: 'draft_only'`, `status: 'active'`, `partition === partitionFor(id)`, and a color picked from a fixed palette of 8.
  - `list()` returns shops ordered by `createdAt`.
  - A second `create` with the same platform and name throws `DuplicateShopNameError`. The same name on a different platform succeeds.
  - `remove` hides the shop (`get` returns `null`, `list` excludes it) but keeps its rows. After `remove`, creating a shop with the same name succeeds.
  - `purge` deletes the shop and a seeded conversation belonging to it.
  - `openDb` run twice on the same file applies each migration once (`schema_migrations` count === number of files).
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement `db.ts`, the migration and `shops-repo.ts`. Load migrations with `import.meta.glob('./migrations/*.sql', { as: 'raw', eager: true })` (Vite), with a `fs` fallback for tests.
- [ ] **Step 4:** Run the tests. Expected: PASS. Commit: `feat(core): sqlite store, migrations, shops repo`.

### Task 4: Event bus and audit log

**Files:**
- Create: `src/core/events.ts`, `src/core/audit.ts`
- Test: `src/core/events.test.ts`, `src/core/audit.test.ts`

**Interfaces:**
- Produces:
  - `type AppEvent = { type: 'shop.added'; shop: Shop } | { type: 'shop.removed'; shopId: string } | { type: 'shop.updated'; shop: Shop } | { type: 'session.changed'; shopId: string; state: SessionState } | { type: 'connector.error'; shopId: string; error: string }`
  - `class EventBus { emit(e: AppEvent): void; on<T extends AppEvent['type']>(type: T, fn: (e: Extract<AppEvent,{type:T}>) => void): () => void }`
  - `class AuditLog { constructor(db); record(entry: { actor: 'claude'|'owner'|'operator'|'system'; action: string; shopId?: string; conversationId?: string; details?: unknown }): void; recent(limit: number): AuditEntry[] }`
- `SessionState` is defined in Task 6 (`src/connectors/types.ts`). For now define it in `src/core/domain.ts` as `'ok' | 'logged_out' | 'verification_required' | 'unknown'`, and have connectors re-export it.

- [ ] **Step 1:** Write the failing tests:
  - A listener gets only its own event type.
  - The unsubscribe function stops delivery.
  - A throwing listener doesn't stop the other listeners (the error is logged).
  - `AuditLog.record` then `recent(1)` returns the entry with `details` round-tripped through JSON.
- [ ] **Step 2:** Run the tests. Expected: FAIL. **Step 3:** Implement. **Step 4:** Run the tests. Expected: PASS. Commit: `feat(core): event bus and audit log`.

### Task 5: Secret store

**Files:**
- Create: `src/core/secrets.ts` (interface and an in-memory fake), `src/main/secrets-safe-storage.ts`
- Test: `src/main/secrets-safe-storage.test.ts`

**Interfaces:**
- Produces:
  - `interface SecretStore { set(key: string, value: string): void; get(key: string): string | null; delete(key: string): void }`
  - `class SecretStoreUnavailableError extends Error`
  - `class SafeStorageSecretStore implements SecretStore { constructor(db: Database, crypto: { isEncryptionAvailable(): boolean; encryptString(s: string): Buffer; decryptString(b: Buffer): string }) }`, which stores ciphertext in a `secrets(key TEXT PRIMARY KEY, value BLOB)` table (migration `002_secrets.sql`).
  - Key convention: `proxy-password:<shopId>`, `telegram-token`, `mcp-token`, `anthropic-api-key`.

- [ ] **Step 1:** Write the failing tests with a fake `crypto` that reverses strings:
  - `set` then `get` round-trips.
  - The stored blob is not equal to the plaintext.
  - With `isEncryptionAvailable() === false`, `set` throws `SecretStoreUnavailableError` and the table stays empty.
  - `delete` removes the entry.
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement (production wiring passes Electron's `safeStorage`). **Step 4:** Run. Expected: PASS. Commit: `feat: encrypted secret store`.

### Task 6: Connector interface and fake connector

**Files:**
- Create: `src/connectors/types.ts`, `src/connectors/registry.ts`, `src/connectors/fake/fake-connector.ts`, `src/connectors/fake/fake-seller-center.html`, `src/connectors/contract.ts`
- Test: `src/connectors/fake/fake-connector.test.ts`

**Interfaces:**
- Produces:
  - `src/connectors/types.ts` declares the `PlatformConnector` interface **exactly as in spec §6.2**, plus `ShopContext = { shopId: string; worker: PageHandle; emit: (e: ConnectorEvent) => void }` and `PageHandle = { executeJavaScript<T>(code: string): Promise<T>; url(): string; loadURL(url: string): Promise<void> }`.
  - Domain types `Conversation`, `Message`, `Order`, `Product`, `SendResult` and `ConnectorEvent` (`message.received` | `message.sent` | `conversation.updated` | `order.updated` | `session.changed` | `connector.error`), with fields per spec §6.3.
  - `connectorFor(platform: Platform): PlatformConnector` in `registry.ts`. For `shopee`, `tiktok` and `lazada` it returns a stub whose methods throw `NotImplementedError`, and whose `urls` are the real login pages (`https://banhang.shopee.vn/`, `https://seller-vn.tiktok.com/`, `https://sellercenter.lazada.vn/`).
  - `runConnectorContract(name: string, make: () => Promise<{ connector: PlatformConnector; ctx: ShopContext; simulateBuyerMessage(text: string): Promise<void> }>)`: a shared vitest suite that every future connector must pass. It checks:
    - `getSessionState()` returns one of the 4 states
    - a simulated buyer message produces exactly one `message.received` event with `sender: 'buyer'`
    - `sendText` returns `{ ok: true, platformMessageId }` and then emits `message.sent`
    - `listConversations` includes the conversation
  - `FakeConnector`: in-memory buyers, conversations, orders and products, seeded with 2 conversations and 3 products. `urls.login` and `urls.home` point at the bundled `fake-seller-center.html`. `getSessionState()` returns `'ok'`. Its test helper `simulateBuyerMessage` is exported from the same file.

- [ ] **Step 1:** Write `fake-connector.test.ts`, which calls `runConnectorContract('fake', …)`. Run it. Expected: FAIL.
- [ ] **Step 2:** Implement the types, the registry, the contract and the fake connector. Run. Expected: PASS.
- [ ] **Step 3:** Commit: `feat(connectors): connector interface, contract suite, fake connector`.

### Task 7: ShopManager (main process)

**Files:**
- Create: `src/main/shops/view-host.ts`, `src/main/shops/electron-view-host.ts`, `src/main/shops/shop-manager.ts`, `src/main/shops/user-agent.ts`
- Test: `src/main/shops/shop-manager.test.ts`

**Interfaces:**
- Consumes: `ShopsRepo`, `EventBus`, `AuditLog`, `SecretStore`, `connectorFor`.
- Produces:
  - `interface ViewHost { createShopViews(shop: Shop, opts: { userAgent: string; proxyRules: string | null }): Promise<void>; show(shopId: string | null): void; destroyShopViews(shopId: string): Promise<void>; clearPartition(partition: string): Promise<void>; workerPage(shopId: string): PageHandle; loadWorkspace(shopId: string, url: string): Promise<void> }`
  - `class ShopManager { constructor(deps: { repo; bus; audit; secrets; views: ViewHost }); start(): Promise<void>; list(): Shop[]; add(input: NewShopInput): Promise<Shop>; remove(shopId: string, opts: { deleteData: boolean }): Promise<void>; show(shopId: string | null): void; visibleShopId(): string | null; proxyCredentialsFor(partition: string): { username: string; password: string } | null }`
  - `chromeUserAgent(electronUA: string): string`, which strips the `Electron/x.y.z` token (and the app name token).
  - `ElectronViewHost`: two `WebContentsView`s per shop (workspace and worker) on `session.fromPartition(shop.partition)`, with `backgroundThrottling: false`, `sandbox: true` and no preload. It calls `ses.setProxy({ proxyRules })` when a proxy is set, calls `ses.setUserAgent(ua, 'vi-VN')`, keeps the worker view detached (never added to the window), and creates a workspace view's `did-fail-load` handler that loads a local error page.
- **Behaviour:**
  - `start()` creates views for every stored shop and loads `urls.home`.
  - `add()` validates with `NewShopInputSchema`, stores the proxy password via `secrets.set('proxy-password:<id>')`, creates the views, loads `urls.login`, emits `shop.added` and audits `shop.add`.
  - `remove()` hides the shop if it's visible, destroys its views, clears the partition, deletes the proxy secret, calls `repo.remove(id)` (or `repo.purge(id)` when `deleteData: true`), emits `shop.removed` and audits it.
  - `proxyCredentialsFor` returns credentials only when a non-deleted shop with that exact partition has a proxy with a username.

- [ ] **Step 1:** Write the failing tests with a `FakeViewHost` that records calls:
  - `add` creates views with `proxyRules: 'http://1.2.3.4:8080'` for an HTTP proxy, and `null` without one.
  - `add` with a proxy password calls `secrets.set('proxy-password:<id>', 'pw')`, and the repo row has `hasPassword: true` and no plaintext.
  - Removing the **visible** shop calls `views.show(null)` before `destroyShopViews`, and `visibleShopId()` becomes `null`. **(Review Focus 2.)**
  - `proxyCredentialsFor('persist:shop-<id>')` returns credentials for the proxied shop. It returns `null` for another shop's partition, for an unknown partition and after removal. **(Review Focus 3.)**
  - `start()` recreates views for every stored shop.
  - `chromeUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) shopdesk/0.1.0 Chrome/130.0.0.0 Electron/33.0.0 Safari/537.36')` contains neither `Electron/` nor `shopdesk/`, and still contains `Chrome/130.0.0.0`.
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement `ShopManager` and `chromeUserAgent` (pure). Then implement `ElectronViewHost` (not unit-tested; covered by the end-to-end test). Wire `app.on('login')` to `proxyCredentialsFor` (use `webContents.session` → partition lookup kept in `ElectronViewHost`). **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(main): shop manager with isolated sessions and proxies`.

### Task 8: Typed IPC and preload API

**Files:**
- Create: `src/shared/ipc.ts`, `src/preload/index.ts` (replace), `src/main/ipc.ts`
- Test: `src/main/ipc.test.ts`

**Interfaces:**
- Produces:
  - `src/shared/ipc.ts` defines `ShopDeskApi = { shops: { list(): Promise<Shop[]>; add(input: NewShopInput): Promise<{ ok: true; shop: Shop } | { ok: false; error: string }>; remove(id: string, deleteData: boolean): Promise<void>; show(id: string | null): Promise<void>; setMode(id: string, mode: ShopMode): Promise<Shop> }; onEvent(fn: (e: AppEvent) => void): () => void }` and the channel names `shops:list`, `shops:add`, `shops:remove`, `shops:show`, `shops:setMode` and `events`.
  - The preload exposes `window.shopdesk: ShopDeskApi` via `contextBridge`.
  - `registerIpc(ipcMain, manager, bus, getWindow)` in `src/main/ipc.ts`. It validates every payload with zod and maps errors to Vietnamese messages: `DuplicateShopNameError` → `'Tên shop đã tồn tại trên sàn này'`, and a validation error → `'Thông tin shop không hợp lệ'`.

- [ ] **Step 1:** Write the failing tests with a fake `ipcMain` (a map of handlers):
  - `shops:add` with a duplicate name resolves `{ ok: false, error: 'Tên shop đã tồn tại trên sàn này' }`.
  - An invalid payload resolves `{ ok: false, error: 'Thông tin shop không hợp lệ' }`.
  - Bus events are forwarded to `webContents.send('events', e)`.
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement. **Step 4:** Run. Expected: PASS. Commit: `feat: typed ipc + preload api`.

### Task 9: Renderer (shop rail, add-shop dialog, workspace, settings shell)

**Files:**
- Create: `src/renderer/App.tsx`, `src/renderer/i18n/vi.ts`, `src/renderer/components/ShopRail.tsx`, `src/renderer/components/AddShopDialog.tsx`, `src/renderer/components/RemoveShopDialog.tsx`, `src/renderer/components/TopTabs.tsx`, `src/renderer/components/EmptyState.tsx`, `src/renderer/state/useShops.ts`, `src/renderer/index.css` (Tailwind)
- Modify: `src/main/index.ts`, where the main window reserves the area right of the rail and below the tabs for the shop's workspace view (`ElectronViewHost.show` sets its bounds from a `layout:content-bounds` IPC message the renderer sends on resize)
- Test: `src/renderer/components/AddShopDialog.test.tsx` (vitest + `@testing-library/react`, `jsdom` environment for this file only)

**Interfaces:**
- Consumes: `window.shopdesk` (Task 8).
- **UI (Vietnamese, per spec §6.8):**
  - Rail items: platform badge (🟠 Shopee, ⚫ TikTok, 🔵 Lazada, 🧪 Thử nghiệm), name, status dot (⚠ for `needs_login`/`degraded`) and a mode label.
  - The rail ends with a "+ Thêm shop" button.
  - Top tabs: Hộp thư, Đơn hàng, Cần duyệt, Sổ tay, Nhật ký, Cài đặt. Only Cài đặt has content in Phase 1 (the shop list with mode selector and remove button). The others show `EmptyState` with "Sắp có".
  - Clicking a shop shows its workspace view. Clicking a tab hides it (`show(null)`).
- `AddShopDialog` fields: Sàn (platform select), Tên shop, a collapsible "Proxy (không bắt buộc)" section (scheme, host, port, user, password). It submits through `shops.add` and shows `error` inline.

- [ ] **Step 1:** Write the failing tests:
  - Submitting an empty name shows "Vui lòng nhập tên shop" and doesn't call `add`.
  - A server error string from `add` is rendered.
  - On success the dialog closes and calls `onAdded(shop)`.
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement the components and wire up `App`. **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Manual check with `pnpm start`:
  - Add a `fake` shop. It appears in the rail, and clicking it shows the fake seller center page.
  - Add a Shopee shop. The Shopee login page loads inside the app.
  - Remove the fake shop while it's visible. The empty state shows.
- [ ] **Step 6:** Commit: `feat(ui): shop rail, add/remove shop, workspace switching`.

### Task 10: Host reliability, fuses, end-to-end smoke test

**Files:**
- Modify: `src/main/index.ts` (`powerSaveBlocker.start('prevent-app-suspension')`; `app.setLoginItemSettings({ openAtLogin: true })` behind a setting, default on in packaged builds only; single-instance lock via `app.requestSingleInstanceLock()`)
- Modify: `forge.config.ts` (`@electron-forge/plugin-fuses`: `EnableCookieEncryption: true`, `RunAsNode: false` **in packaged builds only**, `EnableNodeCliInspectArguments: false`)
- Create: `src/main/logger.ts` (`pino` to `<userData>/logs/shopdesk.log`)
- Create: `test/e2e/shops.e2e.ts`, `playwright.config.ts`
- Modify: `package.json` (add a `"e2e"` script that packages and then runs Playwright)

**Interfaces:**
- The e2e test launches the app with `_electron.launch({ args: ['.vite/build/main.js'], env: { SHOPDESK_USER_DATA: <tmpdir> } })`. `src/main/index.ts` must honour `SHOPDESK_USER_DATA` via `app.setPath('userData', …)` before `ready`.

- [ ] **Step 1:** Write the failing e2e test `shops.e2e.ts`:
  1. Launch, add a fake shop named "Shop thử", and assert the rail contains it.
  2. Close and relaunch with the **same** userData. Assert "Shop thử" is still in the rail. **(Review Focus 4.)**
  3. Remove it and assert the rail is empty.
- [ ] **Step 2:** Run `pnpm e2e`. Expected: FAIL (env var not honoured, or no test IDs). **Step 3:** Add `data-testid`s (`shop-rail`, `add-shop`, `shop-item-<name>`), the userData override, the power blocker, the single-instance lock, the logger and the fuses. **Step 4:** Run `pnpm e2e`. Expected: PASS.
- [ ] **Step 5:** Run the full check: `pnpm lint && pnpm typecheck && pnpm test && pnpm e2e`. Expected: all green.
- [ ] **Step 6:** Commit: `feat(main): power/login items, fuses, logging, e2e smoke`.
- [ ] **Step 7:** Update `README.md` with how to install, run, test and add a shop. Commit: `docs: phase 1 readme`.

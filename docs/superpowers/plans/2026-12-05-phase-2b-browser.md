# Phase 2b: Browser Essentials Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A shop's embedded Seller Center works like a normal browser tab. The seller can go back and forward, reload, see and type the address, open pop-ups and "new tab" links without losing their page, download exports and print labels.

**Architecture:**
- The toolbar is React in the app's renderer, drawn above the native workspace view (so the view's bounds shrink automatically). It drives the visible shop's view through IPC.
- Main pushes navigation state as `browser.state` events.
- Pop-ups become real windows on the same shop session.
- Downloads go to `~/Downloads` (overridable for tests) through a per-session `will-download` handler and show a toast.
- An app menu adds ⌘P (print), ⌘[ / ⌘] (back and forward) and the standard Edit roles (copy and paste).
- The fake seller site moves to a custom `fake-seller://` scheme so links, pop-ups and downloads can be tested end to end.

**Tech Stack:** Electron 45 (`WebContentsView`, `BrowserWindow`, `session.protocol.handle`, `will-download`, `Menu`), React 19, Tailwind 4, vitest, Playwright `_electron`.

**Spec:** `docs/superpowers/specs/2026-12-05-shopdesk-design.md`: G1 ("its real Seller Center is embedded and fully usable"), §6.1 (workspace view "like a normal browser tab", one partition per shop, proxy per session), §6.10 (shop views get no preload or IPC). Roadmap row 2b, requested by the user on 2026-12-05.

## Global Constraints

- Shop views and pop-ups get **no preload and no IPC**. They use `sandbox: true`, `contextIsolation: true` and `nodeIntegration: false`.
- Pop-ups use the **shop's own partition** (same login, same proxy). Proxy auth must answer for them too (`partitionOf`).
- The worker view is never shown and never opens windows.
- Main-process modules other than the view host stay Electron-free where a pure helper is listed, so they can be unit-tested.
- UI strings are Vietnamese, in `src/renderer/i18n/vi.ts`.
- Never handle credentials. Downloads and pages are the seller's own; nothing is logged beyond file names.
- Commit at least once per task; every commit leaves `pnpm lint && pnpm typecheck && pnpm test` green.

## Review Focus

1. **Pop-ups that rely on `window.opener`** (login/OAuth flows, "print label" pages written by the opener) keep working. Task 4's e2e drives an opener-written pop-up.
2. **The same file downloaded twice** never overwrites: the second save is `export (1).csv`. Tested in Task 5.
3. **The renderer asks to reveal an arbitrary path** (`browser:showInFolder`). Only IDs of downloads main recorded are accepted. Tested in Task 5.
4. **Address bar input with a non-web scheme** (`javascript:`, `file:`, `data:`) is rejected. Bare domains get `https://`. Tested in Task 2.
5. **Removing a shop with a pop-up open** closes the pop-up, so no logged-in window is left behind. Tested in Task 4's e2e.

---

### Task 1: Fake seller site over `fake-seller://`

**Files:**
- Create: `src/main/browser/fake-site.ts`, `src/main/browser/fake-site.test.ts`, `src/connectors/fake/fake-orders.html`
- Modify: `src/connectors/fake/fake-seller-center.html`, `src/connectors/fake/fake-connector.ts` (urls), `src/main/main.ts` (scheme registration), `src/main/shops/electron-view-host.ts` (handle the scheme on each shop session)

**Interfaces:**
- Produces:
  - `FAKE_SELLER_ORIGIN = 'fake-seller://center'`
  - `fakeSiteResponse(url: string): { status: number; contentType: string; body: string; headers?: Record<string, string> }`
  - `FakeConnector.urls` = `{ login: 'fake-seller://center/', home: 'fake-seller://center/', chat: 'fake-seller://center/#chat' }`
- Routes:
  - `/` → the seller center HTML
  - `/orders.html` → the orders page
  - `/export.csv` → `text/csv` with `Content-Disposition: attachment; filename="export.csv"`
  - anything else → 404
- The seller center page keeps `data-testid="fake-seller-center"` and adds:
  - `<a data-testid="link-orders" href="/orders.html">`
  - `<a data-testid="link-order-newtab" href="/orders.html#o1" target="_blank">`
  - `<button data-testid="btn-popup-label">`, which does `const w = window.open('', 'label'); w.document.title = 'Phiếu giao hàng'; w.document.body.textContent = 'Nhãn #2781';`
  - `<a data-testid="link-export" href="/export.csv">`
  - `<button data-testid="btn-print" onclick="window.print()">`
- `fake-orders.html` contains `data-testid="fake-orders"`.

- [ ] **Step 1:** Write `fake-site.test.ts`:
  - `/` returns 200 `text/html` containing `fake-seller-center`.
  - `/orders.html` contains `fake-orders`.
  - `/export.csv` has the attachment header.
  - `/nope` returns 404.
  - A query string or hash is ignored for routing.
- [ ] **Step 2:** Run `pnpm test src/main/browser/fake-site.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement `fake-site.ts` (HTML via `?raw` imports).
- [ ] **Step 4:** Wire it up:
  - In `main.ts`, before `app.whenReady`: `protocol.registerSchemesAsPrivileged([{ scheme: 'fake-seller', privileges: { standard: true, secure: true, supportFetchAPI: true } }])`.
  - In `createShopViews`: `ses.protocol.handle('fake-seller', (req) => new Response(body, { status, headers }))`, guarded by `isProtocolHandled`.
- [ ] **Step 5:** Run `pnpm test`, then `pnpm e2e`. Expected: PASS. `shops.e2e.ts` still finds `fake-seller-center`.
- [ ] **Step 6:** Commit: `feat(fake): serve the fake seller site over fake-seller://`.

### Task 2: Navigation commands and state

**Files:**
- Create: `src/main/browser/address.ts`, `src/main/browser/address.test.ts`
- Modify:
  - `src/main/shops/view-host.ts`
  - `src/main/shops/electron-view-host.ts`
  - `src/core/events.ts`
  - `src/shared/ipc.ts`
  - `src/main/ipc.ts`
  - `src/preload/preload.ts`
  - `src/main/main.ts`
  - test fakes in `src/main/ipc.test.ts` and `src/main/shops/shop-manager.test.ts`
- Test: `src/main/ipc.test.ts` (extend)

**Interfaces:**
- Produces:
  - `normalizeAddress(input: string): string | null` turns typed text into an `http:`, `https:` or `fake-seller:` URL. Otherwise it returns null.
  - `type NavCommand = { kind: 'back' | 'forward' | 'reload' | 'stop' | 'home' } | { kind: 'go'; url: string }`
  - `interface NavState { shopId: string; url: string; title: string; canGoBack: boolean; canGoForward: boolean; loading: boolean }`
  - `ViewHost.navigate(shopId: string, cmd: NavCommand, homeUrl: string): void`
  - `ViewHost.navState(shopId: string): NavState | null`
  - `ElectronViewHost` constructor gains `onNavState: (s: NavState) => void`. It fires on `did-navigate`, `did-navigate-in-page`, `did-start-loading`, `did-stop-loading` and `page-title-updated` of the **workspace** view.
  - AppEvent `{ type: 'browser.state'; state: NavState }`
  - IPC channels `browser:navigate (shopId, cmd)` and `browser:state (shopId) → NavState | null`. ShopDeskApi gets `browser: { navigate(shopId, cmd): Promise<void>; state(shopId): Promise<NavState | null> }`.
  - `ShopManager.navigate(shopId, cmd)` passes `connectorFor(platform).urls.home` as `homeUrl`, and throws for an unknown shop.
- Use `webContents.navigationHistory` (`canGoBack()`, `goBack()` and so on; the non-deprecated API in Electron 45).

- [ ] **Step 1:** Write `address.test.ts`:
  - `'banhang.shopee.vn/portal/sale'` → `'https://banhang.shopee.vn/portal/sale'`
  - `'https://x.vn/a?b=1'` stays unchanged
  - `'http://x.vn'` is kept
  - `'fake-seller://center/orders.html'` is kept
  - `'javascript:alert(1)'`, `'file:///etc/passwd'`, `'data:text/html,x'`, `''`, `'   '`, `'not a url with spaces'` → `null`
- [ ] **Step 2:** Extend `ipc.test.ts`:
  - `browser:navigate` with `{kind:'back'}` reaches the fake view host's `navigate` for that shop.
  - `{kind:'go', url:'javascript:x'}` rejects and doesn't reach the view host.
  - An unknown shop ID rejects.
  - `{kind:'explode'}` rejects.
  - `browser:state` returns the fake host's state.
- [ ] **Step 3:** Run them. Expected: FAIL.
- [ ] **Step 4:** Implement. `go` re-checks the URL with `normalizeAddress` in main; never trust the renderer.
- [ ] **Step 5:** Run `pnpm lint && pnpm typecheck && pnpm test`. Expected: PASS.
- [ ] **Step 6:** Commit: `feat(main): navigation commands and state for shop workspaces`.

### Task 3: Browser toolbar UI

**Files:**
- Create: `src/renderer/components/BrowserToolbar.tsx`, `src/renderer/components/BrowserToolbar.test.tsx`, `src/renderer/state/useNavState.ts`
- Modify: `src/renderer/App.tsx` (render the toolbar above the content area while a shop is open, outside `contentRef`), `src/renderer/i18n/vi.ts`, `src/renderer/App.test.tsx` (mock `browser`)

**Interfaces:**
- Consumes: `api.browser.navigate`, `api.browser.state`, `browser.state` events (Task 2).
- Produces:
  - `BrowserToolbar({ state: NavState | null, onCommand: (cmd: NavCommand) => void })`
  - `useNavState(shopId: string | null): NavState | null` fetches once, then follows `browser.state` events for that shopId only.
- Buttons, with these test IDs and `aria-label`s from `vi.browser`:
  - `nav-back` "Quay lại"
  - `nav-forward` "Tiến tới"
  - `nav-reload` "Tải lại", which becomes `nav-stop` "Dừng" while `loading`
  - `nav-home` "Trang chủ"
- Address input `nav-address`: shows `state.url`, is editable, and Enter sends `{kind:'go', url: text}`. If main rejects, the input reverts to `state.url` and shows `vi.browser.badAddress` = "Địa chỉ không hợp lệ".
- Back and forward are disabled when `canGoBack` / `canGoForward` is false.

- [ ] **Step 1:** Write `BrowserToolbar.test.tsx`:
  - Back is disabled when `canGoBack: false`.
  - Clicking forward calls `onCommand({kind:'forward'})`.
  - The stop button replaces reload while loading.
  - Typing `shopee.vn` and pressing Enter calls `onCommand({kind:'go', url:'shopee.vn'})`.
  - The address shows a new `state.url` when props change, unless the user is editing (focused).
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Wire it in `App.tsx`. The toolbar sits outside `contentRef`, so `ResizeObserver` moves the native view below it.
- [ ] **Step 4:** Run `pnpm lint && pnpm typecheck && pnpm test`. Expected: PASS.
- [ ] **Step 5:** Extend `shops.e2e.ts`:
  - After the fake site loads, click `link-orders` inside the shop page (find it via `app.context().pages()`), and expect `fake-orders`.
  - Click `nav-back` in the app window, and expect `fake-seller-center` again with `nav-forward` enabled.
  - Run `pnpm e2e`. Expected: PASS.
- [ ] **Step 6:** Commit: `feat(ui): browser toolbar for the shop workspace`.

### Task 4: Pop-ups as windows on the shop session

**Files:**
- Create: `src/main/browser/popup-policy.ts`, `src/main/browser/popup-policy.test.ts`, `test/e2e/browser.e2e.ts`
- Modify: `src/main/shops/electron-view-host.ts`

**Interfaces:**
- Produces: `popupAction(url: string, from: 'workspace' | 'worker' | 'popup'): 'window' | 'deny'`.
  - The worker always gets `'deny'`.
  - `http:`, `https:`, `fake-seller:` and `about:blank` (empty URL counts as `about:blank`) → `'window'`.
  - Everything else → `'deny'` (`mailto:`, `javascript:`, custom app schemes). Never `shell.openExternal`.
- View host behaviour:
  - Workspace and pop-up `setWindowOpenHandler` returns `{ action: 'allow', overrideBrowserWindowOptions: { width: 1100, height: 800, autoHideMenuBar: true, webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, plugins: true } } }` for `'window'`. Using `allow` keeps `window.opener` working.
  - On `did-create-window`:
    - register its `webContents.id` in `partitionByWebContents`
    - prefix its title with the shop name (`page-title-updated` → `${shop.displayName} — ${title}`)
    - install the same handler on it, recursively
    - track it per shop
  - `destroyShopViews` closes the shop's pop-ups.
  - The workspace also gets `plugins: true`, so PDFs (labels) open in Chromium's viewer instead of downloading.

- [ ] **Step 1:** Write `popup-policy.test.ts`:
  - https from the workspace → window
  - `''` → window
  - `'about:blank'` → window
  - `mailto:a@b.c` → deny
  - `javascript:x` → deny
  - `zalo://chat` → deny
  - https from the worker → deny
  - https from a pop-up → window
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement the policy and the view host changes.
- [ ] **Step 4:** Write `browser.e2e.ts` (fresh `SHOPDESK_USER_DATA`, fake shop):
  - Click `link-order-newtab` in the shop page. A new window appears showing `fake-orders`, and the workspace page still shows `fake-seller-center`.
  - Click `btn-popup-label`. A window titled `Shop thử — Phiếu giao hàng` appears containing "Nhãn #2781" **(Review Focus 1)**.
  - Remove the shop from Cài đặt. All pop-up windows close and `app.windows()` has length 1 **(Review Focus 5)**.
- [ ] **Step 5:** Run `pnpm lint && pnpm typecheck && pnpm test && pnpm e2e`. Expected: PASS.
- [ ] **Step 6:** Commit: `feat(main): pop-ups and new-tab links open in shop windows`.

### Task 5: Downloads

**Files:**
- Create: `src/main/browser/downloads.ts`, `src/main/browser/downloads.test.ts`, `src/renderer/components/DownloadToast.tsx`, `src/renderer/components/DownloadToast.test.tsx`
- Modify:
  - `src/main/shops/electron-view-host.ts` (`ses.on('will-download')`)
  - `src/core/events.ts`
  - `src/shared/ipc.ts`
  - `src/main/ipc.ts`
  - `src/preload/preload.ts`
  - `src/main/main.ts`
  - `src/renderer/App.tsx`
  - `src/renderer/i18n/vi.ts`
  - `test/e2e/browser.e2e.ts`

**Interfaces:**
- Produces:
  - `uniqueDownloadPath(dir: string, filename: string, exists: (p: string) => boolean): string`. It strips path separators and leading dots from `filename` (empty → `download`), then returns `dir/name.ext`, `dir/name (1).ext`, `dir/name (2).ext` and so on.
  - `class DownloadRegistry { add(path: string): string /* id */; pathOf(id: string): string | null }`
  - AppEvent `{ type: 'download.done'; shopId: string; downloadId: string; filename: string; state: 'completed' | 'cancelled' | 'interrupted' }`. The renderer never receives the full path.
  - IPC `browser:showInFolder (downloadId)` → `shell.showItemInFolder(registry.pathOf(id))`. It rejects unknown IDs.
  - The download dir is `process.env.SHOPDESK_DOWNLOAD_DIR ?? app.getPath('downloads')`. The env is for e2e only.
  - `DownloadToast`, driven by `download.done` events:
    - completed: "Đã tải xuống “<filename>”" with a button `download-show` labelled "Mở thư mục"
    - otherwise: "Tải xuống thất bại: <filename>"
    - It disappears after 8 s or when "Đóng" is clicked.

- [ ] **Step 1:** Write `downloads.test.ts`:
  - The first save is `dir/export.csv`; when it exists, `dir/export (1).csv`, then `(2)` **(Review Focus 2)**.
  - `'../../evil.sh'` → `dir/evil.sh`.
  - `''` → `dir/download`.
  - A name with no extension gets `name (1)`.
  - `pathOf('unknown')` → null.
- [ ] **Step 2:** Extend `ipc.test.ts`: `browser:showInFolder` with an unknown ID, or a path string like `/etc/passwd`, rejects and never calls the injected `showItemInFolder` **(Review Focus 3)**. `registerIpc`'s deps gain `downloads: DownloadRegistry` and `showItemInFolder: (p: string) => void`.
- [ ] **Step 3:** Write `DownloadToast.test.tsx`:
  - A completed event shows the filename and "Mở thư mục".
  - Clicking it calls `api.browser.showInFolder(id)`.
  - An interrupted event shows the failure text.
- [ ] **Step 4:** Run. Expected: FAIL. **Step 5:** Implement. In `will-download`, call `item.setSavePath(uniqueDownloadPath(...))` synchronously (this suppresses the save dialog), and on `done` record the download and emit the event.
- [ ] **Step 6:** Extend `browser.e2e.ts`:
  - With `SHOPDESK_DOWNLOAD_DIR` set to a temp dir, click `link-export` twice.
  - Expect `export.csv` and `export (1).csv` in that dir, and the toast to show `export (1).csv`.
- [ ] **Step 7:** Run `pnpm lint && pnpm typecheck && pnpm test && pnpm e2e`. Expected: PASS.
- [ ] **Step 8:** Commit (2 commits): `feat(main): save shop downloads to Downloads without overwriting`, then `feat(ui): download notice`.

### Task 6: App menu: print, shortcuts, copy and paste

**Files:**
- Create: `src/main/menu.ts`, `src/main/menu.test.ts`
- Modify: `src/main/main.ts`, `README.md` (a "Using a shop like a browser" section)

**Interfaces:**
- Produces: `appMenuTemplate(h: { print(): void; back(): void; forward(): void; reloadShop(): void }): MenuItemConstructorOptions[]`. Its menus:
  - `appMenu` role
  - **Sửa** (Edit): roles `undo`, `redo`, `cut`, `copy`, `paste`, `selectAll`
  - **Trang** (Page):
    - "In trang…" `CmdOrCtrl+P` → `h.print`
    - "Quay lại" `CmdOrCtrl+[` → `h.back`
    - "Tiến tới" `CmdOrCtrl+]` → `h.forward`
    - "Tải lại trang shop" `CmdOrCtrl+R` → `h.reloadShop`
  - `windowMenu` role
- Handlers in `main.ts` act on the **focused pop-up window's webContents** if a pop-up is focused, otherwise on the visible shop's workspace (via `ShopManager.visibleShopId()`). With no shop visible, they do nothing.
- Print uses `webContents.print({})`, which shows the macOS print dialog.

- [ ] **Step 1:** Write `menu.test.ts`:
  - The template contains an item with accelerator `CmdOrCtrl+P` whose `click` calls `print`.
  - It contains items with `CmdOrCtrl+[` → `back` and `CmdOrCtrl+]` → `forward`.
  - The Edit menu has the `copy` and `paste` roles.
  - No item has the role `reload` or `forceReload`, so ⌘R never reloads the app's own UI.
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement and set it with `Menu.setApplicationMenu(Menu.buildFromTemplate(...))` on ready.
- [ ] **Step 4:** Run `pnpm lint && pnpm typecheck && pnpm test && pnpm e2e`. Expected: PASS.
- [ ] **Step 5:** Manual check with `pnpm start` and a fake shop, written into the PR description:
  - ⌘P on the shop opens the print dialog.
  - 🖨 `btn-print` opens it too.
  - ⌘[ goes back.
  - Copy and paste work in the address bar and inside the shop page.
- [ ] **Step 6:** Commit: `feat(main): app menu with print, back/forward and edit shortcuts`, then `docs: using a shop like a browser`.

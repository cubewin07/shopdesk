# ShopDesk as a real Mac app, updated from GitHub with one click

> **For agentic workers:** work through the tasks in order, ticking each checkbox. TDD, one commit per step. Start a new branch `feat/one-click-update` from `origin/main`.

**Goal:** ShopDesk sits in the Applications folder like any other Mac app. One click on **Cập nhật và mở lại** gets the latest `main` from GitHub, builds it on that Mac, replaces the app and opens it again.

**Who it's for (user, 2026-12-26):** only the builder, on two Macs. So each Mac builds its own copy from source. No Apple Developer account, no GitHub releases, no downloads.

**Spec:** §6.9 (host), §6.15 (phases). Signing and notarization stay in roadmap phase 13, for when someone else installs ShopDesk.

## What was tested (2026-12-26, in a separate clone of `main` at `6670bdc`)

| Test | Result |
|---|---|
| Clone, `pnpm install`, `pnpm package` | Works; the three steps took about 11 s in total on this Mac, with packages already cached |
| Move the built app out of the repo and load its database module | **Fails: `Cannot find module 'better-sqlite3'`.** The app can't start from Applications |
| Verify the app's signature | **Fails: "invalid Info.plist"** |
| Same, with the config in Task 1 | The database module loads (SQLite 3.54.1) and the signature is valid |
| Quarantine flag on the built app | None, so macOS shouldn't warn about an unknown developer |
| Finding `git`, `node` and `pnpm` with the bare environment an app gets from Finder | Works through `zsh -lc` on this Mac |

Not tested: opening the installed app, the Keychain question after an update, and replacing an app in Applications from inside ShopDesk.

The first failure is easy to miss. Inside the repo the packaged app finds `better-sqlite3` in the repo's own `node_modules`, so it only breaks once it is moved.

## How it works

1. A folder that only the updater uses, `~/.shopdesk/source`, holds a clone of the public repo. The updater never touches the folder you develop in: that one can have unfinished work, and packaging there deletes the `.vite/` that a running `pnpm start` uses.
2. An update fetches `origin/main` there, installs packages, builds, and checks the result. ShopDesk keeps running all this time. If any step fails, nothing has changed.
3. ShopDesk finishes sending, copies its database and quits.
4. A small script waits until ShopDesk is gone, moves the old app to `~/.shopdesk/previous/`, puts the new one in Applications and opens it. If that fails, it puts the old one back.

Electron's `autoUpdater` isn't used: it refuses to work on macOS without a paid signature.

## Rules

- Nothing is built or restarted without a click, or the command.
- Only `main` of `cubewin07/shopdesk` is ever built. Whatever is on `main` runs on both Macs, so only merge what is tested.
- **No reply is cut off mid-send.** One already on its way finishes. Queued ones wait and go out after the restart through the normal outbox, including the freshness check. If sending isn't finished in 60 s, the update stops and sending resumes.
- The database is copied before every update. If the copy fails, the update stops.

## Part 1: a real app in Applications

### Task 1: Fix packaging

- [x] `scripts/check-app.cjs <ShopDesk.app>`: loads `better-sqlite3` the way the packaged `main.cjs` does and opens an in-memory database. Run it on a copy outside the repo and see it fail.
- [x] `forge.config.mts`: copy the native module, set the app's identity, sign locally. This version passed the test; also leave out the module's Windows and Linux files. Commit.

```ts
packagerConfig: {
  asar: true,
  appBundleId: 'com.cubewin07.shopdesk',
  // The Vite plugin keeps only /.vite; better-sqlite3 is native, not bundled, and must be copied too.
  ignore: (file: string) => file !== '' && !/^\/(\.vite|package\.json|node_modules$|node_modules\/better-sqlite3(\/(package\.json|lib|prebuilds|build)(\/|$)|$))/.test(file),
},
hooks: {
  postPackage: async (_config, { outputPaths }) => {
    for (const dir of outputPaths) execFileSync('codesign', ['--force', '--deep', '--sign', '-', `${dir}/ShopDesk.app`]);
  },
},
```

- [x] An app icon, `assets/icon.icns`. Today it shows Electron's. Commit.

### Task 2: Keep development away from the real data

This comes before the first install. Packaged builds encrypt the shop cookies, and that is [one-way](https://www.electronjs.org/docs/latest/tutorial/fuses): if `pnpm start` opens the same data afterwards, the shop logins can be lost.

- [x] Unpackaged runs use the data folder `ShopDesk Dev`, unless `SHOPDESK_USER_DATA` is set. Test, then commit.
- [x] Update the README: `pnpm start` is for development with fake shops, and the installed app is for real shops. Commit.

### Task 3: `pnpm app:install`

- [x] `scripts/swap-app.sh <new app> <pid>`: wait for ShopDesk to quit, keep the old app in `~/.shopdesk/previous/`, install, open, and restore the old one on failure. Test it with dummy apps in temporary folders. Commit.
- [x] `scripts/app-install.sh`: check that `git`, `node` and `pnpm` exist, clone or refresh `~/.shopdesk/source`, `pnpm install --frozen-lockfile`, `pnpm package`, run `check-app.cjs`, then swap. If ShopDesk is open, ask the person to quit it; never kill it. Commit.

After this task, the same command installs ShopDesk and updates it.

### Task 4: First install (**with the user**)

- [ ] Quit ShopDesk and copy `~/Library/Application Support/ShopDesk` as a backup.
- [ ] Run `pnpm app:install`. Check that ShopDesk opens from Applications, the shops are still logged in, and it stays in the Dock and at login.
- [ ] Run it again with a newer commit. Note whether the Keychain asks for permission, and whether macOS asks to let ShopDesk manage other apps.
- [ ] Check that `scripts/shopdesk-telegram-send.cjs` can still read the bot key.
- [ ] Same on the second Mac: install Xcode Command Line Tools, Node and pnpm, clone the repo, run `pnpm app:install`, log in to the shops there.

## Part 2: the button

### Task 5: Hold sending, copy the database

- [x] Tests, then `OutboxProcessor.hold()` / `release()`, exposed through `ConnectorHost`. `hold()` resolves when no reply is `sending` and rejects after 60 s. A reply still in its typing delay stays `queued`. `release()` starts the queues again. Commit.
- [x] Before holding: `Autopilot.stop()` and wait for `Autopilot.idle()`, inside the same 60 s. If the update is abandoned, start it again. Commit.
- [x] Tests, then `src/main/update/backup.ts`: `db.backup()` into `<userData>/backups/`, keep the newest 3. Commit.

### Task 6: Update from inside the app

- [x] Build the commit into the app (a Vite `define`), because the version number stays 0.1.0. Commit.
- [x] `src/main/update/`: check for a newer `main` (30 s after start, then every 6 hours), and on click run the same steps as `app-build.sh` through `zsh -lc`. Output goes to `<userData>/logs/update.log`. Tests use a fake command runner: every step can fail, and each failure leaves ShopDesk running with sending on. Commit.
- [x] Restart: destroy shop pop-ups first (a "Leave site?" page can block closing), start a temporary copy of `swap-app.sh` as a separate process, then `app.quit()`. Commit.
- [x] After the restart, compare the commit with the one expected and show "Đã cập nhật" or "Cập nhật chưa xong". Commit.

### Task 7: The screen

- [x] **Cài đặt → Cập nhật**: the current version (commit and date), what is new (commit titles since then), **Cập nhật và mở lại**, and the running step: "Đang tải mã mới…", "Đang tạo ứng dụng…", "Đang chờ gửi xong tin…". Under the button: "ShopDesk sẽ đóng rồi tự mở lại. Tin đang soạn dở sẽ mất, hãy gửi hoặc chép lại trước." A quiet "Có bản mới" link in the rail. Hidden in `pnpm start`. Tests, then commit.
- [x] e2e with a fake updater: click, see the steps, and a queued reply to a fake buyer is sent once after the restart. Commit.
- [ ] Final check with the user: merge a small visible change and update both Macs with the button.
- [x] Spec decision log and roadmap row. Commit.

## Tested on a real app (2026-12-26)

A stand-in, "ShopDesk Test", with its own bundle ID, data folder and a mock Keychain, was installed in `~/Applications` with `app-install.sh`. It then updated itself to a newer commit from a local repo: built, copied the database, quit, was replaced, opened once and reported the new version. Not covered: the real Keychain question, `/Applications` itself, and a shop pop-up that asks "Leave site?".

**Stand-ins must be checked before they are opened.** The first try built the unmodified app by mistake and opened the real data folder for about a minute. No database row, cookie or message changed. The app's own log stayed empty, probably because it was waiting on a Keychain question.

## Watch out for

- **Keychain question after updates.** Without a paid signature, macOS may see each build as a new app and [ask again](https://www.electronjs.org/docs/latest/api/safe-storage) for access to "ShopDesk Safe Storage". Press **Always Allow**. After **Deny**, ShopDesk can't read its keys or the shop cookies until it is allowed.
- **Don't run the same real shops with Claude on both Macs.** The two copies don't know about each other: both could answer the same buyer, and a Telegram bot can only be read by one program at a time. Keep one Mac as the live one, and set the shops to **Tắt** on the other.
- **Data doesn't move between Macs.** Each has its own logins, handbook edits and history.
- **Build on each Mac; don't send the app over.** A copy that arrives by download or AirDrop is blocked by macOS because it isn't notarized.
- **If the repo becomes private**, each Mac needs its own GitHub login for `git`.

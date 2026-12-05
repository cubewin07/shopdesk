# ShopDesk

All your Shopee, TikTok Shop and Lazada shops in one desktop app, with a unified customer inbox and Claude answering buyers. Routine questions get instant replies; refunds, complaints and anything risky go to the owner's phone for approval.

**Status:** Phase 1 (app skeleton) is done. Real platforms come later (see the roadmap); for now everything runs against a built-in **fake shop** (🧪 Thử nghiệm).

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

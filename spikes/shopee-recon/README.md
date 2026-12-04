# Shopee recon spike (Phase 0, throwaway)

Opens Shopee Seller Center (VN) in its own persistent session and records XHR/fetch responses and WebSocket frames to `captures/*.jsonl`. It is never imported by the app.

```bash
cd spikes/shopee-recon
pnpm install && node node_modules/electron/install.js   # pnpm 10 skips Electron's download script
pnpm start
```

- **You log in yourself** in the window, including CAPTCHA and OTP. Login, auth and OTP URLs are not recorded. Cookies and authorization headers are redacted.
- `captures/` holds real data and is **git-ignored**. Only sanitized samples go to `test/fixtures/shopee/`.
- `node analyze.js captures/<file>.jsonl` summarises the endpoints and frames.

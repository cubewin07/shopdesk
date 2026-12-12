# Sapo recon spike (throwaway, read-only)

Records what the Sapo Chat OmniAI app (`sapo-socials.sapoapps.vn`, inside the Sapo admin iframe) receives over its WebSocket, plus an outline of its DOM, so `docs/sapo-layout.md` can be checked against live data. It is never imported by the app.

- The extension **never sends, clicks or types**. It wraps `WebSocket` only to read frames.
- Data goes to `captures/*.jsonl` on this Mac only (git-ignored: it contains real buyers). Only sanitized samples go to `test/fixtures/sapo/`.

## Run

```bash
node spikes/sapo-recon/recorder.mjs        # keep this terminal open
```

In Chrome: `chrome://extensions` → turn on **Developer mode** → **Load unpacked** → pick `spikes/sapo-recon/extension`. Then reload the Sapo inbox tab and leave it open while customers write. Remove the extension when recon is done.

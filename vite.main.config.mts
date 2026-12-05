import { defineConfig } from 'vite';

// better-sqlite3 is a native module: keep it out of the bundle.
// No minification: node-fetch (used by grammY) recognises AbortSignal by its class name,
// which a minifier renames, breaking every Telegram request. Size doesn't matter for main.
export default defineConfig({
  build: { minify: false, rollupOptions: { external: ['better-sqlite3'] } },
});

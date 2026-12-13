import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// better-sqlite3 is a native module: keep it out of the bundle.
// node-fetch (used by grammY) recognises AbortSignal by its class name. A minifier renames the
// `abort-controller` polyfill's class, and so does the bundler whenever other code uses the global
// AbortSignal (it becomes AbortSignal$1), breaking every Telegram request. So the polyfill is
// replaced by Node's own AbortController, and minification stays off.
export default defineConfig({
  resolve: { alias: { 'abort-controller': fileURLToPath(new URL('./src/main/shims/abort-controller.ts', import.meta.url)) } },
  build: { minify: false, rollupOptions: { external: ['better-sqlite3'] } },
});
